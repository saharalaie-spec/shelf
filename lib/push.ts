import "server-only";
import { sign } from "node:crypto";
import http2 from "node:http2";
import { after } from "next/server";
import { db } from "./db";
import { isSampleId } from "./sample";

/**
 * Push notifications to the Trove iPhone app, through Apple's push service (APNs). Set up with:
 *
 * - APNS_KEY: the .p8 key from developer.apple.com (Certificates, Identifiers & Profiles → Keys), its whole text.
 * - APNS_KEY_ID: that key's 10-character ID.
 * - APPLE_TEAM_ID: already set for links that open the app.
 *
 * Without them nothing is sent, and nothing fails. A phone's token is tried on Apple's live service first, then on
 * its test ("sandbox") one, which is what builds run from Xcode use; whichever works is remembered.
 */

export type Push = { title: string; body: string; /** The page to open when it's tapped, like "/messages/abc". */ url: string };

const BUNDLE_ID = "me.mytrove.app";
const HOSTS = { production: "https://api.push.apple.com", sandbox: "https://api.sandbox.push.apple.com" } as const;
type Env = keyof typeof HOSTS;

function settings() {
  const key = process.env.APNS_KEY?.trim().replace(/\\n/g, "\n");
  const keyId = process.env.APNS_KEY_ID?.trim();
  const teamId = process.env.APPLE_TEAM_ID?.trim();
  return key && keyId && teamId ? { key, keyId, teamId } : null;
}

export const pushConfigured = () => settings() !== null;

let token: { value: string; at: number } | null = null;

/** Apple's sign-in for the push service: a short signed note, reused for up to 50 minutes. */
function authToken() {
  const s = settings()!;
  if (token && Date.now() - token.at < 50 * 60 * 1000) return token.value;
  const b64 = (v: object | Buffer) => Buffer.from(v instanceof Buffer ? v : JSON.stringify(v)).toString("base64url");
  const head = `${b64({ alg: "ES256", kid: s.keyId })}.${b64({ iss: s.teamId, iat: Math.floor(Date.now() / 1000) })}`;
  const signature = sign("sha256", Buffer.from(head), { key: s.key, dsaEncoding: "ieee-p1363" });
  token = { value: `${head}.${b64(signature)}`, at: Date.now() };
  return token.value;
}

/** One notification to one phone. Apple's answer: 200, or its status and reason ("BadDeviceToken", "Unregistered"…). */
function deliver(env: Env, device: string, push: Push): Promise<{ status: number; reason: string | null }> {
  return new Promise((resolve) => {
    const client = http2.connect(HOSTS[env]);
    const done = (status: number, reason: string | null) => {
      client.close();
      resolve({ status, reason });
    };
    client.on("error", (err) => done(0, err.message));
    const req = client.request({
      ":method": "POST",
      ":path": `/3/device/${device}`,
      authorization: `bearer ${authToken()}`,
      "apns-topic": BUNDLE_ID,
      "apns-push-type": "alert",
      "apns-priority": "10",
      "content-type": "application/json",
    });
    req.setTimeout(10_000, () => {
      req.close();
      done(0, "timeout");
    });
    let status = 0;
    let body = "";
    req.on("response", (h) => (status = Number(h[":status"])));
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      let reason: string | null = null;
      try {
        reason = body ? (JSON.parse(body) as { reason?: string }).reason ?? null : null;
      } catch {
        reason = body || null;
      }
      done(status, reason);
    });
    req.on("error", (err) => done(0, err.message));
    req.end(JSON.stringify({ aps: { alert: { title: push.title, body: push.body }, sound: "default" }, url: push.url }));
  });
}

const gone = (r: { status: number; reason: string | null }) => r.status === 410 || r.reason === "BadDeviceToken" || r.reason === "Unregistered";

/** Sends to every phone this person has the app on. Never throws. */
export async function sendPush(userId: string, push: Push) {
  if (!pushConfigured() || isSampleId(userId)) return;
  try {
    const client = await db();
    const { rows } = await client.execute({ sql: "SELECT token, env FROM push_tokens WHERE user_id = ?", args: [userId] });
    for (const r of rows) {
      const device = String(r.token);
      const known = r.env === "sandbox" || r.env === "production" ? (r.env as Env) : null;
      const tries: Env[] = known ? [known] : ["production", "sandbox"];
      let worked: Env | null = null;
      let dead = true;
      for (const env of tries) {
        const res = await deliver(env, device, push);
        if (res.status === 200) {
          worked = env;
          break;
        }
        if (!gone(res)) dead = false;
        if (res.status !== 200 && !gone(res)) console.warn(`Push to ${env} failed:`, res.status, res.reason);
      }
      if (worked && worked !== known) {
        await client.execute({ sql: "UPDATE push_tokens SET env = ? WHERE token = ?", args: [worked, device] });
      } else if (!worked && dead) {
        // Apple says this phone no longer has the app (or the token was never real): stop sending to it.
        await client.execute({ sql: "DELETE FROM push_tokens WHERE token = ?", args: [device] });
      }
    }
  } catch (err) {
    console.warn("Push failed:", (err as Error).message);
  }
}

/** Sends after the response is on its way, so nobody waits on Apple; right away where there's no request (tests). */
export function pushLater(userId: string, push: Push) {
  if (!pushConfigured()) return;
  try {
    after(() => sendPush(userId, push));
  } catch {
    void sendPush(userId, push);
  }
}

/** This phone gets this person's notifications from now on (a phone has one person signed in at a time). */
export async function savePushToken(userId: string, device: string) {
  const client = await db();
  await client.execute({
    sql: `INSERT INTO push_tokens (token, user_id, env, updated_at) VALUES (?1, ?2, NULL, ?3)
          ON CONFLICT (token) DO UPDATE SET user_id = ?2, env = CASE WHEN push_tokens.user_id = ?2 THEN push_tokens.env END, updated_at = ?3`,
    args: [device, userId, Date.now()],
  });
}

/** Stops notifications to one phone (signing out there), or to all of someone's phones. */
export async function removePushTokens(userId: string, device?: string) {
  const client = await db();
  await client.execute(
    device
      ? { sql: "DELETE FROM push_tokens WHERE token = ? AND user_id = ?", args: [device, userId] }
      : { sql: "DELETE FROM push_tokens WHERE user_id = ?", args: [userId] },
  );
}

/** Apple's device tokens are 64 hex characters (longer ones may come); anything else isn't one. */
export const isDeviceToken = (t: unknown): t is string => typeof t === "string" && /^[0-9a-f]{64,200}$/i.test(t);

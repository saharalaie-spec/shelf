import { generateKeyPairSync, verify } from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// A pretend Apple: answers each push by host, and remembers what it was sent.
const sent: { host: string; path: string; auth: string; body: string }[] = [];
let answer: (host: string) => { status: number; reason?: string } = () => ({ status: 200 });
vi.mock("node:http2", () => ({
  default: {
    connect: (host: string) => {
      const client = new EventEmitter() as EventEmitter & { request: unknown; close: () => void };
      client.close = () => {};
      client.request = (headers: Record<string, string>) => {
        const req = new EventEmitter() as EventEmitter & { setTimeout: () => void; close: () => void; end: (b: string) => void };
        req.setTimeout = () => {};
        req.close = () => {};
        req.end = (body: string) => {
          sent.push({ host, path: headers[":path"], auth: headers.authorization, body });
          const a = answer(host);
          setTimeout(() => {
            req.emit("response", { ":status": a.status });
            if (a.reason) req.emit("data", JSON.stringify({ reason: a.reason }));
            req.emit("end");
          });
        };
        return req;
      };
      return client;
    },
  },
}));
vi.mock("next/server", () => ({ after: () => { throw new Error("outside a request"); } }));

let push: typeof import("@/lib/push");
let db: typeof import("@/lib/db");
const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const DEVICE = "a".repeat(64);
const OTHER = "b".repeat(64);

beforeAll(async () => {
  process.env.DATABASE_URL = `file:${join(mkdtempSync(join(tmpdir(), "trove-push-")), "test.db")}`;
  process.env.APNS_KEY = privateKey.export({ type: "pkcs8", format: "pem" }).toString().replace(/\n/g, "\\n");
  process.env.APNS_KEY_ID = "KEY1234567";
  process.env.APPLE_TEAM_ID = "TEAM123456";
  push = await import("@/lib/push");
  db = await import("@/lib/db");
  const client = await db.db();
  await client.execute("INSERT INTO users (id, phone, created_at) VALUES ('u1', '+14155550001', 0), ('u2', '+14155550002', 0)");
});

beforeEach(() => {
  sent.length = 0;
  answer = () => ({ status: 200 });
});

const tokens = async () => (await (await db.db()).execute("SELECT token, user_id, env FROM push_tokens ORDER BY token")).rows.map((r) => ({ ...r }));

describe("push", () => {
  it("signs in to Apple with a valid ES256 token for the team and key", async () => {
    await push.savePushToken("u1", DEVICE);
    await push.sendPush("u1", { title: "Sam", body: "Hi", url: "/messages/u2" });
    const [head, payload, signature] = sent[0].auth.replace("bearer ", "").split(".");
    expect(JSON.parse(Buffer.from(head, "base64url").toString())).toEqual({ alg: "ES256", kid: "KEY1234567" });
    expect(JSON.parse(Buffer.from(payload, "base64url").toString()).iss).toBe("TEAM123456");
    const ok = verify("sha256", Buffer.from(`${head}.${payload}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"));
    expect(ok).toBe(true);
    expect(sent[0].path).toBe(`/3/device/${DEVICE}`);
    expect(JSON.parse(sent[0].body)).toEqual({ aps: { alert: { title: "Sam", body: "Hi" }, sound: "default" }, url: "/messages/u2" });
  });

  it("tries the live service, then the test one, and remembers which works", async () => {
    await push.removePushTokens("u1");
    await push.savePushToken("u1", DEVICE);
    answer = (host) => (host.includes("sandbox") ? { status: 200 } : { status: 400, reason: "BadDeviceToken" });
    await push.sendPush("u1", { title: "t", body: "b", url: "/" });
    expect(sent.map((s) => s.host)).toEqual(["https://api.push.apple.com", "https://api.sandbox.push.apple.com"]);
    expect(await tokens()).toEqual([{ token: DEVICE, user_id: "u1", env: "sandbox" }]);
    sent.length = 0;
    await push.sendPush("u1", { title: "t", body: "b", url: "/" });
    expect(sent.map((s) => s.host)).toEqual(["https://api.sandbox.push.apple.com"]);
  });

  it("forgets a phone Apple says no longer has the app", async () => {
    answer = () => ({ status: 410, reason: "Unregistered" });
    await push.sendPush("u1", { title: "t", body: "b", url: "/" });
    expect(await tokens()).toEqual([]);
  });

  it("keeps the token on a passing failure", async () => {
    await push.savePushToken("u1", DEVICE);
    answer = () => ({ status: 503, reason: "ServiceUnavailable" });
    await push.sendPush("u1", { title: "t", body: "b", url: "/" });
    expect((await tokens()).length).toBe(1);
  });

  it("gives a phone to whoever signs in on it, and stops on sign-out", async () => {
    await push.savePushToken("u2", DEVICE);
    await push.savePushToken("u2", OTHER);
    expect((await tokens()).map((t) => t.user_id)).toEqual(["u2", "u2"]);
    await push.removePushTokens("u1", OTHER); // not theirs: nothing happens
    expect((await tokens()).length).toBe(2);
    await push.removePushTokens("u2", OTHER);
    expect((await tokens()).map((t) => t.token)).toEqual([DEVICE]);
    await push.removePushTokens("u2");
    expect(await tokens()).toEqual([]);
  });

  it("only takes real device tokens", () => {
    expect(push.isDeviceToken(DEVICE)).toBe(true);
    expect(push.isDeviceToken("short")).toBe(false);
    expect(push.isDeviceToken("z".repeat(64))).toBe(false);
    expect(push.isDeviceToken(null)).toBe(false);
  });
});

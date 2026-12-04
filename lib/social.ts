import { track } from "./activity";
import "server-only";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import type { Row } from "@libsql/client";
import { AuthError, type User } from "./auth";
import { db } from "./db";
import { parseIdentifier } from "./identifier";
import { noteAccepted, noteInviteUsed } from "./notices";
import { pushLater } from "./push";
import { photoUrl } from "./photos";
import { isKind, type Kind } from "./types";

/** Someone else's account, as much of it as other people may see. */
export type Person = {
  id: string;
  name: string | null;
  handle: string | null;
  isPublic: boolean;
  /** Their profile photo's URL, if they've added one. */
  photo: string | null;
};

/** Profile URLs use the handle when there is one, otherwise the (unguessable) user id. */
export const profileRef = (p: { id: string; handle: string | null }) => p.handle ?? p.id;

const toPerson = (r: Row): Person => ({
  id: String(r.id),
  name: r.name ? String(r.name) : null,
  handle: r.handle ? String(r.handle) : null,
  isPublic: Boolean(r.is_public),
  photo: photoUrl(String(r.id), r.photo_at),
});

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function findPerson(ref: string): Promise<Person | null> {
  const client = await db();
  const row = (
    await client.execute({
      sql: `SELECT id, name, handle, is_public, photo_at FROM users WHERE ${UUID_RE.test(ref) ? "id" : "handle"} = ?`,
      args: [UUID_RE.test(ref) ? ref : ref.toLowerCase()],
    })
  ).rows[0];
  return row ? toPerson(row) : null;
}

// ---------- Who can see what ----------

export type Access = "self" | "friend" | "public" | "none";

export async function areFriends(a: string, b: string) {
  const client = await db();
  const row = (
    await client.execute({ sql: "SELECT 1 FROM friendships WHERE user_id = ? AND friend_id = ?", args: [a, b] })
  ).rows[0];
  return Boolean(row);
}

/** Your own trove; friends see every section; anyone sees a public profile; nobody else. */
export async function accessTo(viewerId: string | null, owner: Person): Promise<Access> {
  if (viewerId === owner.id) return "self";
  if (viewerId && (await areFriends(viewerId, owner.id))) return "friend";
  return owner.isPublic ? "public" : "none";
}

// ---------- Profile settings ----------

const HANDLE_RE = /^[a-z0-9][a-z0-9_.]{1,18}[a-z0-9]$/;
const RESERVED = new Set(["admin", "api", "f", "friends", "help", "invite", "login", "me", "s", "settings", "shelf", "trove", "u", "www"]);

export function checkHandle(raw: string): string {
  const handle = raw.trim().toLowerCase().replace(/^@/, "");
  if (!HANDLE_RE.test(handle)) {
    throw new AuthError("Use 3–20 letters, numbers, dots or underscores, starting and ending with a letter or number.");
  }
  if (RESERVED.has(handle)) throw new AuthError("That link is reserved. Try another.");
  return handle;
}

export async function updateProfile(
  userId: string,
  patch: { name?: string; isPublic?: boolean; handle?: string | null; shareActivity?: boolean },
) {
  const client = await db();
  const sets: string[] = [];
  const args: (string | number | null)[] = [];
  const saved: { name?: string | null; isPublic?: boolean; handle?: string | null; shareActivity?: boolean } = {};
  if (patch.name !== undefined) {
    saved.name = patch.name.trim().slice(0, 40) || null;
    sets.push("name = ?");
    args.push(saved.name);
  }
  if (patch.shareActivity !== undefined) {
    saved.shareActivity = patch.shareActivity;
    sets.push("share_activity = ?");
    args.push(patch.shareActivity ? 1 : 0);
  }
  if (patch.isPublic !== undefined) {
    saved.isPublic = patch.isPublic;
    sets.push("is_public = ?");
    args.push(patch.isPublic ? 1 : 0);
  }
  let handle = patch.handle;
  // Going public without a link name: pick a readable one from your name (sahar, sahar27…).
  if (patch.isPublic && handle === undefined) {
    const me = (await client.execute({ sql: "SELECT name, handle FROM users WHERE id = ?", args: [userId] })).rows[0];
    if (me && !me.handle) handle = (await freeHandle(String(patch.name ?? me.name ?? ""))) ?? undefined;
  }
  if (handle !== undefined) {
    saved.handle = handle ? checkHandle(handle) : null;
    if (saved.handle) {
      const taken = (
        await client.execute({ sql: "SELECT 1 FROM users WHERE handle = ? AND id != ?", args: [saved.handle, userId] })
      ).rows[0];
      if (taken) throw new AuthError("That link is taken. Try another.");
    }
    sets.push("handle = ?");
    args.push(saved.handle);
  }
  if (!sets.length) return saved;
  try {
    await client.execute({ sql: `UPDATE users SET ${sets.join(", ")} WHERE id = ?`, args: [...args, userId] });
  } catch (err) {
    // Someone claimed the same handle a moment ago.
    if (saved.handle && /UNIQUE/i.test(String(err))) throw new AuthError("That link is taken. Try another.");
    throw err;
  }
  return saved;
}

/** A free handle based on a name, or null if the name has nothing usable in it. */
async function freeHandle(name: string): Promise<string | null> {
  const base = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 16);
  if (!base) return null;
  const client = await db();
  const tries = [base, ...Array.from({ length: 4 }, () => `${base}${randomInt(10, 1000)}`)];
  for (const handle of tries) {
    if (!HANDLE_RE.test(handle) || RESERVED.has(handle)) continue;
    const taken = (await client.execute({ sql: "SELECT 1 FROM users WHERE handle = ?", args: [handle] })).rows[0];
    if (!taken) return handle;
  }
  return null;
}

// ---------- Friends ----------

/** A friend, with how much they share in each collection and what they're into right now. */
export type Friend = Person & {
  counts: Record<Kind, number>;
  now: { kind: Kind; title: string } | null;
  /** How many of their recommendations you've saved, and how many of yours they've saved (their private ones aside). */
  fromThem: number;
  fromMe: number;
  /** In your circle. Only you know. */
  inCircle: boolean;
};

export async function listFriends(userId: string): Promise<Friend[]> {
  const client = await db();
  const { rows } = await client.execute({
    sql: `SELECT u.id, u.name, u.handle, u.is_public, u.photo_at,
            (SELECT COUNT(*) FROM books b WHERE b.user_id = u.id AND b.private = 0 AND b.kind = 'book') AS n_book,
            (SELECT COUNT(*) FROM books b WHERE b.user_id = u.id AND b.private = 0 AND b.kind = 'podcast') AS n_podcast,
            (SELECT COUNT(*) FROM books b WHERE b.user_id = u.id AND b.private = 0 AND b.kind = 'screen') AS n_screen,
            (SELECT COUNT(*) FROM books b WHERE b.user_id = u.id AND b.private = 0 AND b.kind = 'place') AS n_place,
            -- What they're on right now is activity, so quiet items and people who don't share it are left out.
            (SELECT b.kind || ':' || b.title FROM books b WHERE b.user_id = u.id AND u.share_activity = 1 AND b.private = 0
              AND b.quiet = 0 AND b.status = 'reading' ORDER BY b.status_at DESC LIMIT 1) AS now,
            (SELECT COUNT(*) FROM books b WHERE b.user_id = ?1 AND b.rec_user_id = u.id) AS from_them,
            (SELECT COUNT(*) FROM books b WHERE b.user_id = u.id AND b.private = 0 AND b.rec_user_id = ?1) AS from_me,
            EXISTS (SELECT 1 FROM circle c WHERE c.user_id = ?1 AND c.friend_id = u.id) AS in_circle
          FROM friendships f JOIN users u ON u.id = f.friend_id
          WHERE f.user_id = ?1
          ORDER BY ${circlesOn() ? "in_circle DESC, " : ""}lower(coalesce(u.name, '')), f.created_at`,
    args: [userId],
  });
  return rows.map((r) => {
    const now = r.now ? String(r.now) : null;
    const split = now ? now.indexOf(":") : -1;
    const kind = now ? now.slice(0, split) : null;
    return {
      ...toPerson(r),
      counts: { book: Number(r.n_book), podcast: Number(r.n_podcast), screen: Number(r.n_screen), place: Number(r.n_place) },
      now: now && isKind(kind) ? { kind, title: now.slice(split + 1) } : null,
      fromThem: Number(r.from_them),
      fromMe: Number(r.from_me),
      inCircle: circlesOn() && Boolean(r.in_circle),
    };
  });
}

/** Makes two people friends (both directions) and clears any requests between them. */
export async function befriend(a: string, b: string) {
  if (a === b) throw new AuthError("That’s you.");
  const client = await db();
  const now = Date.now();
  await client.batch(
    [
      { sql: "INSERT INTO friendships (user_id, friend_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING", args: [a, b, now] },
      { sql: "INSERT INTO friendships (user_id, friend_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING", args: [b, a, now] },
      {
        sql: `DELETE FROM friend_requests WHERE
                (from_user = ?1 AND to_identifier IN (SELECT phone FROM users WHERE id = ?2 UNION SELECT email FROM users WHERE id = ?2))
             OR (from_user = ?2 AND to_identifier IN (SELECT phone FROM users WHERE id = ?1 UNION SELECT email FROM users WHERE id = ?1))`,
        args: [a, b],
      },
    ],
    "write",
  );
}

export async function unfriend(userId: string, friendId: string) {
  const client = await db();
  await client.execute({
    sql: "DELETE FROM friendships WHERE (user_id = ?1 AND friend_id = ?2) OR (user_id = ?2 AND friend_id = ?1)",
    args: [userId, friendId],
  });
  await client.execute({
    sql: "DELETE FROM circle WHERE (user_id = ?1 AND friend_id = ?2) OR (user_id = ?2 AND friend_id = ?1)",
    args: [userId, friendId],
  });
}

/**
 * Circles (a starred few whose picks come first) are off for now: with few friends at the start, there's nothing to
 * rank. The table, setCircle and /api/friends/circle stay, so CIRCLES=on brings the ordering back as it was (the stars
 * on the People tab would need adding back too).
 */
export const circlesOn = () => process.env.CIRCLES === "on";

/** How many friends a circle holds: small enough to mean something. */
export const CIRCLE_MAX = 15;

/** Adds a friend to (or takes them out of) your circle. Returns whether they're in it now. */
export async function setCircle(userId: string, friendId: string, on: boolean): Promise<boolean> {
  const client = await db();
  if (!on) {
    await client.execute({ sql: "DELETE FROM circle WHERE user_id = ? AND friend_id = ?", args: [userId, friendId] });
    return false;
  }
  if (!(await areFriends(userId, friendId))) throw new AuthError("Only friends can be in your circle.", 404);
  const n = Number(
    (await client.execute({ sql: "SELECT COUNT(*) AS n FROM circle WHERE user_id = ? AND friend_id != ?", args: [userId, friendId] }))
      .rows[0].n,
  );
  if (n >= CIRCLE_MAX) throw new AuthError(`Your circle holds ${CIRCLE_MAX} people. Take someone out first.`);
  await client.execute({
    sql: "INSERT INTO circle (user_id, friend_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
    args: [userId, friendId, Date.now()],
  });
  return true;
}

const MAX_REQUESTS_PER_DAY = 30;

/**
 * Asks to be friends with whoever owns a phone number or email. The answer never says whether
 * that person is on Trove (so nobody can probe numbers); a request to someone not here yet waits
 * for them to sign up. If they had already asked you, you become friends straight away.
 */
export async function requestByIdentifier(from: User, input: string, country?: string) {
  const to = parseIdentifier(input, country as Parameters<typeof parseIdentifier>[1]);
  if (!to) throw new AuthError("That doesn’t look like a phone number or email.");
  if (to.value === from.phone || to.value === from.email) throw new AuthError("That’s you.");
  const client = await db();
  const target = (
    await client.execute({ sql: `SELECT id FROM users WHERE ${to.kind === "email" ? "email" : "phone"} = ?`, args: [to.value] })
  ).rows[0];
  return createRequest(from, to.value, to.display, target ? String(target.id) : null);
}

/** Same, from someone's profile page: we know who they are, but the requester never sees their contact. */
export async function requestByUserId(from: User, targetId: string) {
  const client = await db();
  const row = (await client.execute({ sql: "SELECT phone, email, name FROM users WHERE id = ?", args: [targetId] })).rows[0];
  if (!row) throw new AuthError("That person isn’t on Trove.", 404);
  const identifier = String(row.phone ?? row.email);
  return createRequest(from, identifier, row.name ? String(row.name) : "Trove member", targetId);
}

async function createRequest(from: User, identifier: string, display: string, targetId: string | null) {
  const client = await db();
  if (targetId) {
    if (targetId === from.id) throw new AuthError("That’s you.");
    if (await areFriends(from.id, targetId)) return { status: "friends" as const };
    const theyAsked = (
      await client.execute({
        sql: "SELECT 1 FROM friend_requests WHERE from_user = ? AND to_identifier IN (?, ?)",
        args: [targetId, from.phone ?? "", from.email ?? ""],
      })
    ).rows[0];
    if (theyAsked) {
      await befriend(from.id, targetId);
      // They'd asked first: asking back is a yes.
      await noteAccepted(targetId, from.id);
      return { status: "friends" as const };
    }
  }
  const recent = (
    await client.execute({
      sql: "SELECT COUNT(*) AS n FROM friend_requests WHERE from_user = ? AND created_at > ?",
      args: [from.id, Date.now() - 24 * 60 * 60 * 1000],
    })
  ).rows[0];
  if (Number(recent.n) >= MAX_REQUESTS_PER_DAY) throw new AuthError("That’s a lot of requests for one day. Try again tomorrow.", 429);
  const added = await client.execute({
    sql: `INSERT INTO friend_requests (id, from_user, to_identifier, to_display, created_at) VALUES (?, ?, ?, ?, ?)
          ON CONFLICT (from_user, to_identifier) DO NOTHING`,
    args: [randomUUID(), from.id, identifier, display, Date.now()],
  });
  // If they're already on Trove, a heads-up on their phone (once per request, not on asking again).
  if (added.rowsAffected) {
    const to =
      targetId ??
      (await client.execute({ sql: "SELECT id FROM users WHERE phone = ?1 OR email = ?1", args: [identifier] })).rows[0]?.id;
    if (to) pushLater(String(to), { title: "Trove", body: `${from.name ?? "Someone"} wants to be friends on Trove.`, url: "/friends" });
  }
  return { status: "sent" as const };
}

export type IncomingRequest = { id: string; from: Person; hint: string; createdAt: number };
export type OutgoingRequest = { id: string; display: string; createdAt: number };

/** "+1 ••• 0132" / "s•••@gmail.com": enough to recognise who's asking, not enough to harvest. */
function mask(phone: string | null, email: string | null) {
  if (phone) return `${phone.slice(0, Math.max(2, phone.length - 10))} ••• ${phone.slice(-4)}`;
  if (email) {
    const [local, domain] = email.split("@");
    return `${local.slice(0, 1)}•••@${domain}`;
  }
  return "";
}

export async function incomingRequests(user: User): Promise<IncomingRequest[]> {
  const ids = [user.phone, user.email].filter((v): v is string => Boolean(v));
  if (!ids.length) return [];
  const client = await db();
  const { rows } = await client.execute({
    sql: `SELECT r.id AS request_id, r.created_at, u.id, u.name, u.handle, u.is_public, u.photo_at, u.phone, u.email
          FROM friend_requests r JOIN users u ON u.id = r.from_user
          WHERE r.to_identifier IN (${ids.map(() => "?").join(", ")})
            AND NOT EXISTS (SELECT 1 FROM friendships f WHERE f.user_id = ? AND f.friend_id = u.id)
          ORDER BY r.created_at DESC`,
    args: [...ids, user.id],
  });
  return rows.map((r) => ({
    id: String(r.request_id),
    from: toPerson(r),
    hint: mask(r.phone ? String(r.phone) : null, r.email ? String(r.email) : null),
    createdAt: Number(r.created_at),
  }));
}

export async function outgoingRequests(userId: string): Promise<OutgoingRequest[]> {
  const client = await db();
  const { rows } = await client.execute({
    sql: "SELECT id, to_display, created_at FROM friend_requests WHERE from_user = ? ORDER BY created_at DESC",
    args: [userId],
  });
  return rows.map((r) => ({ id: String(r.id), display: String(r.to_display), createdAt: Number(r.created_at) }));
}

/** Requests waiting between a viewer and someone whose profile they're looking at. */
export async function pendingBetween(viewer: User, otherId: string) {
  const client = await db();
  const ids = [viewer.phone, viewer.email].filter((v): v is string => Boolean(v));
  const [sent, received] = await Promise.all([
    client.execute({
      sql: `SELECT id FROM friend_requests WHERE from_user = ?1
              AND to_identifier IN (SELECT phone FROM users WHERE id = ?2 UNION SELECT email FROM users WHERE id = ?2)`,
      args: [viewer.id, otherId],
    }),
    ids.length
      ? client.execute({
          sql: `SELECT id FROM friend_requests WHERE from_user = ? AND to_identifier IN (${ids.map(() => "?").join(", ")})`,
          args: [otherId, ...ids],
        })
      : Promise.resolve({ rows: [] as Row[] }),
  ]);
  return {
    sentId: sent.rows[0] ? String(sent.rows[0].id) : null,
    receivedId: received.rows[0] ? String(received.rows[0].id) : null,
  };
}

/** Accept or decline a request sent to you, or cancel one you sent. */
export async function respondToRequest(user: User, requestId: string, action: "accept" | "decline" | "cancel") {
  const client = await db();
  const req = (
    await client.execute({ sql: "SELECT from_user, to_identifier FROM friend_requests WHERE id = ?", args: [requestId] })
  ).rows[0];
  if (!req) throw new AuthError("That request is gone.", 404);
  const mine = action === "cancel" ? String(req.from_user) === user.id : [user.phone, user.email].includes(String(req.to_identifier));
  if (!mine) throw new AuthError("That request is gone.", 404);
  if (action === "accept") {
    await befriend(String(req.from_user), user.id);
    await track("friend_added", { userId: user.id, ref: String(req.from_user) });
    await noteAccepted(String(req.from_user), user.id);
  } else await client.execute({ sql: "DELETE FROM friend_requests WHERE id = ?", args: [requestId] });
}

// ---------- Invite links ----------

/** Each person has one invite link; whoever opens it can become their friend with one tap. */
export async function inviteToken(userId: string): Promise<string> {
  const client = await db();
  await client.execute({
    sql: "UPDATE users SET invite_token = ? WHERE id = ? AND invite_token IS NULL",
    args: [randomBytes(9).toString("base64url"), userId],
  });
  const row = (await client.execute({ sql: "SELECT invite_token FROM users WHERE id = ?", args: [userId] })).rows[0];
  return String(row.invite_token);
}

export async function findInviter(token: string): Promise<Person | null> {
  const client = await db();
  const row = (
    await client.execute({ sql: "SELECT id, name, handle, is_public, photo_at FROM users WHERE invite_token = ?", args: [token] })
  ).rows[0];
  return row ? toPerson(row) : null;
}

export async function acceptInvite(user: User, token: string): Promise<Person> {
  const inviter = await findInviter(token);
  if (!inviter) throw new AuthError("That invite link doesn’t work anymore.", 404);
  await befriend(inviter.id, user.id);
  await track("friend_added", { userId: user.id, ref: inviter.id });
  await noteInviteUsed(inviter.id, user.id);
  return inviter;
}

/**
 * Who might have recommended something, for the quick "who told you?": friends (the ones whose picks you saved most
 * recently first, then your circle), and the names you've typed before ("Mom").
 */
export async function recommenders(userId: string): Promise<{ friends: { id: string; name: string }[]; names: string[] }> {
  const client = await db();
  const [friends, names] = await Promise.all([
    client.execute({
      sql: `SELECT u.id, u.name,
              (SELECT max(b.added_at) FROM books b WHERE b.user_id = ?1 AND b.rec_user_id = u.id) AS last_rec,
              EXISTS (SELECT 1 FROM circle c WHERE c.user_id = ?1 AND c.friend_id = u.id) AS in_circle
            FROM friendships f JOIN users u ON u.id = f.friend_id
            WHERE f.user_id = ?1 AND u.name IS NOT NULL
            ORDER BY last_rec IS NULL, last_rec DESC, in_circle DESC, lower(u.name)
            LIMIT 30`,
      args: [userId],
    }),
    client.execute({
      sql: `SELECT rec_name FROM books WHERE user_id = ? AND rec_user_id IS NULL AND rec_name IS NOT NULL
            GROUP BY lower(rec_name) ORDER BY max(added_at) DESC LIMIT 8`,
      args: [userId],
    }),
  ]);
  return {
    friends: friends.rows.map((r) => ({ id: String(r.id), name: String(r.name) })),
    names: names.rows.map((r) => String(r.rec_name)),
  };
}

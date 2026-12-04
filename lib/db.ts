import "server-only";
import { mkdirSync } from "node:fs";
import { createClient, type Client } from "@libsql/client";
import { databaseToken, databaseUrl } from "./config";

/** Thrown when the app is deployed but no database is connected yet. */
export class SetupError extends Error {}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE,
    phone TEXT UNIQUE,
    name TEXT,
    created_at INTEGER NOT NULL
  )`,
  // One live code per identifier; resending replaces it.
  `CREATE TABLE IF NOT EXISTS login_codes (
    identifier TEXT PRIMARY KEY,
    code_hash TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    sends INTEGER NOT NULL DEFAULT 1,
    window_start INTEGER NOT NULL,
    last_sent_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS books (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    work_key TEXT NOT NULL,
    title TEXT NOT NULL,
    author TEXT,
    year INTEGER,
    cover_url TEXT,
    categories TEXT NOT NULL DEFAULT '[]',
    added_at INTEGER NOT NULL,
    UNIQUE (user_id, work_key)
  )`,
  `CREATE INDEX IF NOT EXISTS books_by_user ON books (user_id, added_at DESC)`,
  // category '' means the whole section. One stable link per (user, category).
  `CREATE TABLE IF NOT EXISTS shares (
    slug TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    category TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    views INTEGER NOT NULL DEFAULT 0,
    UNIQUE (user_id, category)
  )`,
  // Server-generated values that must stay stable across restarts (e.g. the code-signing secret).
  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
];

/**
 * Changes to the schema above, applied once each, in order. Never edit a shipped migration;
 * add a new one. Each runs in a transaction together with the row that records it.
 */
const MIGRATIONS: { id: string; statements: string[] }[] = [
  {
    id: "2026-10-12-reading-status",
    statements: [
      // Every existing book was added as "read".
      `ALTER TABLE books ADD COLUMN status TEXT NOT NULL DEFAULT 'read'`,
      `ALTER TABLE books ADD COLUMN status_at INTEGER NOT NULL DEFAULT 0`,
      `UPDATE books SET status_at = added_at`,
      `CREATE INDEX IF NOT EXISTS books_by_status ON books (user_id, status, status_at DESC)`,
      // Share links become one per (user, status, category); SQLite can't change a UNIQUE in place.
      `CREATE TABLE shares_v2 (
        slug TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        status TEXT NOT NULL DEFAULT 'read',
        category TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        views INTEGER NOT NULL DEFAULT 0,
        UNIQUE (user_id, status, category)
      )`,
      `INSERT INTO shares_v2 (slug, user_id, status, category, created_at, views)
        SELECT slug, user_id, 'read', category, created_at, views FROM shares`,
      `DROP TABLE shares`,
      `ALTER TABLE shares_v2 RENAME TO shares`,
    ],
  },
  {
    id: "2026-10-12-friends-and-privacy",
    statements: [
      // Private books are seen by their owner only: not friends, not public profiles, not share links.
      `ALTER TABLE books ADD COLUMN private INTEGER NOT NULL DEFAULT 0`,
      // Profiles are private (friends only) until their owner makes them public.
      `ALTER TABLE users ADD COLUMN is_public INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE users ADD COLUMN handle TEXT`,
      `ALTER TABLE users ADD COLUMN invite_token TEXT`,
      `CREATE UNIQUE INDEX users_by_handle ON users (handle)`,
      `CREATE UNIQUE INDEX users_by_invite ON users (invite_token)`,
      // One row per direction, so "my friends" is a single indexed lookup.
      `CREATE TABLE friendships (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        friend_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, friend_id)
      )`,
      // Requests are addressed to a phone number or email, so they can wait for people not on Trove yet.
      `CREATE TABLE friend_requests (
        id TEXT PRIMARY KEY,
        from_user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        to_identifier TEXT NOT NULL,
        to_display TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        UNIQUE (from_user, to_identifier)
      )`,
      `CREATE INDEX friend_requests_by_target ON friend_requests (to_identifier)`,
    ],
  },
  {
    id: "2026-10-14-collections",
    statements: [
      // The books table now holds every collection: books, podcasts, and movies & TV ("screen").
      // Work keys are namespaced by source, so UNIQUE (user_id, work_key) still holds across kinds.
      `ALTER TABLE books ADD COLUMN kind TEXT NOT NULL DEFAULT 'book'`,
      `CREATE INDEX IF NOT EXISTS books_by_kind ON books (user_id, kind, status, status_at DESC)`,
      // Share links become one per (user, collection, section, category).
      `CREATE TABLE shares_v3 (
        slug TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        kind TEXT NOT NULL DEFAULT 'book',
        status TEXT NOT NULL DEFAULT 'read',
        category TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        views INTEGER NOT NULL DEFAULT 0,
        UNIQUE (user_id, kind, status, category)
      )`,
      `INSERT INTO shares_v3 (slug, user_id, kind, status, category, created_at, views)
        SELECT slug, user_id, 'book', status, category, created_at, views FROM shares`,
      `DROP TABLE shares`,
      `ALTER TABLE shares_v3 RENAME TO shares`,
    ],
  },
  {
    id: "2026-10-15-places",
    statements: [
      // The cities, regions and countries someone groups their favorite spots under. They name them;
      // the map position and bounds (when the name came from the map) keep spot searches inside.
      `CREATE TABLE destinations (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        country TEXT,
        label TEXT,
        lat REAL,
        lon REAL,
        bbox TEXT,
        created_at INTEGER NOT NULL
      )`,
      `CREATE UNIQUE INDEX destinations_by_name ON destinations (user_id, lower(name))`,
      // Spots belong to a destination; deleting it deletes them.
      `ALTER TABLE books ADD COLUMN destination_id TEXT REFERENCES destinations(id) ON DELETE CASCADE`,
      `CREATE INDEX books_by_destination ON books (destination_id)`,
      // Where a spot is (JSON {lat, lon, type, address}), and the owner's note on any item.
      `ALTER TABLE books ADD COLUMN geo TEXT`,
      `ALTER TABLE books ADD COLUMN note TEXT`,
    ],
  },
  {
    id: "2026-10-15-places-been-or-want",
    statements: [
      // Each spot is either somewhere you've been or somewhere you want to go; there's no "going" for places.
      `UPDATE books SET status = 'want' WHERE kind = 'place' AND status = 'reading'`,
    ],
  },
  {
    id: "2026-10-16-recommended-by",
    statements: [
      // Who recommended an item: a friend (whose current name is shown) or a name typed by the owner.
      // rec_name keeps the friend's name as it was, for when their account goes.
      `ALTER TABLE books ADD COLUMN rec_user_id TEXT REFERENCES users(id) ON DELETE SET NULL`,
      `ALTER TABLE books ADD COLUMN rec_name TEXT`,
      `CREATE INDEX books_by_recommender ON books (rec_user_id)`,
    ],
  },
  {
    id: "2026-10-16-friends-table",
    statements: [
      // "Keep this quiet": stays on your lists (and your profile) but never shows on friends' Table.
      `ALTER TABLE books ADD COLUMN quiet INTEGER NOT NULL DEFAULT 0`,
      // Whether what you're into shows on friends' Table at all.
      `ALTER TABLE users ADD COLUMN share_activity INTEGER NOT NULL DEFAULT 1`,
      // Your circle: the friends whose taste you follow most closely. Private to you.
      `CREATE TABLE circle (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        friend_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, friend_id)
      )`,
      `CREATE INDEX books_by_user_status ON books (user_id, status, status_at)`,
    ],
  },
  {
    id: "2026-10-16-item-history",
    statements: [
      // Every time something is added or changes section: the history the Today card and a weekly letter
      // build on. The database keeps it, so no code path can forget to.
      `CREATE TABLE item_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        item_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        status TEXT NOT NULL,
        at INTEGER NOT NULL
      )`,
      `CREATE INDEX item_events_by_user ON item_events (user_id, at)`,
      `CREATE INDEX item_events_by_item ON item_events (item_id)`,
      `CREATE TRIGGER books_added AFTER INSERT ON books BEGIN
        INSERT INTO item_events (user_id, item_id, kind, status, at) VALUES (NEW.user_id, NEW.id, NEW.kind, NEW.status, NEW.status_at);
      END`,
      `CREATE TRIGGER books_moved AFTER UPDATE OF status ON books WHEN NEW.status != OLD.status BEGIN
        INSERT INTO item_events (user_id, item_id, kind, status, at) VALUES (NEW.user_id, NEW.id, NEW.kind, NEW.status, NEW.status_at);
      END`,
      // Removing something removes its history too.
      `CREATE TRIGGER books_removed AFTER DELETE ON books BEGIN
        DELETE FROM item_events WHERE item_id = OLD.id;
      END`,
      // What's already there counts as where history starts.
      `INSERT INTO item_events (user_id, item_id, kind, status, at) SELECT user_id, id, kind, status, status_at FROM books`,
    ],
  },
  {
    id: "2026-10-16-suggestions",
    statements: [
      // "Something else" picks, kept for the day so reopening doesn't ask (or charge) again.
      `CREATE TABLE suggestions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        mood TEXT NOT NULL,
        scope TEXT NOT NULL DEFAULT '',
        day TEXT NOT NULL,
        items TEXT NOT NULL,
        created_at INTEGER NOT NULL
      )`,
      `CREATE INDEX suggestions_by_day ON suggestions (user_id, day)`,
    ],
  },
  {
    id: "2026-10-17-first-run",
    statements: [
      // When someone finished (or skipped) getting started. People who already have things never see it.
      `ALTER TABLE users ADD COLUMN started_at INTEGER`,
      `UPDATE users SET started_at = created_at WHERE EXISTS (SELECT 1 FROM books b WHERE b.user_id = users.id)`,
      // Up to three things you pick for people who join through your invite link.
      `CREATE TABLE starter_picks (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        item_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        PRIMARY KEY (user_id, item_id)
      )`,
    ],
  },
  {
    id: "2026-10-19-thanks",
    statements: [
      // "Sahar loved your pick": closing the loop with whoever recommended something. The title and kind are kept,
      // so the note still reads right if the item is later removed.
      `CREATE TABLE thanks (
        id TEXT PRIMARY KEY,
        from_user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        to_user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        item_id TEXT REFERENCES books(id) ON DELETE SET NULL,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        cover_url TEXT,
        message TEXT,
        created_at INTEGER NOT NULL,
        seen_at INTEGER,
        UNIQUE (from_user, item_id)
      )`,
      `CREATE INDEX thanks_to ON thanks (to_user, seen_at, created_at)`,
    ],
  },
  {
    id: "2026-10-20-feedback",
    statements: [
      // What people tell whoever runs Trove: dictated or typed, with who and where, for reading as text.
      `CREATE TABLE feedback (
        id TEXT PRIMARY KEY,
        user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        name TEXT,
        contact TEXT,
        text TEXT NOT NULL,
        page TEXT,
        created_at INTEGER NOT NULL
      )`,
      `CREATE INDEX feedback_by_time ON feedback (created_at)`,
    ],
  },
  {
    id: "2026-10-24-metrics",
    statements: [
      // Who brought someone in, and through what: an invite link, a shared list, or a profile.
      `ALTER TABLE users ADD COLUMN invited_by TEXT REFERENCES users(id) ON DELETE SET NULL`,
      `ALTER TABLE users ADD COLUMN came_via TEXT`,
      // What people do, for the numbers page (lib/metrics.ts). Saves and moves are already in item_events and
      // thank-yous in thanks; this holds the rest. `visitor` is an anonymous browser id, for people not signed in yet.
      `CREATE TABLE activity (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
        visitor TEXT,
        action TEXT NOT NULL,
        ref TEXT,
        at INTEGER NOT NULL
      )`,
      `CREATE INDEX activity_by_action ON activity (action, at)`,
      `CREATE INDEX activity_by_user ON activity (user_id, action, at)`,
    ],
  },
  {
    id: "2026-10-27-cover-check",
    statements: [
      // When Trove last looked for a real cover for something saved without one (lib/covers.ts).
      `ALTER TABLE books ADD COLUMN cover_checked_at INTEGER`,
    ],
  },
  {
    id: "2026-10-27-photos",
    statements: [
      // Profile photos (lib/photos.ts), and when each was set, for its URL.
      `CREATE TABLE IF NOT EXISTS photos (
        user_id TEXT PRIMARY KEY,
        data BLOB NOT NULL,
        type TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      )`,
      `ALTER TABLE users ADD COLUMN photo_at INTEGER`,
    ],
  },
  {
    id: "2026-11-04-messages",
    statements: [
      // Messages between two friends (lib/messages.ts), often asking about something one of them has.
      `CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        from_user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        to_user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        body TEXT NOT NULL,
        -- What it's about, as it was then, so it still reads right if the item changes or goes.
        item_kind TEXT,
        item_key TEXT,
        item_title TEXT,
        item_author TEXT,
        item_cover TEXT,
        created_at INTEGER NOT NULL,
        read_at INTEGER
      )`,
      `CREATE INDEX IF NOT EXISTS messages_to_unread ON messages (to_user, read_at)`,
      `CREATE INDEX IF NOT EXISTS messages_from ON messages (from_user, created_at)`,
    ],
  },
  {
    id: "2026-11-05-notices",
    statements: [
      // News for you about your friends (lib/notices.ts): someone you invited joined, or said yes.
      `CREATE TABLE IF NOT EXISTS notices (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        friend_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at INTEGER NOT NULL,
        seen_at INTEGER
      )`,
      `CREATE INDEX IF NOT EXISTS notices_unseen ON notices (user_id, seen_at)`,
    ],
  },
  {
    id: "2026-11-05-own-juno",
    statements: [
      // Whose Juno this is: each person gets their own imaginary friend (lib/sample-friend.ts).
      `ALTER TABLE users ADD COLUMN sample_of TEXT`,
      `CREATE INDEX IF NOT EXISTS users_sample_of ON users (sample_of)`,
    ],
  },
  {
    id: "2026-11-14-film-tag",
    statements: [
      // "Movies" is now "Film", on saved titles and on ideas kept for the day.
      `UPDATE books SET categories = REPLACE(categories, '"Movies"', '"Film"') WHERE kind = 'screen' AND categories LIKE '%"Movies"%'`,
      `UPDATE suggestions SET items = REPLACE(items, '"Movies"', '"Film"') WHERE items LIKE '%"Movies"%'`,
      `UPDATE books SET author = REPLACE(author, 'Movie · ', 'Film · ') WHERE kind = 'screen' AND author LIKE 'Movie · %'`,
    ],
  },
  {
    id: "2026-12-02-limits",
    statements: [
      // How often something has been done in its current window: code requests per network, photo reads per person
      // (lib/limits.ts).
      `CREATE TABLE IF NOT EXISTS limits (key TEXT PRIMARY KEY, window_start INTEGER NOT NULL, count INTEGER NOT NULL)`,
    ],
  },
  {
    id: "2026-12-02-pmf",
    statements: [
      // "How would you feel if you could no longer use Trove?": each person's latest answer (lib/pmf.ts).
      `CREATE TABLE IF NOT EXISTS pmf_answers (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        answer TEXT NOT NULL,
        reason TEXT,
        at INTEGER NOT NULL
      )`,
    ],
  },
  {
    id: "2026-12-02-push",
    statements: [
      // Where to send someone's notifications: one row per phone with the app (lib/push.ts). `env` is Apple's
      // "sandbox" for builds run from Xcode, "production" for TestFlight and the App Store.
      `CREATE TABLE IF NOT EXISTS push_tokens (
        token TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        env TEXT,
        updated_at INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS push_tokens_user ON push_tokens (user_id)`,
    ],
  },
];

async function migrate(client: Client) {
  await client.execute("CREATE TABLE IF NOT EXISTS migrations (id TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)");
  const done = new Set((await client.execute("SELECT id FROM migrations")).rows.map((r) => String(r.id)));
  for (const m of MIGRATIONS) {
    if (done.has(m.id)) continue;
    try {
      await client.batch(
        [...m.statements, { sql: "INSERT INTO migrations (id, applied_at) VALUES (?, ?)", args: [m.id, Date.now()] }],
        "write",
      );
    } catch (err) {
      // Another server instance may have just applied it; that's fine. Anything else is real.
      const applied = await client.execute({ sql: "SELECT 1 FROM migrations WHERE id = ?", args: [m.id] });
      if (!applied.rows.length) throw err;
    }
  }
}

type DbState = { client: Client; ready: Promise<void> };
const globalForDb = globalThis as unknown as { __troveDb?: DbState };

function init(url: string): DbState {
  if (url.startsWith("file:")) {
    const path = url.slice("file:".length);
    const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
    if (dir) mkdirSync(dir, { recursive: true });
  }
  const client = createClient({ url, authToken: databaseToken() });
  const ready = (async () => {
    await client.execute("PRAGMA foreign_keys = ON");
    if (url.startsWith("file:")) await client.execute("PRAGMA journal_mode = WAL");
    await client.batch(SCHEMA, "write");
    await migrate(client);
  })();
  return { client, ready };
}

export async function db(): Promise<Client> {
  const url = databaseUrl();
  if (!url) throw new SetupError("This deployment has no database connected yet.");
  const state = (globalForDb.__troveDb ??= init(url));
  try {
    await state.ready;
  } catch (err) {
    // Don't cache a failed connection (bad token, network blip); the next request retries.
    if (globalForDb.__troveDb === state) globalForDb.__troveDb = undefined;
    state.client.close();
    throw err;
  }
  return state.client;
}

import "server-only";
import { AuthError } from "./auth";
import { db } from "./db";

export const HOUR = 60 * 60 * 1000;
export const DAY = 24 * HOUR;

/**
 * Counts one more of something (a code request from one network, a photo read by one person) in its current window.
 * True if it's within `max`; false, and not counted, once the window is full. One statement, so simultaneous requests
 * can't slip past.
 */
export async function spend(key: string, max: number, windowMs: number): Promise<boolean> {
  const client = await db();
  const now = Date.now();
  const windowOpen = now - windowMs;
  const res = await client.execute({
    sql: `INSERT INTO limits (key, window_start, count) VALUES (?1, ?2, 1)
          ON CONFLICT (key) DO UPDATE SET
            count = CASE WHEN limits.window_start > ?3 THEN limits.count + 1 ELSE 1 END,
            window_start = CASE WHEN limits.window_start > ?3 THEN limits.window_start ELSE excluded.window_start END
          WHERE limits.window_start <= ?3 OR limits.count < ?4
          RETURNING count`,
    args: [key, now, windowOpen, max],
  });
  // Now and then, clear out windows that ended long ago.
  if (Math.random() < 0.01) await client.execute({ sql: "DELETE FROM limits WHERE window_start < ?", args: [now - 2 * DAY] }).catch(() => {});
  return res.rows.length > 0;
}

/** Like spend, but says no with `message` (a 429) when the window is full. */
export async function spendOrRefuse(key: string, max: number, windowMs: number, message: string) {
  if (!(await spend(key, max, windowMs))) throw new AuthError(message, 429);
}

/** The visitor's network address, as Vercel passes it on; "unknown" when there's none (local development). */
export function clientIp(req: Request) {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip")?.trim() || "unknown";
}

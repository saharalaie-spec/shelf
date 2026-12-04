import "server-only";
import type { User } from "./auth";
import { db } from "./db";

/**
 * "How would you feel if you could no longer use Trove?" Very, somewhat or not disappointed: when more than 40% of
 * the people who really use it say "very", it's a strong sign Trove meets a need. Each person's latest answer counts.
 */
export const PMF_ANSWERS = ["very", "somewhat", "not"] as const;
export type PmfAnswer = (typeof PMF_ANSWERS)[number];
export const isPmfAnswer = (a: unknown): a is PmfAnswer => PMF_ANSWERS.includes(a as PmfAnswer);

/** Asked once someone has used Trove for a week and saved a handful of things: enough to have an opinion. */
const ASK_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
const ASK_AFTER_ITEMS = 5;

export async function savePmfAnswer(user: User, answer: PmfAnswer, reason: string | null) {
  const client = await db();
  await client.execute({
    sql: `INSERT INTO pmf_answers (user_id, answer, reason, at) VALUES (?1, ?2, ?3, ?4)
          ON CONFLICT (user_id) DO UPDATE SET answer = ?2, reason = COALESCE(?3, pmf_answers.reason), at = ?4`,
    args: [user.id, answer, reason?.trim().slice(0, 500) || null, Date.now()],
  });
}

/** Whether to ask this person now: in for a week, five or more things saved, and not asked yet. */
export async function shouldAskPmf(userId: string, now = Date.now()): Promise<boolean> {
  const client = await db();
  const row = (
    await client.execute({
      sql: `SELECT u.created_at,
              (SELECT COUNT(*) FROM books b WHERE b.user_id = u.id) AS items,
              EXISTS (SELECT 1 FROM pmf_answers p WHERE p.user_id = u.id) AS answered
            FROM users u WHERE u.id = ?`,
      args: [userId],
    })
  ).rows[0];
  if (!row) return false;
  return !Number(row.answered) && now - Number(row.created_at) >= ASK_AFTER_MS && Number(row.items) >= ASK_AFTER_ITEMS;
}

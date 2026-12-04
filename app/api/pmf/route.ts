import { AuthError, requireUser } from "@/lib/auth";
import { readJson, route } from "@/lib/api";
import { isPmfAnswer, savePmfAnswer } from "@/lib/pmf";

/** An answer to "How would you feel if you could no longer use Trove?", and optionally why. */
export const POST = route(async (req: Request) => {
  const user = await requireUser();
  const body = await readJson<{ answer: string; reason: string }>(req);
  if (!isPmfAnswer(body.answer)) throw new AuthError("Pick one of the answers.");
  await savePmfAnswer(user, body.answer, typeof body.reason === "string" ? body.reason : null);
  return Response.json({ ok: true });
});

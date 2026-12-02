import { getCurrentUser, signOut } from "@/lib/auth";
import { readJson, route } from "@/lib/api";
import { isDeviceToken, removePushTokens } from "@/lib/push";

/** Signs out here (and this phone stops getting notifications), or everywhere (and all of them do). */
export const POST = route(async (req: Request) => {
  const body = await readJson<{ everywhere: boolean; pushToken: string }>(req);
  const user = await getCurrentUser();
  if (user) {
    if (body.everywhere === true) await removePushTokens(user.id);
    else if (isDeviceToken(body.pushToken)) await removePushTokens(user.id, body.pushToken);
  }
  await signOut({ everywhere: body.everywhere === true });
  return Response.json({ ok: true });
});

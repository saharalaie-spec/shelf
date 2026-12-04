import { AuthError, requireUser } from "@/lib/auth";
import { readJson, route } from "@/lib/api";
import { isDeviceToken, removePushTokens, savePushToken } from "@/lib/push";

/** This phone wants your notifications: its token from Apple. */
export const POST = route(async (req: Request) => {
  const user = await requireUser();
  const { token } = await readJson<{ token: string }>(req);
  if (!isDeviceToken(token)) throw new AuthError("That isn’t a device token.");
  await savePushToken(user.id, token);
  return Response.json({ ok: true });
});

/** Signing out on this phone: no more notifications to it. */
export const DELETE = route(async (req: Request) => {
  const user = await requireUser();
  const { token } = await readJson<{ token: string }>(req);
  if (isDeviceToken(token)) await removePushTokens(user.id, token);
  return Response.json({ ok: true });
});

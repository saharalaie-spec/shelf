import type { CountryCode } from "libphonenumber-js/min";
import { AuthError, startLogin } from "@/lib/auth";
import { readJson, route } from "@/lib/api";
import { parseIdentifier } from "@/lib/identifier";
import { DAY, HOUR, clientIp, spendOrRefuse } from "@/lib/limits";

/** Codes one network can ask for in an hour, and texts Trove sends in a day, so nobody can run up the bill. */
const PER_NETWORK_PER_HOUR = 20;
const TEXTS_PER_DAY = 500;

export const POST = route(async (req: Request) => {
  const body = await readJson<{ identifier: string; country: CountryCode }>(req);
  const to = parseIdentifier(String(body.identifier ?? ""), body.country);
  if (!to) throw new AuthError("That doesn’t look like a phone number or email.");
  await spendOrRefuse(`codes:${clientIp(req)}`, PER_NETWORK_PER_HOUR, HOUR, "Too many codes asked for from here. Try again in an hour.");
  if (to.kind === "phone") {
    await spendOrRefuse("texts:all", TEXTS_PER_DAY, DAY, "Texting codes is paused for today. Sign in with your email instead?");
  }
  const { devCode, codeInLogs } = await startLogin(to);
  return Response.json({ to, devCode, codeInLogs });
});

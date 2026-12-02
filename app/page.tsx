import { getCurrentUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { fillCovers } from "@/lib/covers";
import { databaseUrl, iosAppUrl, signInChannels, siteUrl } from "@/lib/config";
import { listDestinations } from "@/lib/destinations";
import { shouldAskPmf } from "@/lib/pmf";
import { refreshSampleFriendFor } from "@/lib/sample-friend";
import { suggestEnabled } from "@/lib/suggest";
import { unseenNotices } from "@/lib/notices";
import { unseenThanks } from "@/lib/thanks";
import { todayCandidates } from "@/lib/today";
import { summarize } from "@/lib/trove";
import { unreadCount } from "@/lib/messages";
import { incomingRequests } from "@/lib/social";
import { Home } from "@/components/Home";
import { GetTheApp } from "@/components/GetTheApp";
import { Login } from "@/components/Login";
import { SetupNeeded } from "@/components/SetupNeeded";

export default async function HomePage() {
  if (!databaseUrl()) return <SetupNeeded />;
  const user = await getCurrentUser();
  if (!user)
    return (
      <GetTheApp appUrl={iosAppUrl()}>
        <Login channels={signInChannels()} />
      </GetTheApp>
    );
  // New here: get started first (it can be skipped).
  if (!user.started) redirect("/start");
  await refreshSampleFriendFor(user.id);
  // Anything saved without a cover gets one looked up, after the page is sent.
  after(() => fillCovers(user.id));
  const [summaries, incoming, unread, destinations, thanks, notices] = await Promise.all([
    summarize(user.id, { includePrivate: true }),
    incomingRequests(user),
    unreadCount(user.id),
    listDestinations(user.id, { includePrivate: true, includeEmpty: true }),
    unseenThanks(user.id),
    unseenNotices(user.id),
  ]);
  const [today, askPmf] = await Promise.all([
    todayCandidates(user.id, new Map(destinations.map((d) => [d.id, d.name]))),
    shouldAskPmf(user.id),
  ]);
  return (
    <Home
      user={{
        id: user.id,
        name: user.name,
        contact: user.email ?? user.phone ?? "",
        handle: user.handle,
        isPublic: user.isPublic,
        shareActivity: user.shareActivity,
        photo: user.photo,
        siteUrl: siteUrl(),
      }}
      pendingRequests={incoming.length + unread}
      summaries={summaries}
      today={today}
      thanks={thanks}
      notices={notices}
      suggest={suggestEnabled()}
      askPmf={askPmf}
    />
  );
}

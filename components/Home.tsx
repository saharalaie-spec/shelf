"use client";

import { motion } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { api } from "@/lib/client";
import { VOCAB } from "@/lib/kinds";
import type { Notice } from "@/lib/notices";
import type { Thanks } from "@/lib/thanks";
import type { TodayCandidates } from "@/lib/today";
import type { Summary } from "@/lib/trove";
import { KINDS, STATUSES, type Kind } from "@/lib/types";
import { AccountSheet, type Profile } from "./AccountSheet";
import { CaptureSheet } from "./CaptureSheet";
import { FeedbackSheet } from "./FeedbackSheet";
import { Cover } from "./Cover";
import { SpotTile } from "./Spot";
import { MoodCard } from "./MoodCard";
import { PmfQuestion } from "./PmfQuestion";
import { PushPrompt } from "./PushPrompt";
import { AvatarButton, FriendsButton } from "./HeaderButtons";
import { Avatar, Icon, KIND_ICON, Wordmark, useHydrated } from "./ui";

type Props = {
  /** siteUrl: the address links are shared on (lib/config.ts), when the server knows it. */
  user: Profile & { contact: string; siteUrl: string | null };
  pendingRequests: number;
  summaries: Record<Kind, Summary>;
  today: TodayCandidates;
  /** Friends who loved something you recommended, not yet put away. */
  thanks: Thanks[];
  /** News about friends: someone you invited joined, or said yes. */
  notices: Notice[];
  /** "Something else" ideas are on. */
  suggest: boolean;
  /** Time to ask "How would you feel if you could no longer use Trove?" (lib/pmf.ts). */
  askPmf?: boolean;
};

/** Where you land after signing in: one card per collection. */
export function Home({ user, pendingRequests, summaries, today, thanks, notices, suggest, askPmf = false }: Props) {
  const router = useRouter();
  const [capturing, setCapturing] = useState(false);
  const [feedback, setFeedback] = useState(false);
  const [profile, setProfile] = useState<Profile>({
    id: user.id,
    name: user.name,
    handle: user.handle,
    isPublic: user.isPublic,
    shareActivity: user.shareActivity,
    photo: user.photo,
  });
  const [account, setAccount] = useState(false);
  const updateProfile = useCallback((patch: Partial<Profile>) => setProfile((p) => ({ ...p, ...patch })), []);

  const totals = KINDS.map((k) => STATUSES.reduce((n, s) => n + summaries[k].counts[s], 0));
  const total = totals.reduce((a, b) => a + b, 0);
  const hidden = KINDS.reduce((n, k) => n + summaries[k].hidden, 0);

  return (
    <div className="mx-auto min-h-dvh w-full max-w-3xl pb-16">
      <header className="flex h-16 items-center justify-between px-5 pt-[env(safe-area-inset-top)]">
        <div className="flex items-center gap-2">
          <Wordmark size={24} />
        </div>
        <div className="flex items-center gap-1">
          <FriendsButton pending={pendingRequests} />
          <AvatarButton name={profile.name} photo={profile.photo} contact={user.contact} onClick={() => setAccount(true)} />
        </div>
      </header>

      <section className="px-5 pt-4 pb-6">
        <motion.h1
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="font-serif text-[38px] leading-[1.05] font-medium tracking-tight"
        >
          {profile.name ? `Hi, ${profile.name}` : "Your trove"}
        </motion.h1>
        <p className="mt-2 text-[16px] text-muted">
          {total ? "Pick a collection to add to or browse." : "Pick a collection and add a few favorites."}
        </p>
      </section>

      {notices.length > 0 && <NoticesCard notices={notices} />}
      {thanks.length > 0 && <ThanksCard thanks={thanks} />}
      {askPmf && <PmfCard />}
      <PushPrompt />

      <button
        onClick={() => setCapturing(true)}
        className="mx-5 mb-5 flex w-[calc(100%-2.5rem)] items-center gap-3 rounded-3xl bg-accent p-4 pl-5 text-left text-accent-ink shadow-book active:scale-[0.99]"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-[17px] font-medium">Someone recommended something?</span>
          <span className="block text-[14px] text-accent-ink/65">Save it in seconds.</span>
        </span>
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent-ink text-accent">
          <Icon name="plus" size={22} />
        </span>
      </button>

      <MoodCard candidates={today} suggest={suggest} />

      <ul className="grid gap-3 px-5 sm:grid-cols-2">
        {KINDS.map((kind, i) => (
          <motion.li
            key={kind}
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.05 + i * 0.07, type: "spring", stiffness: 320, damping: 30 }}
          >
            <KindCard kind={kind} summary={summaries[kind]} />
          </motion.li>
        ))}
      </ul>

      <p className="mx-5 mt-6 flex gap-2 text-[13px] leading-snug text-muted">
        <Icon name="people" size={15} className="mt-px shrink-0" />
        Everything you add is visible to your friends. Make anything private from its page.
      </p>
      <button
        onClick={() => setFeedback(true)}
        className="mx-5 mt-5 flex w-[calc(100%-2.5rem)] items-center gap-3 rounded-2xl border border-dashed border-line p-3 pl-4 text-left active:bg-surface-2"
      >
        <Icon name="mic" size={18} className="shrink-0 text-ink-2" />
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-medium">Something off, missing or lovely?</span>
          <span className="block text-[13px] text-muted">Tell us. Talk or type, it takes a second.</span>
        </span>
        <Icon name="chevron" size={16} className="shrink-0 text-muted" />
      </button>
      <FeedbackSheet open={feedback} onOpenChange={setFeedback} />
      <AccountSheet
        open={account}
        onOpenChange={setAccount}
        profile={profile}
        contact={user.contact}
        siteUrl={user.siteUrl}
        countLabel={
          KINDS.map((k, i) => (totals[i] ? VOCAB[k].noun(totals[i]) : null))
            .filter(Boolean)
            .join(" · ") || "Nothing added yet"
        }
        privateCount={hidden}
        onProfile={updateProfile}
      />
      <CaptureSheet open={capturing} onOpenChange={setCapturing} onSaved={() => router.refresh()} />
    </div>
  );
}

/** "Sahar loved your pick": friends closing the loop on what you recommended. */
const NOTICE: Record<Notice["kind"], (name: string) => string> = {
  joined_invite: (n) => `${n} joined Trove from your invite. You’re friends now.`,
  added_invite: (n) => `${n} added you with your invite link. You’re friends now.`,
  joined_waiting: (n) => `${n} joined Trove. Your friend request is waiting for them.`,
  accepted: (n) => `${n} accepted your friend request.`,
  juno: (n) => `Meet ${n}, your imaginary friend. Her taste grew from what you love.`,
};

const PMF_LATER = "trove:pmf:later";
const PMF_LATER_MS = 14 * 24 * 60 * 60 * 1000;

/** The one question, once: answered, it's gone for good; "Not now" puts it away for two weeks on this device. */
function PmfCard() {
  const hydrated = useHydrated();
  const [hidden, setHidden] = useState(() => {
    try {
      return Date.now() - Number(localStorage.getItem(PMF_LATER) ?? 0) < PMF_LATER_MS;
    } catch {
      return false;
    }
  });
  if (!hydrated || hidden) return null;
  const later = () => {
    setHidden(true);
    try {
      localStorage.setItem(PMF_LATER, String(Date.now()));
    } catch {
      // Private browsing: it may come back next time.
    }
  };
  return (
    <section className="relative mx-5 mb-5 rounded-3xl bg-surface p-4 pr-12 shadow-book" aria-label="One quick question">
      <p className="mb-2 text-[13px] font-medium tracking-wide text-muted uppercase">One quick question</p>
      <PmfQuestion onDone={() => setHidden(true)} />
      <button
        onClick={later}
        aria-label="Not now"
        className="absolute top-3 right-3 flex h-9 w-9 items-center justify-center rounded-full text-muted active:bg-surface-2"
      >
        <Icon name="x" size={17} />
      </button>
    </section>
  );
}

/** Someone you invited joined, or said yes: until you put it away, or look at their trove. */
function NoticesCard({ notices }: { notices: Notice[] }) {
  const [shown, setShown] = useState(notices);
  const put = (id: string) => {
    setShown((n) => n.filter((x) => x.id !== id));
    api("/api/notices/seen", { body: { ids: [id] } }).catch(() => {});
  };
  if (!shown.length) return null;
  return (
    <section className="mx-5 mb-5 rounded-3xl bg-surface p-4 shadow-book" aria-label="News from friends">
      <ul className="space-y-3">
        {shown.map((n) => {
          const name = n.friend.name ?? "Someone you invited";
          const friends = n.kind !== "joined_waiting";
          return (
            <li key={n.id} className="flex items-center gap-3">
              <Avatar name={n.friend.name} photo={n.friend.photo} size={44} />
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] leading-snug">{NOTICE[n.kind](name)}</span>
                {friends && (
                  <Link
                    href={`/u/${n.friend.handle ?? n.friend.id}`}
                    onClick={() => put(n.id)}
                    className="mt-0.5 inline-block text-[14px] font-medium text-link underline underline-offset-2"
                  >
                    See {n.friend.name ? `${n.friend.name}’s` : "their"} trove
                  </Link>
                )}
              </span>
              <button
                onClick={() => put(n.id)}
                aria-label="Put away"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted active:bg-surface-2"
              >
                <Icon name="x" size={17} />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ThanksCard({ thanks }: { thanks: Thanks[] }) {
  const [shown, setShown] = useState(thanks);
  const dismiss = (ids: string[]) => {
    setShown((t) => t.filter((x) => !ids.includes(x.id)));
    api("/api/thanks/seen", { body: { ids } }).catch(() => {});
  };
  if (!shown.length) return null;
  return (
    <section className="mx-5 mb-5 rounded-3xl bg-surface p-4 shadow-book" aria-label="From friends">
      <ul className="space-y-3">
        {shown.map((t) => (
          <li key={t.id} className="flex items-center gap-3">
            {t.kind === "place" ? (
              <SpotTile spot={{ categories: [] }} size={44} />
            ) : (
              <Cover book={{ title: t.title, author: null, coverUrl: t.coverUrl }} shape={VOCAB[t.kind].shape} className="w-11 shrink-0" rounded="rounded-[3px]" />
            )}
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] leading-snug">
                <b className="font-medium">{t.from.name}</b> loved your pick <span className="font-medium">{t.title}</span>
              </span>
              {t.message && <span className="mt-0.5 block text-[14px] text-ink-2 italic">“{t.message}”</span>}
            </span>
            <button
              onClick={() => dismiss([t.id])}
              aria-label="Put away"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted active:bg-surface-2"
            >
              <Icon name="x" size={17} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function KindCard({ kind, summary }: { kind: Kind; summary: Summary }) {
  const v = VOCAB[kind];
  const { counts, covers, now } = summary;
  const total = counts.read + counts.reading + counts.want;
  const parts =
    kind === "place"
      ? // "20 spots in 4 places"
        [total && `${v.noun(total)}${summary.areas ? ` in ${summary.areas} ${summary.areas === 1 ? "place" : "places"}` : ""}`]
      : [
          counts.read && `${counts.read.toLocaleString()} ${v.sections.read.toLowerCase()}`,
          counts.reading && `${counts.reading.toLocaleString()} ${v.sections.reading.toLowerCase()}`,
          counts.want && `${counts.want.toLocaleString()} ${v.countSuffix.want}`,
        ];
  const summaryLine = parts.filter(Boolean).join(" · ");
  const square = v.shape === "square";
  const empty = !total;

  return (
    <Link
      href={`/${v.slug}`}
      className="relative flex h-48 overflow-hidden rounded-[28px] p-5 text-ink shadow-book ring-1 ring-line/70 ring-inset transition-transform duration-200 active:scale-[0.98] sm:h-64"
      style={{ background: `linear-gradient(150deg, ${v.tint}, color-mix(in oklab, ${v.tint} 93%, var(--ink)))` }}
    >
      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-surface/70 text-ink-2">
          <Icon name={KIND_ICON[kind]} size={20} />
        </span>
        <h2 className="mt-auto font-serif text-[30px] leading-none font-medium tracking-tight">{v.label}</h2>
        <p className="mt-2 truncate text-[14px] text-ink/80">
          {empty
            ? {
                book: "Add the books you’ve read",
                podcast: "Add the shows you love",
                screen: "Add what you’ve watched",
                place: "Add the spots you loved",
              }[kind]
            : summaryLine}
        </p>
        {now && (
          <p className="mt-0.5 truncate text-[14px] text-ink">
            {v.nowVerb} {now}
          </p>
        )}
      </div>

      {/* A small fan of the latest covers in the top corner, clear of the text below. */}
      <div className="pointer-events-none absolute top-5 right-5 h-[88px] w-[150px]" aria-hidden>
        {(empty ? [null, null, null] : covers.slice(0, 3)).map((c, i, arr) => {
          const offset = arr.length - 1 - i;
          return (
            <div
              key={c?.key ?? i}
              className="absolute top-0"
              style={{
                right: offset * 34,
                width: square ? 66 : 56,
                transform: `rotate(${(offset - 1) * 7}deg) translateY(${offset * 4}px)`,
                zIndex: 10 - offset,
              }}
            >
              {c && kind === "place" ? (
                <SpotTile spot={c} size={66} className="!shadow-none" />
              ) : c ? (
                <Cover book={c} shape={v.shape} rounded={square ? "rounded-[7px]" : "rounded-[4px]"} />
              ) : (
                <div className={`${square ? "aspect-square rounded-[7px]" : "aspect-[2/3] rounded-[4px]"} border border-white/25 bg-white/10`} />
              )}
            </div>
          );
        })}
      </div>
    </Link>
  );
}

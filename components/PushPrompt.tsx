"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { pushPermission, sendSavedPushToken, turnOnPush } from "@/lib/push-client";
import { Button, Icon } from "./ui";

const LATER = "trove:push:later";
const LATER_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * In the iPhone app, until they've decided: a card offering notifications, so iPhone's own question comes when they
 * choose it, with the reason in front of them. "Not now" puts it away for a month on this phone.
 */
export function PushPrompt() {
  const [show, setShow] = useState(false);
  const [asking, setAsking] = useState(false);

  // Signed in now: this phone's notifications are for this person (it may have been someone else, or no one, before).
  useEffect(() => {
    sendSavedPushToken().catch(() => {});
  }, []);

  useEffect(() => {
    let later = 0;
    try {
      later = Number(localStorage.getItem(LATER) ?? 0);
    } catch {
      // No storage: ask anyway.
    }
    if (Date.now() - later < LATER_MS) return;
    pushPermission()
      .then((p) => setShow(p === "prompt"))
      .catch(() => {});
  }, []);

  if (!show) return null;
  const notNow = () => {
    setShow(false);
    try {
      localStorage.setItem(LATER, String(Date.now()));
    } catch {
      // It may come back next time.
    }
  };
  const turnOn = async () => {
    setAsking(true);
    try {
      if (await turnOnPush()) toast("Notifications are on.");
    } catch {
      // iPhone said no, or couldn't ask: nothing to do.
    }
    setShow(false);
  };

  return (
    <section className="relative mx-5 mb-5 rounded-3xl bg-surface p-4 pr-12 shadow-book" aria-label="Notifications">
      <p className="font-serif text-[19px] leading-tight font-medium">Get a heads-up from friends</p>
      <p className="mt-1 text-[15px] leading-snug text-muted">
        Know when a friend messages you, wants to be friends, or joins from your invite.
      </p>
      <Button onClick={turnOn} loading={asking} className="mt-3" icon={<Icon name="sparkle" size={18} />}>
        Turn on notifications
      </Button>
      <button
        onClick={notNow}
        aria-label="Not now"
        className="absolute top-3 right-3 flex h-9 w-9 items-center justify-center rounded-full text-muted active:bg-surface-2"
      >
        <Icon name="x" size={17} />
      </button>
    </section>
  );
}

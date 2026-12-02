"use client";

import { useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/client";
import { Button } from "./ui";

const OPTIONS = [
  ["very", "Very disappointed"],
  ["somewhat", "Somewhat disappointed"],
  ["not", "Not disappointed"],
] as const;
type Answer = (typeof OPTIONS)[number][0];

/**
 * "How would you feel if you could no longer use Trove?" One tap saves the answer; a line about why is optional.
 * `onDone` runs once they've answered (and sent or skipped the why).
 */
export function PmfQuestion({ onDone }: { onDone?: () => void }) {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [reason, setReason] = useState("");
  const [sending, setSending] = useState(false);

  const pick = async (a: Answer) => {
    setAnswer(a);
    try {
      await api("/api/pmf", { body: { answer: a } });
    } catch (err) {
      toast.error((err as Error).message);
      setAnswer(null);
    }
  };
  const finish = async (withReason: boolean) => {
    if (withReason && reason.trim() && answer) {
      setSending(true);
      try {
        await api("/api/pmf", { body: { answer, reason } });
      } catch (err) {
        toast.error((err as Error).message);
        setSending(false);
        return;
      }
    }
    toast("Thank you.");
    onDone?.();
  };

  return (
    <div>
      <p className="font-serif text-[19px] leading-tight font-medium">How would you feel if you could no longer use Trove?</p>
      <div className="mt-3 grid gap-2" role="radiogroup" aria-label="How would you feel">
        {OPTIONS.map(([value, label]) => (
          <button
            key={value}
            role="radio"
            aria-checked={answer === value}
            onClick={() => pick(value)}
            className={`h-11 rounded-full border px-4 text-left text-[15px] font-medium transition-colors active:scale-[0.98] ${
              answer === value ? "border-accent bg-accent text-accent-ink" : "border-line bg-surface text-ink"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {answer && (
        <>
          <label className="mt-4 mb-1.5 block text-[14px] text-muted" htmlFor="pmf-reason">
            What&rsquo;s the main thing Trove gives you? (optional)
          </label>
          <textarea
            id="pmf-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
            maxLength={500}
            className="block w-full resize-none rounded-2xl border border-line bg-surface px-4 py-2.5 text-[16px] leading-snug outline-none focus:border-ink"
          />
          <div className="mt-2 flex gap-2">
            <Button onClick={() => finish(true)} loading={sending} className="flex-1">
              Done
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

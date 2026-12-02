import type { Metadata } from "next";
import { LegalPage, SupportAndFeedback } from "@/components/LegalPage";

export const metadata: Metadata = { title: "Privacy · Trove" };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy" updated="December 2, 2026">
      <p>
        Trove is a place to keep the books, podcasts, films, shows and places you love, and to find what&rsquo;s next
        through your friends. This page says what we keep about you, why, who can see it, and how to remove it.
      </p>

      <h2>What we keep</h2>
      <ul>
        <li>
          <strong>Your phone number or email</strong>, to send your sign-in codes and to know it&rsquo;s you.
        </li>
        <li>
          <strong>Your profile</strong>: your name, plus a photo and a name for your profile link if you add them.
        </li>
        <li>
          <strong>What you save</strong>: titles, places, your notes, tags, who recommended something, and what you mark
          private.
        </li>
        <li>
          <strong>Your friends and messages</strong>: who you&rsquo;re friends with, invites, and messages you send them.
        </li>
        <li>
          <strong>How Trove is used</strong>: simple events such as signing in, opening a friend&rsquo;s trove or sending
          an invite, so we can see whether Trove is working. We use no outside analytics or advertising trackers.
        </li>
        <li>
          <strong>Photos you choose to read</strong> (a book cover, a screenshot) are sent to be read and are not kept.
        </li>
      </ul>

      <h2>Who can see it</h2>
      <ul>
        <li>Your friends on Trove see what you save, except anything you mark private, and never who recommended it to you.</li>
        <li>Anyone with a link you share sees what that link covers.</li>
        <li>We don&rsquo;t sell your information, and we don&rsquo;t use it for advertising.</li>
      </ul>

      <h2>Text messages</h2>
      <p>
        If you sign in with your phone number, we text you a one-time code each time you ask for one, and nothing else.
        <strong>
          {" "}
          We don&rsquo;t share your phone number or your consent to receive texts with anyone for marketing or
          promotional purposes.
        </strong>{" "}
        Your number is shared only with the text-message provider that delivers the code.
      </p>

      <h2>Removing it</h2>
      <p>
        You can delete anything you&rsquo;ve saved at any time. To delete everything, open your account in the app and
        tap <strong>Delete account</strong>: your account, what you saved, your photo and your messages are removed.
      </p>

      <h2>Age</h2>
      <p>
        Trove is for people 16 and older. We don&rsquo;t knowingly keep information about anyone younger; if we learn
        we have, we delete it.
      </p>

      <h2>Changes</h2>
      <p>If this policy changes, we&rsquo;ll update this page and the date at the top.</p>

      <SupportAndFeedback />
    </LegalPage>
  );
}

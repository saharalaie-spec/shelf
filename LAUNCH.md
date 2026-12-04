# Launch checklist

The last step before inviting people: the accounts, keys and the domain. Do them in this order; some need the one
before. Every key goes in Vercel (Project → Settings → Environment Variables), never in a chat or the code. After
adding or changing any, redeploy (Deployments → ⋯ → Redeploy).

Prices are what these services list as of late 2026; check each one's pricing page before paying.

## Next steps, in order

Who does each: **you** (accounts, money, testing) or **Claude** (code).

1. **Sign-in by text message.** You: start the Twilio sign-up and toll-free number (step 2 below) now, since the
   carriers' approval takes days. Claude: the privacy policy and terms pages, and the consent line on the sign-in
   screen, which the approval asks for.
2. ~~**Sign-in by email.**~~ Done: codes come from hello@mytrove.me through Resend.
3. ~~**Apple Developer Program**~~ Done; `APPLE_TEAM_ID` is set.
4. **Phone features.** Built: push notifications (messages, friend requests, invitees joining, yeses) and invite
   links that open the app. You: the APNs key, `APNS_KEY` and `APNS_KEY_ID` in Vercel, and a new build from Xcode
   (APP.md, "Push notifications").
5. **TestFlight public link** (step 7). You: upload a build from Xcode; Claude: the steps. Then share one link with
   your first friends; no App Store yet.
6. **Brand.** Claude: "Keep what you love. Find what's next." and the new mission on the sign-in screen, the app
   description and BRAND.md.
7. **North-star metric.** Claude: "weekly next-finders" on the Numbers page.
8. **Google Maps** (step 3). Spot search uses OpenStreetMap today, which misses places Google Maps has (Local Jones
   in Denver, for one). You: a Google Cloud project with Places API (New), a key restricted to it, a budget alert,
   then `GOOGLE_PLACES_API_KEY` in Vercel and a redeploy; spots then come from Google Maps. Claude: city search
   ("New place", "Where?") on Google too.
9. **App Store**, when you're ready to go public (step 7).

**Before inviting people** (from Anthropic's founder's playbook, MVP stage):

- [x] **Security review.** Done (December 2026): no way found to see or change someone else's things. Fixed: a limit
  on codes per network (20 an hour) and on texts overall (500 a day), 40 photo reads per person a day, security
  headers, https-only covers, Next.js 16.4.6. You: in Twilio, Messaging → Settings → Geo permissions, allow only the
  United States (and Canada if wanted).
- [ ] **"Very disappointed" question.** Claude: "How would you feel if you could no longer use Trove?" on the
  feedback page; more than 40% "very disappointed" is a meaningful sign people need it.
- [ ] **Coming back.** Claude: day-7 and day-30 return rates on the Numbers page, next to weekly next-finders. You:
  pick the targets before inviting (for example, 40% back after 7 days, 25% after 30).

## 1. The domain (paid, about $10–20 a year)

- [x] Buy a domain: **mytrove.me**, at Vercel.
- [x] Add it to the Vercel project (Settings → Domains).
- [ ] Set `APP_URL` to `https://mytrove.me` and redeploy, so invite and share links use it.

Needed before email codes (step 2), which are sent from an address at your domain.

## 2. Sign-in codes (needed: without them, nobody new can sign in)

Pick one or both.

- [x] **Email** with Resend (free for the first few thousand emails a month): create an account at resend.com, add and
  verify your domain from step 1, create an API key. Set `RESEND_API_KEY` and `EMAIL_FROM` (like
  `Trove <hello@trove.example>`).
- [ ] **Text messages** with Twilio (paid per message, plus a phone number each month). US carriers only deliver texts
  from a registered sender, and approval takes days to a few weeks, so start early:
  - [ ] Create an account at twilio.com and upgrade it from trial (a trial only texts numbers you verify yourself).
  - [ ] Buy a **toll-free number** (Phone Numbers → Buy a number → Toll-free). For one-time codes it's the simplest
    to get approved, and doesn't need a registered business.
  - [ ] Submit its **toll-free verification** (Messaging → Regulatory Compliance, or the number's page). It asks for:
    the use case ("one-time sign-in codes"), a sample message ("Your Trove code is 123456"), how people agree to get
    texts (the line under the phone box on mytrove.me), and links to the privacy policy and terms. Those pages and
    that line are being added (next steps, 1); submit once they're live.
  - [ ] Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_FROM` (the toll-free number, like `+18885550123`),
    then redeploy. Texts may wait in Twilio until the verification is approved.
- [ ] Remove `ALLOW_DEV_CODES` once codes really arrive.
- [ ] Test with a number or email that has never used Trove.

## 3. Google Cloud (one project for both keys)

- [ ] Create a project at console.cloud.google.com.
- [ ] **Books API** (free): APIs & Services → Library → Books API → Enable. Create an API key (Credentials → Create
  credentials → API key), restrict it to the Books API. Set `GOOGLE_BOOKS_API_KEY`. Makes book search find what Open
  Library doesn't have, above all books in Persian and other languages. Without a key Google allows no searches at
  all, so today only Open Library is searched.
- [ ] **Places API (New)** (needs billing turned on; Google gives a monthly free allowance, then charges per search):
  enable it, create a second key restricted to it. Set `GOOGLE_PLACES_API_KEY`. Makes spot search and Go out's ideas
  use Google Maps. Set a budget alert (Billing → Budgets & alerts) so a surprise can't happen.
- [ ] **To build first:** city search ("Where?" in Go out, New place) on Google too. Today it uses the free map,
  with built-in cities and countries as backup, even when the key is set; ask for this change before adding the key.

## 4. Claude (paid by use)

- [ ] `ANTHROPIC_API_KEY` from console.anthropic.com: reading photos and screenshots, ideas, "say what you're after",
  and researching places on the web.
- [ ] In the Console, check Settings → Capabilities: web search is on (it is unless someone turned it off).
- [ ] Set a monthly spend limit (Settings → Limits). Web search costs extra per search (Go out's research uses up to 3
  per request).

## 5. Free extras

- [ ] `TMDB_API_KEY` from themoviedb.org (free): better movie & TV search and posters, and the only source that finds
  films by their Persian (or other non-Latin) titles. Without it, Film & TV relies on IMDb's search box, which has no
  official API and could be blocked at any time.
- [ ] `FEEDBACK_EMAIL`: to get feedback by email as well as on `/feedback`.

## Other countries and languages (later)

Search works in any language already: Persian, Russian, Japanese titles and places are found and matched. What's set
for the US is which edition of each catalog answers: Apple's podcast and film store, TMDB's titles and release
years, and the language map names come back in. To set Trove up for another country, set `TROVE_COUNTRY` (two
letters, like `CA` or `GB`) and `TROVE_LANGUAGE` (like `en` or `fr`) in Vercel; nothing else changes (lib/locale.ts).
The app's own words are English for now. "Where to watch" already opens JustWatch for the phone's own country.

## 6. Already set, double-check

- [ ] `OWNERS`: your number (opens `/owner`, `/numbers`, `/feedback`).
- [ ] `NOT_COUNTED`: any test accounts, so they stay out of the numbers.
- [ ] The database (`TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`, or `DATABASE_URL` and `DATABASE_AUTH_TOKEN`).
- [ ] Vercel's Hobby plan is free but meant for non-commercial use; if Trove starts making money, move to Pro (paid
  monthly).

## 7. The iPhone app (see APP.md)

- [x] The app runs on your own iPhone from Xcode (free Apple ID; renew every 7 days with ▶).
- [x] **Apple Developer Program**: enroll as an individual at developer.apple.com ($99 a year).
- [ ] **Invites open the app** (APP.md, "Invite links that send people to the app"): set `IOS_APP_URL` and
  `APPLE_TEAM_ID`, and add Associated Domains in Xcode.
- [ ] **TestFlight public link**: App Store Connect → the app → TestFlight → External Testing → add a group, add the
  build, turn on the public link. Apple checks the first build (about a day). Builds expire after 90 days: upload a
  fresh one from Xcode before then; the link stays the same.
- [ ] **App Store**, when ready: screenshots, description, privacy policy and support links, a sign-in for Apple's
  reviewers, then submit for review (usually 1–3 days).

## 8. Last checks on your phone

- [ ] Sign in as a brand-new person, from an invite link.
- [ ] Search a newer book (e.g. typing "Take the lead betsy myers").
- [ ] Go out → say what you're after: picks come with a "via …" source.
- [ ] Remove Trove from your home screen and add it again, for the new icon.

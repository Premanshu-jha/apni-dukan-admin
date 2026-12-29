# Clozest Admin

The website the Clozest team uses: the field team visits new and edited shops and approves them, sends them back
or suspends them; support looks up a customer's strikes; the super admin manages the team and the OTP test mode. It
is phone-first (the field team uses it on the street), dark only, and talks only to
[apni-dukan-backend](https://github.com/Premanshu-jha/apni-dukan-backend) (the admin API from the backend PR "Admin
roles, OTP test mode, field-visit pages").

| Who | How they get in | What they see |
| --- | --- | --- |
| Admin, designation Field agent (`adminRole: ADMIN`, `designation: FIELD_AGENT`) | A super admin adds them in Team with their phone, email, name and the pincodes they cover | Only the businesses assigned to them (dashboard, lists, shop pages and decisions), More |
| Super admin (`SUPER_ADMIN`, no designation, no pincodes; there can be several) | Another super admin, in Team (the first one is set on the backend) | Every business, who checks each and assigning them, Support, Team (members and coverage) and Test mode |
| Anyone else (`NONE`) | Signs in like everywhere else | "This is for the Clozest team" and Sign out, nothing more |

Shop owners use the partner app; customers use the customer app.

## Run it on your laptop

You need Node 22 and the backend running (on your laptop at `http://localhost:8080`, or on Railway). The unit tests (`npm test`) need Node 22.22.2 or later (jsdom 31).

```bash
npm ci
cp .env.example .env.local     # then edit the values
npm run dev                    # http://localhost:5175 (5173 is the customer app, 5174 the partner app)
```

| Setting | What it is | Example |
| --- | --- | --- |
| `VITE_API_URL` | The backend's address, no trailing slash | `http://localhost:8080` or `https://apni-dukan-backend-production.up.railway.app` |
| `VITE_TURNSTILE_SITE_KEY` | Cloudflare Turnstile **site** key (public). Leave empty when the backend has no `TURNSTILE_SECRET_KEY` | `0x4AAAAAAA…` |

Both are public values baked into the page at build time. No secret ever goes in this app.

The backend must allow this site's address in `CORS_ALLOWED_ORIGINS`: add `http://localhost:5175` for local work,
and the deployed address once it is online. To get in the first time, your number must be the super admin on the
backend.

| Command | Does |
| --- | --- |
| `npm run dev` | Dev server with hot reload |
| `npm run typecheck` | TypeScript check |
| `npm run lint` | oxlint |
| `npm test` | Unit tests (Vitest) |
| `npx playwright install chromium` | Once: the browser for the end-to-end tests |
| `npm run e2e` | End-to-end tests (Playwright): a real browser drives the app against a fake backend |
| `npm run build` | Type-check and production build into `dist/` |
| `npm run icons` | Make the PNG icons from `public/icon.svg` (commit them) |

CI (`.github/workflows/ci.yml`) runs type-check, lint, unit tests, build, the end-to-end tests (on Ubuntu 24.04:
Playwright has no Chromium for `ubuntu-latest` yet), the security-headers check (Caddy), `npm audit` (high and
critical) and a gitleaks secret scan on every pull request and on pushes to `main` and `feature/**`. Dependabot
proposes npm and GitHub Actions updates weekly.

### Tests

Every situation on this site is listed in [`docs/scenarios.md`](docs/scenarios.md): the journey, what the API
answers, what the screen shows, which test proves it, and a verdict. New work adds or updates rows there, and
reviews walk the list against the code.

- **Unit tests** (`src/**/*.test.ts`): groups, checklist and timeline labels, how long a shop has waited, India
  time and the test-mode banner, which decisions each status offers, form checks (reason 2–200, note up to 500,
  strike reason, test number, 1–8 hours), Maps and phone links, roles and tabs, error explanations, where sign-in
  goes next, plus the partner app's client and session tests.
- **End-to-end tests** (`e2e/`): Playwright on a phone-sized Chromium (Pixel 7, India time zone) against
  `e2e/mockApi.ts`, a fake backend at `http://api.test` that answers as the admin API contract says, status codes
  and error codes included. `.env.e2e` points the app at it, so tests never reach the internet. Journeys: sign-in,
  recovery, the email and name steps, not on the team, taken off the team, expired and refused sessions, dashboard
  and lists (loading, empty, no match, error, offline, search), the shop page, every decision with its checks,
  both 409s, double taps, notes, support, role guards, Team, Test mode and the banner. A failed run in CI keeps
  its traces.

## Screens

| Screen | Address | Who |
| --- | --- | --- |
| Sign in, code, recovery | `/signin`, `/signin/code`, `/signin/recover` | Everyone |
| Email and name steps | `/welcome/email`, `/welcome/name` | Admins who haven't given them yet |
| Dashboard: what is due (super admins: tickets and salon checks in one list, late ones first), then Kirana / Salon, six counts | `/?type=SALON` | Admins |
| Your day: one person's morning and evening, and what may wake them; each step opens its screen | `/your-day` | Support people, super admin |
| Bookings that reached no phone of their salon, at the very top of the start page: call or copy the salon's numbers, then "Called" (5 s to undo); "Nobody answers": the customer's number, from 3 hours before. Read every 60 s | `/` (super admins), `/tickets` (support people) | Support people, super admin |
| A salon's page: "30 more free days" (how many people came through Clozest and what became of its bookings, why, a second reason when any did, a question, then what the salon has; refused with what to do while money is moving). "Asked near here": who wants to hear of a salon within 5 km | `/shops/:id` | Super admin |
| Tell me when one opens: the requests, oldest first, 50 at a time, with the place on the map and the chat | `/tickets/tell-me` | Support people (their own), super admin |
| Shop list for a type and group, with search, 50 at a time ("Show more shops"); All / Unassigned for waiting groups | `/shops?type=KIRANA&group=FIRST_VISIT&q=&who=UNASSIGNED` | Admins (a field agent: their own only) |
| Shop page: what changed, photos, details (with "Reads: <language>" when the owner saved one), Navigate, Call owner, timeline, decisions; "Check by" with Assign / Reassign | `/shops/:id` | Admins (Assign: super admin) |
| A salon's page: "Walk-in's number", delete one walk-in's number at this salon when they ask (M11) | `/shops/:id` | Super admin |
| A ticket: "Delete a walk-in's number": find the salons holding it, choose one or all, delete (M11) | `/tickets/:id` | Support people, super admin |
| A ticket: "Delete their account" for someone who asks without the app: check who it is, then a tick and the delete (M13) | `/tickets/:id` | Support people (their own), super admin |
| Call-backs waiting: Pro owners to call back, the one due first at the top, Called them | `/tickets/callbacks` | Support people (their own), super admin |
| A salon's page: Check payment again, Stop AutoPay | `/shops/:id` | Super admin |
| Refunds failing (salon plans): Paid back by hand | `/payments/refunds` | Super admin |
| Tickets: mine (Waiting on us / on them / Resolved); super admins: everyone's, Unassigned, by person | `/tickets?view=OPEN&who=` | Support people, super admin |
| A ticket: topic, the visit and its salon, voice messages, older messages, the chat's lines; who asked (account, business, latest bookings, "Reads: <language>"), the conversation, reply / Send & resolve, Close without reply, Give to someone else | `/tickets/:id` | Support people (their own), super admin |
| Serious photos: what to do (Pooja's written procedure, a plain page that opens without a connection too). Linked from Your day, every covered photo, each lock sheet and the offline page | `/procedure.html` | Anybody with the address |
| Salon checks: Find a salon by its code (super admins: or name); Photos (to decide, taken off), Words, Women staff, Numbers (landlines to call, whose online bookings stop soonest first, with the day), Paid more, and Price group (super admins). Lists come 50 at a time ("Show more") | `/salon-checks/:tab` | Support people, super admin |
| One salon: its number for customers ("The owner asked: take the number off", with a required note), what its page says, "How to find us" (can be taken off), women-staff ticks, work photos ("Somebody told us: take it down", "Take it off"), the salon's outside and inside photos (each can be taken off) and what we decided (from a ticket's visit or business line, or by code) | `/salon-checks/salon/:shopId` | Support people, super admin |
| A salon's business page: its price group with ask-the-owner, the same number and page checks, and Refuse / Take off a brand | `/shops/:id` | Super admin |
| The Approve sheet: "Ask about this price" on every listed service (the owner answers in the app) | `/shops/:id` | Super admin, the assigned field agent |
| A ticket from an email whose sender isn't proven: "Send this answer by hand" (copy the text, send it within 24 hours, "I sent it") | `/tickets/:id` | Support people (their own), super admin |
| Strikes: a customer's strikes | `/support` | Super admin |
| Team: members (Edit, Move waiting checks, Remove) and Coverage (pincode → agents) | `/team`, `/team?view=coverage` | Super admin |
| Add or edit a member: phone, email, name, role, designation, pincodes (chips) | `/team/new`, `/team/:id` | Super admin |
| Test mode | `/test-mode` | Super admin |
| App releases: per app (Partner / Customer), the screen updates CI sent (Pull back / Put back, Mark urgent / Not urgent any more) and the version numbers (on the Play Store, oldest allowed) | `/app-releases` | Super admin |
| Analytics: Money (per month and source, monthly money now, CSV per month, Google's fee rates), Subscriptions, People, Bookings, Salons (least used first), App versions; days and pincode filters | `/analytics?s=money&from=&to=&pincode=` | Super admin |
| Leads: Areas (district search, area search chips, search on the map, results and lead list), Follow-ups, Funnel | `/leads?view=areas\|due\|funnel` | Field agents (a tab), super admin (from More; Funnel) |
| Kirana (only with `VITE_KIRANA_ENABLED=true`): open orders, UPI IDs to check | `/kirana`, `/kirana/orders`, `/kirana/upi` | Field agents, super admin |
| Kirana: FSSAI certificates, catalogue reviews, catalogue, product master import, GS1 lookups, scan numbers, failed refunds, payouts | `/kirana/fssai`, `/kirana/reviews`, `/kirana/catalogue`, `/kirana/import`, `/kirana/gs1?status=`, `/kirana/scans?days=`, `/kirana/refunds`, `/kirana/payouts?status=` | Super admin |
| More: profile, Notifications on or off in this browser, Kirana (when switched on), Leads, Payments: refunds failing (with a count), Analytics, Test mode and App releases (super admin), Sign out | `/more` | Admins |

## Flows

### Who gets in

```mermaid
flowchart TD
  A["Signed in"] --> B{"adminRole in the sign-in"}
  B -- "NONE" --> N["This is for the Clozest team (Check again, Sign out)"]
  B -- "ADMIN or SUPER_ADMIN" --> C{"Email, this device's email code (every 12 h) and name done?"}
  C -- "no" --> W["Email step, admin email code, name step"]
  C -- "yes" --> D{"GET /admin/me"}
  W --> D
  D -- "403 or 404 (taken off the team)" --> N
  D -- "200" --> E["Dashboard, with the red banner while test mode is on"]
```

### A shop's way through the field team

```mermaid
flowchart LR
  S["Owner submits"] --> FV["PENDING_VISIT: Waiting for first visit"]
  FV -- "Approve" --> L["APPROVED: Live"]
  FV -- "Send back (reasons ticked)" --> SB["DRAFT: Sent back"]
  SB -- "owner fixes and submits" --> FV
  FV -- "Suspend (reason)" --> SU["SUSPENDED"]
  L -- "owner edits address, pin, GST or photos" --> RC["PENDING_VISIT: Re-check after edit"]
  RC -- "Approve" --> L
  RC -- "Send back / Suspend" --> SB
  L -- "Suspend (reason)" --> SU
  SU -- "Reinstate" --> RC
  L & FV & SB & SU -- "owner closes it (for good)" --> CL["CLOSED: Closed by the owner"]
```

A closed shop is never opened again (its owner registers a new one): no decision applies to it (the backend answers
409 `WRONG_STATUS`), only notes. A hand-over to a new owner doesn't move the shop; its timeline says "Handed over to …".
Closing also removes the shop's personal details (DPDP: the backend's `ShopRetirement`): the owner's name and the
address show as "Removed", the map pin is rounded to the area, and the GSTIN, Udyam number, photos, video and
registration document are gone; the barbers show as "Barber" without photos. A locked copy is kept for a year for
lawful requests only; nothing in this app reads it.

### A business that asks to be forgotten (Leads)

DPDP lets a business owner withdraw consent or ask for their details to be erased. On a lead's sheet, "They asked us
to forget them" opens a confirmation saying what goes; "Yes, forget this business" sends
`POST /admin/leads/{id}/forget {version, pincode}` (the pincode only for a business nobody saved yet). The lead loses
its name, phone, point, note, call-back, assignment and WhatsApp consent, and the notes and numbers in its history;
it is marked **Don't contact** on every list (no Call button), its sheet says "Asked not to be contacted" with
nothing to edit, and saving it is refused (409 `LEAD_FORGOTTEN`). A lead nobody worked on for a year is cleared by the
backend on its own: its sheet says so, and saving it again starts afresh. A teammate's change meanwhile (409
`LEAD_CHANGED`) is shown first, as for a save.

## How it works

### Folders

```
src/
  api/        client, errors, auth (copied from the partner app), admin.ts (one function per admin call, and the
              queries), kirana.ts (the kirana admin calls and queries), types matching the contract
  app/        routes, guards (signed in, on the team, AdminGate with /admin/me, SuperAdminOnly), the shell
  components/ ui kit, code input, Turnstile (copied), Photo (tap to enlarge), Tabs, TestModeBanner
  features/   auth (sign-in steps, not on the team, sign-out), shops (dashboard, list, shop page, decision and
              note sheets), support, team, testmode, more, kirana (menu.ts: who sees which kirana screen; one file
              per screen; common.tsx: the lists' shared states)
  lib/        India time, labels, rules (decisions and form checks), links, roles, phone, storage, device
e2e/          fake backend and journeys
docs/         scenarios.md
```

### Who is let in

The sign-in token's `user.adminRole` decides first: `NONE` sees "This is for the Clozest team" on every address
and the app never calls `/admin` for them (nor runs the email and name steps). For admins, `AdminGate` loads
`GET /admin/me` and gives it to every screen; its role wins over the saved sign-in (it is the backend's current
one). Any admin call refused with 403 or 404 re-reads `/admin/me`, so someone taken off the team, or a super admin
made an ordinary admin, is moved on at once. `SuperAdminOnly` keeps ordinary admins out of `/team` and
`/test-mode`; the backend has the final say (`SUPER_ADMIN_ONLY`).

### Decisions

Every decision sends the shop's `version` as it was on screen when the sheet opened. If the owner changed the shop
meanwhile the backend answers 409 `SHOP_CHANGED`: the page says "The owner changed something; reload and check
again" with Reload, and keeps what was typed for the next try. 409 `WRONG_STATUS` (someone else decided first)
reloads the shop so its new buttons show. Each sheet locks while sending, so a double tap sends once.

**What the owner is told** (backend V84). Send back, Ask to fix and Decline (an address request) take **reasons
ticked from a fixed list** (`reasonCodes`, `ReasonPicker`; the team reads them in English, `REVIEW_REASON_LABELS`;
the owner reads each in their own language in the partner app) and an **optional note** for the owner (`reason`;
2–200 when written, needed with Other; the owner sees it under the reasons, as written, never translated). At least
one reason is needed (`checkReasons` in `lib/rules.ts`, the backend's rules). Suspend still takes a written reason and
the checklist.
- **Which reasons are offered:** a salon gets all 14 (shop front photo, name board, inside photos, the licence
  unreadable / name mismatch / expired / not a trade licence, address, pin, services or prices, opening hours, the
  video, the owner's name, Other); a kirana none of the salon-only ones (licence, services, hours, video). Ask to fix
  on a live re-check lists the photo and video reasons first (`fixReasonsFor`). Declining an address offers only
  Address is wrong, Pin is in the wrong place and Other (`ADDRESS_DECLINE_REASONS`).
- **Reads hint:** above the note, "Reads: Telugu" (the owner's or requester's saved language, `ownerLanguage` /
  `requesterLanguage`) and that the note goes as written: write simply or in their language, prefer the ticks.
  Nothing when no language is saved. The same "Reads" line is on the shop's details, the address request and a help
  ticket.
- **Afterwards** ("The owner was told", the timeline): the reasons ticked as pills with their English labels (Other as
  just "Other"; a code this app doesn't know yet as it is), then the note. Rows from before show the words as before.
- On a phone the sheet's Submit stays in reach (sticky) while the reasons scroll.

### The test-mode banner

`/admin/me` is read every minute and on focus; the banner also checks its end time every 15 seconds, so it goes on
time. Any change on the Test mode screen re-reads `/admin/me` at once.

### Times and photos

Every time is India time (`lib/time.ts`). Photo links last a few minutes: the shop page is re-read every 4 minutes,
and a photo whose link ran out says so.

### Copied from the partner app

`src/api/client.ts`, `errors.ts` (plus the admin messages), `auth.ts`, `src/store/session.ts`,
`src/lib/{phone,storage,device,useNow}.ts`, `src/components/{ui,CodeInput,Turnstile,ErrorBoundary}.tsx` and
`src/features/auth/*` are copies of the partner app's, with this site's storage keys (`ada.*`) and wording. A fix in
one should go to the others until a shared package is worth it.

### Long timelines and the search box

A shop's page shows the first 50 timeline entries; "Show earlier entries" asks `GET /admin/shops/{id}/timeline` with
the page's `timelineNext` (then each answer's `next`), exactly as received, 50 at a time, as the shop list's "Show
more shops" does (failed or offline taps keep what is shown, focus moves to the first new entry, `aria-busy`). The
earlier entries are kept under their own key, the shop page's `timelineNext`: refreshing the shop page doesn't ask them
again (old entries don't change), and when a note or decision pushes the first 50 down, `timelineNext` changes and the
earlier entries are asked again right after the new first 50, as many pages as the admin had loaded; the timeline as
it was stays on screen until they are in (nothing drops or jumps, nothing missing or twice). Entries far off screen aren't
drawn (`content-visibility`).

The search box sends nothing for 1 or 2 letters that aren't a shop number ("7" and "#42" are fine at any length): the
backend refuses those (they match most shops), so the whole list stays with the hint "Type at least 3 letters". If
the backend refuses one anyway, the list says the same instead of "Try again".

### Where the contract left something open

- **403 code from the security config.** Not named in the contract; the fake uses `FORBIDDEN`. The app looks only at
  the status (403 or 404 on `/admin/me` = not on the team).
- **Kirana import in the fake.** The backend matches an imported row to the catalogue's item with its NameMatcher; the
  fake calls it the same product only when the names are equal (any case), otherwise a review. Payouts and failed
  refunds in the fake are only what a test puts there (the backend's payout run isn't imitated).

(Waiting time, the order of checks and the text rules were open in the first contract; the updated contract fixes
them and the app follows it.)

### Two admins, stale pages and weak networks

A decision answered 409 `SHOP_CHANGED` or `WRONG_STATUS` refreshes the dashboard, the lists and the shop, and turns
the decision buttons off until a reload works (a failed reload keeps the banner). `WRONG_STATUS` re-reads the shop at
once and says what it is now. A decision whose answer is lost re-reads the shop: if the shop already shows the
decision, that is a success; otherwise the form stays, with the offline message. For Ask to fix "already shows the
decision" means still waiting with the same reasons ticked (in any order) and the same note: an earlier ask isn't
proof. Every admin write goes through one
path in `api/admin.ts` that re-reads `/admin/me` on 403 or 404.

### Security headers

`security-headers.ts` works them out from the build's variables; the build writes them to
`dist/security-headers.caddy`, which the `Caddyfile` imports (real response headers; the `<meta>` CSP is gone), and
`vite preview` (the end-to-end tests) sends the same. The dev server sends none (hot reload needs inline scripts).

| Header | Value |
| --- | --- |
| `Content-Security-Policy` | `default-src 'self'`; scripts from the site (plus `https://challenges.cloudflare.com` when the Turnstile key is set, also its frame); API calls only to `VITE_API_URL` (was any https address); images from the site, `data:`, `blob:` and `PHOTO_ORIGIN` (was any https address); video (the salon video) from the site and `PHOTO_ORIGIN`; styles allow inline (the Turnstile widget); no plugins; `frame-ancestors 'none'` |
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `X-Content-Type-Options` | `nosniff` |
| `Permissions-Policy` | everything off (`geolocation=()`, camera, microphone, payment, …): directions open Google Maps |

Every end-to-end test fails if the policy blocks anything. CI's `headers` job builds as for production, starts Caddy
with the `Caddyfile` (the build at `/app/dist`, as on Railway) and checks every header on the app, a deep link,
`sw.js`, the manifest and the offline page (`scripts/check-headers.mjs`).

### Notifications

`src/api/push.ts`, `src/features/notifications/`, `public/sw.js`; backend `docs/round-2026-12/api.md` §9. Web Push, per browser
and per sign-in: turned on with one tap on Tickets or Businesses (or the switch on More), off by the switch or by signing out.
The service worker shows what the backend sends and opens its page; an open page goes there itself, without loading again.
Nothing to set here: the key comes from the server (`GET /admin/push-key`). **No change to the Content-Security-Policy or any
header:** the browser itself talks to its push service.

- **Android, Chrome, screen locked:** it comes with the website closed and the phone locked, with sound, as long as Chrome may
  show notifications in the phone's settings. Phones that save battery hard (Xiaomi, Realme, Oppo, Vivo) can hold it back until
  Chrome is allowed to run in the background. "Hide sensitive content" on the lock screen may hide the words.
- **iPhone:** only after the website is added to the Home Screen (iOS 16.4 or later) and opened from there; never from a Safari or
  Chrome tab.
- **Computer:** it comes while Chrome is running, also without this website open; with Chrome fully closed it comes when Chrome
  starts again.

### Installing and offline

`public/manifest.webmanifest` ("Clozest Admin", short "Clozest Team") lists the SVG icon and PNGs (192, 512,
maskable 512) plus `apple-touch-icon.png` for iPhone, all made from `public/icon.svg` by `npm run icons` (sharp);
commit the PNGs after changing the SVG. `public/sw.js` only keeps a small offline page (`offline.html`, its CSS and
the icon): opening the app without a connection shows "You're offline" with "Try again". It also keeps the written
procedure (`procedure.html`, `procedure.css`), which the offline page links to. Nothing else is cached (the
team always works on live data).

The procedure's text is `src/features/day/serious-photos.md`, kept word for word, followed by `cannot-sign-in.md` (a call when you can't sign in). Anybody who knows the address can read this page, so nothing else goes there: how we do
the calls, free days and "Tell me", with what to say, is `src/features/day/jobs.ts`, shown on the signed-in "Your day" (`jobs.test.ts` keeps it off the page). `public/procedure.html` is made from it:
after changing the text run `npx vitest run -u procedure` (CI fails when the two differ), and change `OFFLINE_CACHE`. A new version of `sw.js` waits after installing; the app shows "New version
available — Reload" and only that button switches over. Change `OFFLINE_CACHE` in `sw.js` when the offline page or the
procedure changes.

## Deploying

Railway (a service that builds from `main`). `railway.json` picks Railpack, which sees a Vite site (no `start`
script), runs `npm run build` and serves `dist/` with Caddy, using this repo's `Caddyfile` instead of its default:
every address that isn't a file gets `index.html` (single-page app), `/health` answers 200, and every answer carries
the security headers. Keep the service's Start Command empty in Railway's settings: a start command turns Caddy (and
the headers) off. Set `VITE_API_URL` and `VITE_TURNSTILE_SITE_KEY` as the service's variables (they are read at build
time), `PHOTO_ORIGIN` (in production the account's exact `https://<account>.r2.cloudflarestorage.com`; default
`https://*.r2.cloudflarestorage.com`, where signed photo and video links point). Then
add the site's address to the backend's `CORS_ALLOWED_ORIGINS`. The page asks search engines not to index it.

## Changelog

### Unreleased — the next round (backend `feat/loyalty-switch-2026-12`, #189, goes live first)

- **A booking that reached no phone of its salon** is at the very top of the start page (`features/unreached`): the salon
  with the soonest visit first and open, each further one a line that opens on a tap (one opened stays open when a sooner
  one comes), and "Also late: 1" as a way down to "What is due". A card has who comes and when, the number customers see
  and the owner's with Call and Copy, why, and "Called". "Called" waits 5 seconds with Undo (the backend can't take it
  back) and ticks only the bookings on the screen. Nothing while the list is empty; a list that can't be read says so. Read
  every 60 s and at once when its notification arrives (it rings again an hour before the visit).
- **"Nobody answers"** (`NobodyAnswers.tsx`) shows the customer's number, only on a tap and only from 3 hours before the
  visit (grey until then), with what to say: the customer cancels while we talk, which is free as long as nobody at the salon
  has seen the booking (once the visit has begun the app can't cancel it, and it doesn't count: then without that sentence). The number is component state: not in the query cache, not in storage, gone with
  the card or "Hide the number". The two limits (an hour, a day) are said in the server's words, with when it goes on.
- **"Give 30 more free days"** on a salon's page, super admins only (`FreeDaysSection.tsx`, words in `freeDays.ts`). What
  became of the salon's online bookings stands beside "nobody new". The backend gives the days only while no money is
  moving: each `blocked` code says what to do; those only the POST finds out (Razorpay is asked then, up to 10 s) are kept on
  the page; the reasons typed stay for the next try. 503 and TRY_AGAIN: nothing given, said so. `NOT_AT_RAZORPAY`: the steps
  in Razorpay's dashboard, a tick, then the same call with exactly these ids. Nothing here stops AutoPay: that is the button
  above (the page lists the steps in order; after the trial "Check payment again" comes first), after which the page says "AutoPay is stopped. The free days are not given yet." (for this visit of the page).
- **"Check payment again"** shows for every salon whose trial began (it also reads stopped AutoPays) and names AutoPays
  Razorpay doesn't know. **"Stop AutoPay"** shows also while Razorpay retries a failed charge.
- **By hand:** `PAID_FOR_FREE_DAYS` has the payment's id to copy and the exact steps: in full; at Google without revoke.
- **Tell me when one opens** (`/tickets/tell-me`): from Tickets and from "What is due"; the screen key `salons/tell-me` has a
  name on tickets. "No salon yet" with nothing to answer; once told, the place (or all they wrote) is erased. The ticket says
  what to do and has the map. **"Asked near here"** on a live salon's page lists the open requests within 5 km, nearest first
  (straight line, worked out here from at most the 500 oldest), with our text to copy.
- **Strikes:** a number paused because of a deleted account says it can't be taken back by hand.
- **The written page** (`/procedure.html`, offline store `offline-v7`) opens without signing in, so it has only the
  serious-photos text, unchanged, and three lines for a call when you can't sign in. "Your day" has the three jobs above with
  what to say (free days: super admins only), about 30 minutes in the morning, the evening call for tomorrow, one test booking
  for every new salon, the trials that end soon on Mondays, refunds the same working day, and the loud Gmail sound for all
  three subjects.
- **The next step is one the reader can take:** where it said "ask a developer", it says what to tell Claude, with the ids.
- **The first answer** to a "Tell me" request has its text to copy, on the list and on the ticket.

### Unreleased — city list, salon's page and price groups (backend `feat/city-and-profile-2026-12`, #188, goes live first)

- **A sheet takes no tap in its first half second** (`Scrim` in `components/ui.tsx`, so every sheet). A double tap on
  "Forget this number" could answer "Forget it" by itself and erase a person's messages and files for good. A tap that
  comes too soon lights up the sheet's edge; the keyboard and screen readers count at once. The same again for three steps
  inside an open sheet (`step` of `Sheet`): deleting a walk-in's number (from a salon, or from a ticket) and "Yes, forget
  this business" on a lead. In the browser tests the hand waits for it (`page` in `e2e/helpers.ts`).
- **The last small batch:** the written procedure's new text (offline store `offline-v5`). A picture's link works 10 to 15
  minutes, so a page older than 10 minutes is read again before a picture opens (`src/lib/pictureAge.ts`: work photos, the
  salon's own, cards, ticket pictures); when that read fails, nothing opens and it is said. A photo opened with "Show it" and
  left that long goes back behind "Show it".
- **Salon checks** (under More, for support people and super admins, with a count): work photos customers told us about
  or the check left to us (the soonest due first; put back, take off with a reason, can't tell, false report, lock) and
  those taken off in the last 30 days; owners' own words; "Women staff" hidden or taken off; landlines to call once;
  salons where customers say they paid more (asked, explained, look again in 30 days). One salon's page is reached from
  a ticket's visit or business line, its business page, or **Find a salon by its code**.
- **Price groups** (super admins): owners' notes 20 a page (the group is right, or change the group), and on a salon's
  business page the group, the services that count, where it moves next and its history. A price is never changed by us:
  "Ask about this price" sends the owner a question, and only their yes changes it.
- **Approving a salon** lists its services and prices with a tick, "I looked at the prices" (not on a live re-check).
  The tick stays on the page; the approval call is unchanged.
- **Levels are gone** from the business page: only the brand link stays, for super admins. A brand name the owner wrote
  still keeps Approve off until it is linked or removed.
- **Inside photos are 1 to 3**; a salon with more keeps them and customers see the first 3.
- **Salon cards:** no ads to new people and no links on cards any more.
- While something waits, **Salon checks** is above the notification help on More.
- Each list comes 50 at a time, with "Show more"; after a decision they are read again from the first page. The price
  group's history says it is the latest 50.
- **A salon's number and page texts** for support: what customers see, what waits, the ready line or own words, known
  for, good to know, women staff and landmark. **"The owner asked: take the number off"** (a required note; new online
  bookings stop at once; `NUMBER_CHANGED` is explained).
- **Numbers to call** say which salons lose online bookings, and the day; the soonest are first.
- **Ask about any listed price** on the Approve sheet, for super admins and the assigned field agent.
- **Refuse the brand / Take the brand off** (super admins), with nothing about levels sent to the owner. It replaces
  "Take it off" in the link sheet.
- **A ticket from an email whose sender isn't proven** shows "Send this answer by hand" on top: the text to copy, by
  when, then "I sent it". Only for an unproven sender it says "Not proven", and that the copy of their words goes by hand
  only when their "yes" has the ticket number in it.
- With an older backend, More shows no Salon checks link and the pages say the backend needs its update.
- **What is due** on the start page (super admins): tickets (past or in the last 2 of their 7 days, to be told by hand, Pro
  call-backs), photos, words, women staff, landlines and price group notes in one list, a nude or faked photo on top, then the soonest first, late ones in red
  and in words. Each opens its own item, and Back comes back. What couldn't be read is named, so an empty list never passes
  for "nothing is due". Paid more, salon cards and unanswered tickets are counted below it.
  - Due times: the backend's for tickets and photos. For words, women staff, landlines and price group notes it sends only
    since when they wait, so the page counts 24 hours, as the backend does for a photo's "one working day" (`lib/due.ts`); a
    landline's stop day counts when it is sooner. So on a Sunday they show late a little early, never too late.
  - Requests: two small counts every 30 seconds. A list is read only while its count isn't 0, again when that count changes,
    and every 5 minutes. The bottom bar asks every minute (counts) and every 5 minutes (price notes, cards).
- **The number on More** counts salon checks and salon cards too, not only kirana.
- **Your day**: Deepak's daily routine in plain words, one tap from the start page.
- **A photo told of by email, phone or chat**: on the salon's page, "Somebody told us: take it down", then what they said.
  Nude or faked, under 18 and "this is me" take it off the page at once; then it is decided like any other. One our team saw
  itself: "Take it off" with a reason. The salon's outside and inside photos, and "How to find us", are taken off there too.
- **Find a salon by its name** (super admins; the backend has no search by name for support people).
- A photo that may show somebody under 18 is covered too, and the cover says when not to open it. With reports from several
  people, whose was false is ticked. "The owner removed it" is said.
- **Due marks** on words, women staff, landlines and price group notes; Overdue and Due soon tickets come by their day.
- **Paid more** shows the question to ask, with Copy, before "We asked the owner".
- A ticket's visit says what became of **"I can't find the salon"**, and whether the booking counts as missed now.
- A landline that could be a mobile is marked; a "from" price that keeps a service out of the price group is named.

#### After the support and legal checks (backend 4d9991c3)

- **Covered until tapped, and nothing loads before the tap:** every photo somebody reported (also by email, phone or
  chat), one that may show a child (also after it was taken off), a reported card, and every picture or video sent to us in
  a chat or email. While one work photo of a salon is reported, every photo on that salon's admin page is covered. On the
  business page nothing loads until the reports are read; if they can't be read, the photos wait for a tap. A field agent
  can't read reports, so there only a photo sent back as not allowed is covered.
- **The written procedure** is a page of the site (`/procedure.html`), linked from each lock sheet, each covered photo and
  "Your day", and it opens without a connection.
- **Lock it** for work photos in every state, the salon's outside and inside photos (with a note) and any file of a ticket.
  The sheets say what it is for: a picture that may show a child in a sexual way, or a nude or sexual picture of an adult
  put up without their yes. The Locked list names all four kinds.
- **Kept out of use:** a photo taken off after it was up has no picture for anybody for 180 days; "Put it back" works
  without seeing it. **Locked** ones say so and have nothing to decide.
- **Telling the salon** (nude, faked, under 18): "Tell the salon now" or "Not yet", then "Tell them" on the photo.
- Every decision on a work photo sends the version the screen showed, so a colleague's earlier one isn't overwritten.
- How they told us and the ticket number stand above the reasons. "Your day" starts with "What is due" and says what rings
  at night. A ticket says when a booking was moved after "I can't find the salon". The text for an unproven address no
  longer carries their words, and the page says so.

### Unreleased — came late

- A visit named in a ticket or the support chat, whose customer came late and was added as a walk-in, says "Came late, added as a walk-in", not "Cancelled by the salon" (`cancelReasonCode` CAME_LATE; an older backend: as before).

### Unreleased — words

- "Waiting for our check" instead of "Waiting for a visit" and "Waiting for first visit", and "check" wherever our team's visit was meant (owners are told that nobody visits), and "staff" instead of "barber" where a salon's people are named.

### Unreleased — ads to new people, and hidden cards (the backend goes live first)

- Salon cards names a salon's ad "Ad to new people" ("My salon", "Our prices" or the owner's own picture).
- The waiting list comes a page at a time with its total: what nobody has looked at first, then the other hidden ones. A hidden card says "Hidden from everybody until you decide"; "It's fine" shows it again, for that card only.
- A hidden card's label says "Hidden"; another page of the waiting list starts at its top, and an emptied last page goes back one.
- A double tap on **Check payment again** no longer opens the salon's cards: the last answer stays until the new one.
- Find a salon's cards by its salon code.

### Unreleased — salons' own cards (the backend goes live first)

- **Salon cards** (under More, for support people and super admins): the cards customers told us about, newest report
  first, each with its salon, its picture, its words and its link. Take one off with a reason (the owner is told why),
  Undo, put back, and mark a picture as made with AI. A super admin also opens one salon's cards from its business page.
- **To decide** (`/salon-cards/checks`): own pictures and words a person must decide, with yes or a refusal with its
  reason, the checker's limit and problems, and the salons whose own pictures were stopped. A picture nobody has checked
  stays hidden until someone asks to see it. **Lock it** puts away what may be a sexual picture of a child: nobody can
  open it any more; super admins see the locked ones (never the picture) and can unlock one with a reason.
- Notifications about a reported or waiting card open these two pages.
- On a backend without this yet, More shows no link.
- A take-off refreshes first, so a card a colleague already took off keeps their reason.
- Once a card is taken off it leaves the reported list: Undo, or the **Taken off** tab (`/salon-cards/taken-off`, what
  our team took off in the last 30 days, with Put back).
- **It's fine** puts a reported card away; it comes back, marked "Reported again", when someone else reports it.
- A "yes" on a card whose like our team took off says to put that one back first.
- After an action the answer is brought to the screen and has the focus; **Show it** focuses the picture.

### Unreleased — round 2026-12: support chat, notifications, salon checks (backend `feat/round-2026-12` ce338d5)

Goes live right after the backend: until then a new salon can't be approved (409 `OWNER_NOT_CHECKED`). With an older backend the
screens work as before.

- **Ticket page:** voice messages played in the page, the topic, the visit and its salon (how late it started), the chat's lines
  (new request, solved, opened again), Show older messages (100 a page), and new messages while it is open without losing what is
  typed (read every 15 seconds in front, at once with notifications on, never in a hidden tab). It says the name the person
  sees: "Clozest support · Meena". Photos keep their link for 10 minutes instead of loading again with every reading.
- **Notifications** (above), and the count on the browser's tab: "(2) Clozest Admin".
- **New ticket by hand:** emails and WhatsApp messages make no tickets any more, so this is how such a complaint gets one. A
  sender copied from an inbox fills name and address; "It came just now".
- **The promise is 7 days, not 15:** every screen shows the day the backend gives; no number of days is written here.
- **Salon checks** on the same page: photos sent back one by one with their reasons, the owner's photo compared with our call or
  video before a first approval, the kind, people, level and brand (linked by us), and the team-only video.
- **No trade licence for salons:** the reasons, the check and the follow-up list of salons are gone. One sent before can still be
  opened and removed.
- Deleting an account from a ticket: where it said "write from the email or WhatsApp", it says to write in the app, or to make a
  ticket by hand and send a code.
- **Brand level and branch links are for super admins only** (backend `feat/round-2026-12` d6f0bbf, 403 `SUPER_ADMIN_ONLY`): anyone else
  on the team sees the level and the link read-only with one line saying so, and keeps setting Neighbourhood and Premium. If the
  backend refuses anyway (the role changed meanwhile) the sheet says it plainly. `e2e/mockApi.ts` refuses the same way.
- **Sheets scroll:** the shared bottom sheet has a maximum height and scrolls inside itself, so its title stays on screen at large
  text on a small phone (Ananya H1).
- **WhatsApp thank-yous on hold** (super admins; More, then the page `/whatsapp/holds`; backend 77dc7dd `GET /admin/whatsapp/holds`,
  `POST …/holds/{shopId}/release`): the salons the safety brake holds, how many new yeses, since when, and Release after a question.
- **A walk-in's visit on a ticket** has no booking number: the visit card and the "About:" line no longer end in "·".

### Unreleased — Pro priority support, the salon's plan, payment tools and account deletion (backend `feat/grow-pro` 9b2b795, #120, #122)

- **Tickets:** a **Pro** pill on tickets from Pro salons (list and ticket), Pro tickets first on every page (the
  backend orders them, backend #117: the next page sends `beforePro`; the screen no longer re-sorts), and a **Pro
  only** chip (`?pro=true`, kept in the address). A Pro owner's "Call me back" shows on the row
  ("Call-back asked …") and on the ticket with their sign-in number and **Called them**
  (`POST /admin/tickets/{id}/called`; 409 `WRONG_STATUS` when someone marked it already). History: "Called them back".
- **A salon's page names its plan:** Start, Grow or Pro (the trial's), a move down at the next payment, AutoPay on
  another plan, a plan change waiting, and AutoPay through Google Play. Unpaid salons are hidden whenever payments are
  set up, so "Not paid (hiding not switched on yet)" now reads "Not paid: not hidden while payments aren't set up".
- **Call-backs waiting** (`/tickets/callbacks`, linked from the ticket list; `GET /admin/tickets/callbacks`):
  every Pro owner's call-back not done yet, the one due first at the top (due 10 am India time after they asked),
  **Overdue** or **Call by …**, their sign-in number (a tel link), the salon they own, and **Called them** (the same
  `POST …/called`; 409 `WRONG_STATUS` says someone marked it). A super admin sees everyone's, with who holds each.
  Read again every 30 seconds while in front; at most 200.
- **Super admins' payment tools** (api.md §6a): on a salon's page, **Check payment again** (reads its paid invoices
  back from Razorpay and applies one whose webhook was lost; says what it found) and **Stop AutoPay** (why, 3 to 300
  characters, on the salon's timeline; what happens; a second tap). **More → Payments: refunds failing** lists salon
  plans' refunds Razorpay keeps failing, with a count on the menu, and **Paid back by hand** (how, 3 to 200
  characters; 409 `NOT_FAILING` in words). `src/features/shops/paymentTools.ts`, `PlanRefunds.tsx`.
- **Delete their account (M13, backend #122, api.md §7b)** on a ticket's "Who asked" (support people and super
  admins; `src/features/tickets/AccountDeletion.tsx`): **Check who it is** (`POST …/account-deletion/check`, no
  body) names the account (a customer, or a shop's owner with the shop), and what deleting does (an owner: the shop
  closed first, AutoPay stopped, Google Play renewal stopped, paid days not refunded). Then its own screen: a tick
  that they asked and were told, and **Yes, delete {name}'s account** (`POST …/account-deletion {userId}`; focus on
  Back, never the delete; the sheet can't close mid-call). Every refusal in words: 403 `SUPPORT_ONLY`, 404,
  409 `REQUEST_NOT_VERIFIED` (ask them to write from the account's email or number), 404 `ACCOUNT_NOT_FOUND`,
  409 `TEAM_MEMBER`, 409 `ACCOUNT_CHANGED` (**Check again**), the app's own 409s quoted as the backend sends them,
  400, 429 and 503; a lost answer: tapping again is safe (`alreadyDeleted`). The result says what was closed and
  stopped; the ticket is read again (History: "Account deleted on their request"). Support note: the M13 section of
  `docs/support/walk-in-number-delete.md`.
- **M13 for a ticket made by hand** (backend #126 `cf62656`): the sheet starts with **Send code** (`POST …/account-
  deletion/send-code`: "We've sent a code to the number ending 45. Ask them to read it to you."), the 6-digit box and
  **Check the code** (`…/verify-code {userId, code}`), with the line support must say first ("This code is to DELETE
  your Clozest account. Only read it to me if you asked us to delete it.": the SMS is the generic sign-in code), then the time left ("30 minutes left to check and delete")
  on every step; 409 `CODE_NEEDED` sends support back to it. Refusals in words: `CODE_NOT_NEEDED`, `WRONG_CODE` (tries
  left), `TOO_MANY_ATTEMPTS`, `CODE_EXPIRED`, `TOO_MANY_CODES`/`TRY_LATER`, `SMS_PAUSED`/`SMS_BUDGET`, `SMS_FAILED`,
  and the rest as above. The delete's `autoPayStopPending` reads **AutoPay stop pending** (retried automatically),
  never "stopped"; Stop AutoPay handles the same field when Divya's change sends it. The API client now reads a 202's
  answer (it dropped send-code's body).
- **Backend #124** (`fix/recheck-divya` `8357ad0`): Call-backs waiting pages 200 at a time (**Show more call-backs**,
  `afterDue`/`afterId`); More and Refunds failing show `cancelsStuck` ("N AutoPay cancels Razorpay hasn't confirmed:
  they may still charge."); a salon's page says "AutoPay stop pending" from its subscription's `autoPayStopPending`;
  Paid back by hand says 409 `REFUND_IN_PROGRESS` (check again in 10 minutes) and `REFUND_AT_RAZORPAY` (its refund id
  and status: don't pay by hand) in words.
- **Walk-in lookup lists loyalty-only salons** (backend #120): "Loyalty only" (or "… · loyalty"), why deleting there
  is right, and "Deleted: their loyalty here" after.
- Focus goes on to the next row (or the result) after Called them, Mark paid back and Yes, stop AutoPay, and the
  ticket's number in Call-backs waiting is a 48 px target (Ananya's review).
- **Walk-ins' WhatsApp status** (backend `fix/panel2-kiran` `964f2c0`, `GET /admin/system/whatsapp {live}`): "WhatsApp
  reminders 1 hour before: not live yet" (or "live") in More, Call-backs waiting and the walk-in number tools, so
  support knows whether that reminder really goes (birthday wishes and come-back messages start separately). The M13 result reads **Google Play stop pending** from `googlePlayStopPending`.
- **Backend `feat/grow-pro` e42a052 (Divya):** **No answer** on a call-back (list and ticket; "Tried 2 times, last
  4:10 PM"), support's read-only **Their salon's plan** on a ticket (`GET …/shop-plan`), Google Play stop pending on
  the salon page and Stop AutoPay, Check payment again's new results in words, and `SHOP_CLOSED` refunds. Backend 10963e6: the plan line names how
  AutoPay is paid ("AutoPay on (UPI, Razorpay)") and a plan change waiting ("changing to Start from 12 Jan 2027");
  `REFUNDING_AFTER_STOP` and `AFTER_STOP` in words.
- **A ticket on a small phone with large text** (Ananya): the reply row wraps instead of widening the page past 360
  px, and the pinned reply box is one line ("Tap to write a reply") until it is used; its notes and buttons show when it
  is focused. Closed, one short line still says when a reply won't go the usual way (sent by hand, shown in the app,
  WhatsApp's template first, or waiting until they write).
- Scenario rows PR1–PR38 (renumbered from P1–P29 so every id is unique: the Privacy section keeps P1–P15), A1–A28, W27 (updated) and W28–W29.

### Unreleased — deleting one walk-in's number (M11, backend `feat/grow-pro`)

- **A salon's page has "Walk-in's number"** (super admins; `src/features/shops/WalkInNumberSection.tsx`). When a
  walk-in asks us to delete their number at a salon: type or paste it (+91, 0, spaces are fine), read what goes and
  what stays, tap Next, then "Yes, delete +91 98480 12345" on a second step that names the number and the salon (focus
  starts on Back). It sends `POST /admin/salon/walk-in-numbers/delete {shopId, phone}` and shows what went: how many
  walk-in visits lost the number and whether a birthday was deleted, or that nothing was found there. Offline or a lost
  answer says so; trying again is safe (a second delete finds nothing and says the first most likely did it). 400
  `INVALID_PHONE` goes back to the number; 404 `SHOP_NOT_FOUND` and 403 `SUPPORT_ONLY` in words. A kirana has no such
  section; a closed salon says its numbers already went. The number is kept only in the open sheet (not stored, not
  logged).
- **From the ticket** (support people and super admins; backend #116, `src/features/tickets/WalkInNumbers.tsx`): "Who
  asked" → "Delete a walk-in's number", with the number they wrote from filled in → **Find salons**
  (`POST /admin/salon/walk-in-numbers/lookup {phone}`: every salon holding it, by name, with its walk-in visits and
  birthday) → choose one or all → the same second step naming the number and the salons → one delete per salon, one
  after another, each with its own result; "Try again" sends only the failed ones. The lookup's 429
  `TOO_MANY_REQUESTS` (30 an hour per person) says when to try again; 503 `SERVICE_BUSY` asks for a short wait (not
  repeated on its own). Support note: `docs/support/walk-in-number-delete.md`; scenario rows W1–W27.
- What goes now names the number's loyalty at that salon too (counted visits, unused rewards: backend cecafee). The
  delete's answer doesn't count loyalty, so "wasn't found" / "Nothing left here" no longer say nothing was deleted.

### Unreleased — round 3 of adding to open requests (backend V115, #103)

- **Move** only shows on messages the person is proven to have written (`movable`), with "Only this message" or "This and their N later messages", and names where the new ticket's replies go. The button is 44 px.
- **"Opened from"** reads "Customer app → Booking SB12" (the raw key if unknown), at text-sm.
- **List previews** say "You:" only for your own replies, otherwise the colleague's name or "Support:".
- **"Opened again {date} · first came in {date}"** on the row and the ticket; support's own Reopen no longer restarts Due by.
- **"Tell them yourself"** view (with count) lists tickets where the person still has to be told by hand.
- **"New message"** clears only when the holder opens the ticket (or a super admin opens an unassigned one).
- History labels: "Copy sent to them", "Came back late".
- `admin.ts` doc comments fixed (move: 404 not yours vs 409 changed).
- Support ops and compliance recheck (backend V116, V117): "Tell them yourself" keeps resolved tickets until "I've sent the acknowledgement", most urgent first, each row with "Tell them by …" (red once late); its count turns red with how many are late ("· 3 late"); "Opened from" names the message's own app (`aboutApp`); History labels "Covered by the earlier acknowledgement". The Move sheet counts photos sent from the app for "(and its files)".
- UX re-check: "Opened from" names now come from both apps' real routes (unit test fails when a route has no name, or a name no route), with an item's code shown ("Kirana: a bill (B12X)"); the Move sheet's choice uses the apps' Help card radios; "(and its files)" only when there are files; "Opened again … · first came in …" adds times when both are on one day.

### Unreleased — adding to open requests, and moving a message (backend V114, #103)

- **The list shows what is new on a ticket:** each row has the newest message under the subject ("They wrote: …",
  "You: …", "Note: …", two lines at most) and a **New message** dot while the person wrote after support last opened it
  (`preview`, `previewFrom`, `unread` on the backend's summaries; `src/features/tickets/TicketList.tsx`). A message added
  to an open ticket from the apps now stands out instead of hiding under the old subject. Opening a ticket marks the
  lists to be read again, so the dot goes when you come back.
- **"Opened from: bookings":** a small grey line on a message written from an app screen (`about`, a screen key, in
  English) (`TicketDetail.tsx`).
- **Move to a new ticket:** on each of their messages but the first, "Move to a new ticket" asks first (the message, who
  keeps it, how they are told) and then opens the new ticket, dated when they sent it; both tickets' History says so
  (`MOVED_OUT`, "Moved from CLZ-…"). A ticket that changed meanwhile says so and is read again
  (`adminApi.moveMessage`, `SplitSheet`).
- An older backend without these fields still works (no preview, no dot, no line). `e2e/mockApi.ts` follows the
  backend (previews, unread until opened, due from the last reopen, the move's answers and order); tests
  `e2e/addToOpen.spec.ts`. `playwright.config.ts`: another port with `E2E_PORT`, a running server reused only with
  `E2E_REUSE=1`.

### Unreleased — WhatsApp "kept stopping" in words

- A WhatsApp message the backend marks FAILED with `NO_OUTCOME` (backend #97: every try was cut off before WhatsApp
  answered) now says "Sending kept stopping before WhatsApp answered: tap Try again" instead of "WhatsApp refused it"
  (`src/features/tickets/labels.ts`; tests `src/features/tickets/labels.test.ts`, `e2e/whatsapp.spec.ts`).

### Unreleased — the new Clozest look

Look only: no wording change except the tagline and the ADMIN label; no behaviour or API change. The same brand as the customer app (#47) and the partner app (#73),
from the owner-approved design spec. Stacked on New ticket by hand (#48), which is stacked on WhatsApp tickets (#47):
merge those first. Nothing to do in Railway or Cloudflare.

- **Colours** (`src/index.css`): navy only (bg `#0a1f44`, surface `#0f2752`, raised `#15305f`, line `#24467e`), ink
  `#eef3ff`, muted `#a9b9da`, link `#6fb2ff`. Two blues: `brand` `#3d9bff` (focus rings, switches, progress, the avatar,
  checkboxes) and `brand-deep` `#1c63c4` only to fill the selected tab or chip (white text, a brand edge). Two oranges:
  `action` `#f58a07` with navy text for **the one main button on a screen** (pressed `action-deep` `#e36a00`; no
  gradient or glow) and `accent` `#ffbe7b` (peach: the ticket list's "New message"). Input borders `edge` `#5a7bb5` (3:1 on every
  surface), placeholders at 75% muted, `bad` `#ff8a8a`. Native controls drawn dark (`color-scheme: dark`).
- **Logo:** the approved artwork as a file (`public/brand/logo-on-dark.svg`, the same file as the apps), with ADMIN in
  muted (was orange) and the tagline "Near You. For You." as live text on the sign-in screens. New favicon and
  install icons (`public/icon.svg`, `npm run icons` from it and `scripts/brand/icon-square.svg`); theme colour
  `#0a1f44`. The offline page shows the logo and an orange "Try again"; its store is `offline-v4`.
- **Top bar on the tab screens** (Businesses, Tickets, Strikes, Team, Leads, More): the logo with ADMIN under it
  (tapping it opens the first tab) and the person's initial (to More, as the More tab; hidden from screen readers).
  The screen's title is the page's first heading under it. Inner screens keep their own bar with Back, now solid
  surface with a shadow.
- **Bottom bar:** solid, with outline icons (22 px, stroke 1.75; Strikes a warning triangle, apart from Test mode's flag) instead of the symbols, and the active tab underlined
  in link blue. The counts on Tickets and More are navy on the status red (white on it was under AA).
- **One orange button per screen:** a salon's licence "Check again" and an FSSAI row's "Approve" are now secondary
  (Approve in the footer, and the confirm sheet, are the main ones); while "Yes, search N" asks, the Leads search
  button is secondary.
- The analytics chart's bars are the brand blue (`#3d9bff`).
- A disabled main button is grey at full strength (muted on raised, 6.6:1), not faded. Pinned footers are solid
  surface (no see-through blur).
- Tests: `src/theme.test.ts` (every pair's contrast, deep blue only as a selected fill, no faint placeholders),
  `e2e/brand.spec.ts` (top bar only on tab screens, tagline, one orange button, nothing wider than 360/390 px).
- **Two oranges that look different, as in the apps, and where each goes:** `accent` is now the light orange (peach)
  **#ffbe7b** (was #ff9a1a, too close to the main button's #f58a07). The ticket list's "New message" (words and dot) is
  now peach. `src/theme.test.ts` enforces the apps' rules (no orange tints in any form or in CSS, action only as a
  main-button fill, peach never a button, a large fill or behind light text, no raw orange hex in a utility or an inline style, alpha forms too);
  `e2e/helpers.ts` checks the screen every e2e test ends on, and `e2e/orange-placement.spec.ts` checks the main list
  views (Businesses, Tickets, Strikes, Team, More): one main-orange fill at most.

### Unreleased — New ticket by hand

(Before round 2026-12, see there: emails make no tickets any more.) Extra to the automatic email tickets, which stay as they are (an email to support@clozest.in still becomes a ticket by
itself, with its "We couldn't prove this email came from…" and "sender not proven" warnings, its files "only in the
email: open it in the support Gmail inbox", and "They wrote by email and have no Clozest app"). Needs the backend's
round (`POST /admin/tickets/from-email`, `source: EMAIL_MANUAL`, `replyVia: BY_HAND`, `arrivedAt`, `phoneConfirmed`,
`manualAck`, `POST /admin/tickets/{id}/from-email`, `POST /admin/tickets/{id}/acknowledged`), on top of the WhatsApp
round. **Rollout order:** backend #97, admin #47, backend #98, then this (admin #48). Nothing changes in Cloudflare.

- **New ticket by hand** (`/tickets/new-from-email`, from "✍️ New ticket by hand" on the tickets page): for a complaint
  that didn't come in as a ticket, **by phone, by letter, in person, or an email that didn't become a ticket by
  itself**. Their email address (optional when they gave a mobile number: one of the two is needed), **when it came
  in** (required, India time; not in the future, at most 7 days back: the
  ticket's 24 hours and its Due by count from it), their mobile number if they gave one (an Indian mobile), their name, the
  subject (optional) and what they said (up to 10,000 characters), plus files (up to 5: a photo of the letter, an
  email's attachments; uploaded as for a reply). Each field is checked before sending, in plain words. What is typed
  stays in this browser until the ticket is made, with the form's own id, so a double tap, a lost answer or a reload
  never makes two; the same form sent again with other words is refused, with "Make it a new ticket". The new ticket
  opens with "Ticket CLZ-… made. It's yours."
- **"I've confirmed this is their own number"** (shown once a mobile is typed; off by default, and cleared when the
  number changes): off, the ticket isn't linked to any account and nothing is sent to that number until it writes on
  WhatsApp naming the ticket's number (the ticket says "not confirmed as theirs"); on, a Clozest account's number links the ticket
  ("Matched by the phone number typed in only") and replies go there on WhatsApp.
- **A pasted email about an existing ticket**: when the subject or text names a ticket (CLZ-1042) this person can see,
  the form says "This looks like a reply to CLZ-1042" with a link, and offers **"Add to CLZ-1042 as their message"**
  instead of a new ticket. It is their message when it came from the address on that ticket; otherwise it is kept as
  an **internal note** ("Internal note by … (not shown to them)", in a dashed box). Their message is marked "(Pasted
  by support from an email: sender not proven)", with "· sender not proven". (A reply that reaches
  support@clozest.in with the number in its subject joins its ticket by itself.)
- **How a reply reaches them**, on every ticket: on WhatsApp, emailed, shown in their app, or **kept here: you send it
  yourself** (a ticket made by hand for someone with no account and no WhatsApp: a banner says to email or call them,
  the address and phone given, and after sending "Now send it to them yourself"; files: "attach them to your own email
  to them").
- A ticket made by hand: "Made by hand · Came in …"; "Phone (typed in)"; "Not acknowledged: send the acknowledgement by
  …" (24 hours after it came in). On a ticket answered by hand, **the acknowledgement to copy** ("we've got your
  request", the ticket number and "We'll resolve it by {Due by}", in English and in their language when known) with
  "Copy for an email" and "Copy for a call or letter" (no "reply to this email"), and **"I've sent the
  acknowledgement"** (only on a ticket answered by hand): a reply never clears "Not acknowledged"
  by itself.
- The WhatsApp window line now says "haven't written on WhatsApp in the last 24 hours" (true also for someone who
  never wrote there).
- A screen's pinned footer now sits above the bottom tab bar instead of partly under it, on phones and laptops: New
  ticket by hand (Create ticket), a ticket (Send reply, Send & resolve) and a business (Approve, Add note). Shell gives
  the bar's height, safe area included, as `--tabbar-h`, and Page pins its footer that far up, over the content and
  under the bar (at the bottom on sign-in, which has no bar).
- Above the tab bar a pinned footer no longer adds the phone's safe area again (the bar already does): Shell sets
  `--footer-pb`. One `PageFooter` draws every screen's footer.
- On a short phone (700 px high or less: `short:`), a ticket's reply box is compact: the paperclip (read out as "Add
  photo, video or file") beside Send reply and Send & resolve, tighter gaps and padding, and the box grows to about 3½
  lines, then scrolls (about 60 px less empty, 90 px less typed at 360x640). Same words, same files.
- A business's decision buttons stay on one line ("Send back" wrapped at 360 px).

### Unreleased — WhatsApp tickets

Needs the backend's WhatsApp round (`source: WHATSAPP`, `requesterPhone`, `replyVia`, `whatsapp`,
`whatsappDeliveries`, `POST /admin/tickets/{id}/whatsapp/{deliveryId}/retry`). With an older backend the screen
works as before.

- **WhatsApp tickets** show "WhatsApp" as their source, and the number they wrote from in the list and on the ticket
  (tap to call), also for numbers with no Clozest account.
- **Where the reply goes**, from the backend: "Your reply (sent on WhatsApp)", "(emailed to them)" or "(shown in their
  app)". On WhatsApp: whether the 24-hour window is open (until when), or that a template goes first and the reply
  when they tap Show reply, or that it waits for them to write when no template is set; files can be attached for
  people without an account too.
- **Delivery** under each reply on WhatsApp (sending, sent, delivered, read, waiting, not delivered) and **Try again**
  on one that wasn't delivered, with a red banner at the top; the same for the "Got it" message.
- Messages that came by WhatsApp say so; what the owner typed in the WhatsApp Business app shows as "Owner, from the
  WhatsApp Business app". New history entries (template sent, reply waiting or expired, not delivered or not sent,
  sent again, "Don't WhatsApp", number forgotten).
- **Matched by WhatsApp number only** next to "Who asked" when the profile is the account with that number.
- **Delivery in plain words** ("WhatsApp was down or busy", "This number can't get WhatsApp messages: call them",
  "Template not approved"), the backend's code small after them; "wasn't" / "weren't" by count; expired replies with
  Try again; Try again while offline says so.
- **"Don't WhatsApp them"** / "Allow WhatsApp again" on a WhatsApp ticket; **"Forget this number"** for a number with no
  account (a confirmation says what goes).
- **The 15-day grievance promise** on every ticket: "Due by" (amber in the last 3 days, red "Overdue since" after),
  "Due soon" and "Overdue" filters with counts, and "Not acknowledged" when our "we've got it" didn't reach them.
- **WhatsApp disconnected** banner (open the Business app on the support phone and reconnect), and for super admins
  the WhatsApp messages that couldn't be made into tickets, with Queue again.
- Deploy this before the backend's `WHATSAPP_ENABLED=true`.

### Unreleased — privacy (DPDP)

Needs the backend's privacy round (`POST /admin/leads/{id}/forget`, `forgottenAt` and `forgottenReason` on leads).

- **Leads: "They asked us to forget them"** on a lead's sheet, with a confirmation: the business's details are removed
  and it is marked "Don't contact" for the whole team (see Flows).
- **Forgotten leads shown as such:** "Don't contact" on the card with no Call button, "Asked not to be contacted" on
  the sheet with nothing to edit; a lead cleared after a year without contact says so. The history says what happened.

### Unreleased — kirana admin screens

Needs the backend's `KiranaAdminController` (`/api/v1/admin/kirana/*`) and `VITE_KIRANA_ENABLED=true`; with the switch
off (main today) nothing of this shows and no kirana call is made.

- **More → Kirana** lists the kirana screens a person may use (`src/features/kirana/menu.ts`, `kiranaScreensFor`): a
  super admin all ten; a field agent only Open orders and UPI IDs to check; a support person none. The routes let in
  only the same screens (`KiranaOnly`), so nobody finds out from a 403.
- **Catalogue reviews** (`/kirana/reviews`): barcodes shops disagree on, oldest first, with both items; "It's this one"
  decides after a confirm (it changes every shop's scan and can't be undone here). Someone deciding first (409
  `REVIEW_DONE`) is said and the list read again.
- **Import a product master** (`/kirana/import`): a CSV, at most 2 MB (checked before sending); the result gives the
  counts and lists every bad row the server listed (it lists 200 at most, and says so when more were left out).
- **Catalogue** (`/kirana/catalogue?q=`): search, 50 a page with "Show more items", Edit sends only what changed (with
  the version); the app's checks and the server's reasons show on the fields. Saved by someone else meanwhile (409
  `CATALOGUE_CHANGED`): the sheet keeps what was typed, shows the item as it is now, and Save again sends only this
  admin's changes on the newer version.
- **GS1 lookups** (`/kirana/gs1`): by status with counts, 50 a page, what each status means for the shops, and "Find
  it in the catalogue" for a refused or unknown barcode. **Scan numbers** (`/kirana/scans`): a table per
  day for 1, 7, 30 or 90 days.
- **FSSAI certificates** (`/kirana/fssai`): To check and Refused; Approve with the valid-until date as printed (not
  past), Refuse with the reason the owner reads (and, during a renewal, end the earlier licence now). Each decision
  carries the certificate and status the list showed (409 `FSSAI_CHANGED` when another came or another admin decided).
- **Open orders** (`/kirana/orders`): paid orders still open after 2 hours (a field agent: only their shops'), with Call
  the shop; super admins can cancel one (refunded in full) behind a confirm sheet that needs the reason.
- **UPI IDs to check** (`/kirana/upi`, a field agent: only their shops): the new ID and the one before, Call the owner,
  and what to do if it isn't theirs; "Checked" sends the ID shown (409 `UPI_CHANGED` with the new one if the owner
  changed it meanwhile). **Failed refunds** (`/kirana/refunds`): order numbers, shops, Call the customer, and
  "Settled" with how it was paid back (it leaves the list; the customer sees the refund as done). **Payouts**
  (`/kirana/payouts`): by status, each naming its shop; before Retry, where the money would go (and a warning when it
  is the same UPI ID that failed); then "Sent again" (409 `SENT_AGAIN` the second time).
- **What waits** (`GET /admin/kirana/waiting`): "Kirana waiting: …" on Businesses with a link per screen, a badge on the
  More tab, "N waiting" on More's Kirana entry and on each screen's row.
- **Team:** an agent's waiting visits link per list with their counts ("2 salon visits, 1 shop re-check").
- Map search problems are said in plain words (no setting names) to field agents too.
- Every list: loading, empty, an error with Try again; a failed refresh or "Show more" keeps the rows and says so; a
  list the server caps at 100 without paging says "Showing the first 100 …" when full.
- Not here yet: choosing a third item for a review (only the review's two), and opening the FSSAI certificate's picture
  (the backend gives the team no link to a shop's file).

### Unreleased — Leads: searched areas update by themselves

Needs the backend's "keep searched areas up to date" (`POST /admin/leads/changes`, `/admin/leads/refresh/{pincode}`).
Merge the backend first; until it is live the checks get 404 and the line says it can't check for updates.

- While the Leads page's Areas screen is on screen, searched areas **update by themselves, with no map searches**: a
  salon there that signs up on Clozest (or changes status) shows "Clozest: …" on its card, a lead a teammate worked
  shows their status, and a contacted lead they added appears, marked "New from the team" ("added by a teammate while
  this page was open"). The "On Clozest" filter, the numbers, the area counts and the funnel follow. The updated areas
  stay saved, so a reload shows them as they are now.
- A line under the list (and under the saved areas) says how it's going: "Up to date · checked just now · 2 businesses
  updated 1 min ago · 3 more areas updating", or, when checks don't get through for 2 minutes (no connection, server
  busy, not deployed yet), "Can't check for updates right now. Statuses on the cards may be older". Each area says
  "statuses updated 1 min ago" next to when it was searched. The note under the saved areas says what updates by
  itself and that Search again is needed only for new or closed businesses or a changed phone.
- A card an update takes out of the filters in use (it signed up while you look at "Not on Clozest") stays where it
  was, marked "Changed: no longer matches your filters", until you change a filter: nothing jumps away under
  your thumb. A lead sheet open while a teammate saves that lead says so ("Ravi Field just updated this lead: it is now
  "Called" …"); what you typed stays, and saving shows theirs as before.
- How: right away (after a reload, coming back to the page or the tab) and then every 30 seconds, never while the tab
  is hidden or the phone is locked, at most 4 a minute, one at a time, each given up after 15 s. The page watches the
  searched areas and the pincodes of the businesses in them (a business the map files under the next pincode has its
  lead saved there). Up to 5 changed areas are brought up to date per check, those waiting longest first. A business's
  phone goes back with the scan's key for it (the server uses no other phone for matching). One area the server won't
  take is skipped and the others go on; a refused or failed check waits for the next one.
- An area searched again, or a lead saved, while its update was on the way keeps the newer result; an older save of an
  area finishing after a newer one never replaces it; saving an area reads the other saved areas only when storage is
  full.
- Not seen until the area is searched again: a salon or lead moving to another pincode, a new owner or an owner's new
  phone number. Areas saved before this change are brought up to date once on the first check.

### Unreleased — Leads: find any place in India

- **City or district** finds any place in India, typed any way: a city or another name for it ("Hyderabad",
  "Bangalore"), a district ("Saharsa"), a pincode ("500087"), a post office ("JJ Nagar"). A city covers all its
  districts: "Hyderabad" lists all 169 areas of Hyderabad, Medchal Malkajgiri, Ranga Reddy and Sangareddy (Patancheru,
  Ameenpur, Tellapur), each saying its district.
  A pincode or post office is offered as its city ("500087 · JJ Nagar Colony · Hyderabad"); picking it opens the city
  with that area ticked. Picked places show as "Hyderabad (city), Telangana".
- A name our list lacks ("Yapral") is looked up on the map ("Found on the map (used 1 map search):"), once typing has
  paused about a second; when our list has something that may be a look-alike elsewhere (Madhapur the village), a
  "Not the one? Look up … on the map (uses 1 map search)" row does it on a tap. Enter picks the first row shown.
- A result for one area says "Opens Hyderabad (city) with this area ticked"; the Hyderabad district next to the city
  says "District only". Picking a city replaces the chips of its districts already picked (their ticks stay); removing
  a place keeps areas another picked place still lists. Over 30 areas, a line points to Search areas.
- The **area search** looks across India when nothing matches in the places picked ("Not in the places picked.
  Elsewhere in India:"); tapping a result shows its city or district with that area ticked. Nothing is ever added to
  the data from here.
- The Greater Hyderabad one-taps are gone (the city covers them); the funnel works for a city too.

### Unreleased — Leads: searched areas saved on the page

- Searched areas are saved in the browser tab (sessionStorage, gzip-compressed, per person) so a reload, or going to
  another admin page and back, shows them again **without using map searches**. The browser wipes them when the tab
  is closed; they also go on sign-out, after 24 hours (also while the page stays open; Mapbox allows its results for
  short-term use only), or with **Clear saved results** (asks first). A new tab starts empty. If storage fills up, the
  oldest areas make room.
- Ticking an area already saved shows it from what was saved: the button says "Show 3 areas (2 saved, 1 new)" and only
  new areas ask the map (and count for the "over 10 areas" question); with only saved areas ticked it says "Already
  shown below" and goes to the list. **Search again (uses map searches)** on an area searches just that area; its
  saved results stay until the fresh ones arrive. **Searched (n)** shows only the searched areas.
- Each area says when it was searched (updated every minute); saving still checks the latest and shows anyone else's
  change. While saved areas load after a reload, the page says so.
- If the browser blocks storage (some private windows), the page works as before: a reload searches again.

### Unreleased — Leads

Needs the backend's Leads round (V96–V98, `/admin/leads/...`). Merge the backend first; searching areas also needs
`MAPBOX_TOKEN` on the backend (without it the page says "Searching the map isn't set up yet").

- **Leads** (`/leads`; a tab for field agents, More › Leads for super admins; a card on the home screen): salons and
  beauty businesses found on the map, area by area, for the team to contact and sign up.
  - **Pick a city or district** for all of India: type a city, district, area name or pincode ("kukat" finds Medchal
    Malkajgiri, "has Kukatpally (500072)"; picked that way, Kukatpally goes straight into the area search, ticked);
    several can be picked, and Hyderabad offers "+ Medchal Malkajgiri" and "+ Ranga Reddy" in one tap. Remembered on
    this device until sign-out; removing a district drops its areas from the ticks and the search.
  - **Areas** are pincodes with their post office names. **Search areas** adds chips (name or pincode); the list shows
    only those, and clearing the search brings every area back. "My areas" for a field agent, "Tick all shown".
  - **Search on the map:** ticked areas are searched two at a time, with progress and Stop; a busy server is waited
    for (up to 5 times), an area the map can't place is marked, and a stop (no key, the month's cap, too many this hour,
    signed out) says what to do in plain words (how many minutes to wait). Over 10 areas asks first, with the map
    searches it will use. "Map searches this month: n of cap" shows the usage.
  - **Results:** numbers (found, local, with a phone, on Clozest, high priority, contacted, signed up), areas compared
    (with "to reach": local, a phone, not on Clozest, not contacted), a dot map coloured by kind, what they offer, and
    the lead list: best leads first, filters for **On Clozest / Not on Clozest** and the Clozest status, lead status,
    kind, local or chain, area, with a phone, given to me; search by name, address or phone; 50 at a time; "Copy
    shown rows" for a sheet. Each business shows its kind, chain, priority (our estimate, not a rating), Clozest
    status (super admins: a link to the salon), address, hours, **Call** and **Directions** buttons, and the team's
    work on it. The areas table leads with "To reach"; "Open all week" replaces "7 days".
  - **Update a lead:** status (Not contacted, No answer, Called, Visited, Interested, Not interested; a line under the
    chips says what each means; once tried, "Not contacted" is gone; a signed-up lead's status stays), note, call-back
    date (Tomorrow / In 3 days / Next week in one tap; an overdue one is marked), who works on it (a field agent's new
    lead is theirs by default; only a super admin gives a lead to someone else), and the owner's WhatsApp consent (only
    once someone spoke to them, with a mobile; when and who is recorded). Someone else's save meanwhile is shown: what
    you didn't change takes their values, what you changed stays to save again. A tap outside with unsaved changes
    asks first. The history (in India time) is below, including phone changes.
  - **Follow-ups:** call-backs due today or earlier, past ones marked; **My leads**: every lead given to you that was
    tried, from its saved details (no map search); super admins can see everyone's.
  - **Funnel** (super admins): per area and per person, saved → contacted → interested → signed up.
  - Results are searched live and saved only in this tab, for up to a day (see "searched areas saved on the page"
    above; the map's terms allow short-term use only); the team's own work is always saved.

### Unreleased — Analytics

Needs apni-dukan-backend's analytics round (V93–V94: `/admin/analytics/...`, and the `X-Clozest-Client` header
allowed). Merge the backend first: until it allows the header, the browser would refuse this website's calls.

- **Analytics for super admins** (More › Analytics, `/analytics`): only totals and per-salon figures, worked out by the
  backend every hour, India's days.
  - **Money:** per month, paid, refunded, Razorpay's fee (exact), Google's fee (an estimate at the rates on the page,
    changeable: 15% Play billing, 11% Razorpay picked in the app), and what is left; split by Razorpay (website),
    Razorpay (in the app) and Google Play; the money coming in each month now; each month's payments as a CSV file.
  - **Subscriptions:** paying (by source, how many renew by themselves), in the free trial (and how many set up
    AutoPay), 3 days to pay, hidden, payment problems; started and stopped paying per month; trials ending this week
    without AutoPay and payment problems, each linked to the salon.
  - **People:** accounts and salons now, signups and approvals over the days chosen (and the usual time to approval),
    people active today, in 7 and in 30 days, Play Store app and website apart.
  - **Bookings:** made each day, what became of them, busiest hours and areas; or one pincode's.
  - **Salons:** least used first (when someone of theirs last opened Clozest, bookings over 30 days, setup gaps) or most
    bookings first.
  - **App versions:** phones per version per day, Play Store installs apart from test APKs.
- **Every call says it comes from the admin website** (`X-Clozest-Client: admin-web`), so the team's own use is counted
  apart from customers' and salons'.
- **Urgent screen updates** (App releases): **Mark urgent** on a live release, with one line on what it fixes (asked
  first, "only for serious fixes"): phones that are open get it within about 10 minutes and show "A fix for the app is
  ready" with Restart. **Not urgent any more** takes it back. A release CI marked from a PR titled `[urgent] …` says
  "from an [urgent] PR". Every other release still reaches phones silently.
- Charts are single-colour column charts drawn in SVG (no chart library): hover or Tab to a bar for its value, "Show as
  a table" for the numbers.

### Unreleased — App releases

Needs the backend with V92 (app updates). Deploy the backend first: an older one answers 404 and the page says so.

- **App releases** (super admin, from More): for the partner and the customer app, every screen update CI sent after
  a merge, newest first, 20 at a time: Live / Pulled back / Not finished, the newest live one, the version, commit,
  size and the app level it needs. **Pull back** asks first, naming the release phones move back to (over their next
  two openings of the app); **Put back** makes it live again. Each change says who made it and when. A warning shows
  while releases are live and no Play Store version is filled in.
- **Who gets what:** the version on the Play Store (Google has approved it; phones on a newer version, still in
  review, keep their own screens; empty: no Play Store phone gets screen updates yet) and the oldest allowed version
  (older phones see only "Please update to continue"), both version codes as Play Console shows them (the hints say
  where). Checked before saving (a whole number; the oldest allowed needs the Play Store version and can't be above
  it); raising the oldest allowed version asks first; another super admin's save in between is never overwritten: the
  page shows theirs.
- Field agents and support people don't see it, and its address takes them to their start page.

### 0.20.0 — 2026-11-22

Needs the backend with V86 (the admin email step). **Deploy this app first, then the backend:** with an older
backend nothing changes here (it never says a code is needed).

- **The admin email step:** after the phone code, the admin pages ask for a code sent to your verified email
  ("Check your email", `/welcome/admin-code`), on each device you sign in on and again every 12 hours. The code is
  sent as the screen opens; "Send again" after 30 seconds; the email shown as `a***@example.com`. A stolen phone or a
  copied SIM alone no longer opens the admin pages. It comes after the email step (a new admin confirms their email
  first) and before the name; where you were going (a shop link) is kept. Recovering an account asks for it too.
  Opened again within 10 minutes (a reload, a second tab), it sends no new code, so the one in the inbox keeps
  working. A failed send says why and waits as long as the backend asks. Sign out is on the screen, with "ask the
  super admin" for an inbox you can't open. Taken off the team meanwhile: the not-for-the-team screen.

### 0.19.0 — 2026-11-20

Needs the backend with V83–V84 (each user's language, the fixed reasons). Deploy the backend first, then the partner
app (0.29.0, which shows the reasons to owners), then this one.

- **Fixed reasons for the owner:** Send back, Ask to fix and Decline an address request ask the team to tick one or
  more reasons from a fixed list (English labels here; the owner reads each in their language), with an optional note
  (needed with Other). Suspend is unchanged. Address declines offer only address, pin and Other; Ask to fix lists the
  photo and video reasons first. See "Decisions".
- **"Reads: <language>"** on the business's details, its address request and a help ticket, and above the note in the
  decision sheets with a hint to write simply (or in that language) and prefer the ticks.
- **What the owner was told** and the timeline show the ticked reasons, then the note.
- A lost answer to Ask to fix counts as sent only when the shop shows the same reasons and note.
- The decision sheet's buttons stay in reach on a phone.

### 0.18.0 — 2026-11-16

Needs the backend with V65 (the salon subscription). Deploy the backend first.

- **Subscription on a salon's page**: its state in words (free trial, paid, AutoPay on, "not paid: hidden after
  <day>", "not paid: hidden from customers"), ₹500 a month, the trial end, paid-until, a failed AutoPay payment, and
  Razorpay's status in plain words ("last AutoPay charge failed, Razorpay retrying"). A failed load says so with Try
  again.
- **Super admins: "End trial now (test salon)"**, shown only for a salon in its trial whose owner signed in with an OTP
  test number, so Razorpay's reviewer reaches the payment screen. It asks first, is noted on the salon's timeline, and
  says what happened from the answer.

### 0.17.0 — 2026-11-14

Needs the backend with V59 (credit alerts for the licence checks). Deploy the backend first.

- **"Licence checks (AI)" on the dashboard** (super admins only). On the Salon tab: this credit period's dates, how
  many licences the AI read and what that cost of the monthly budget ("$1.20 of $100.00 (1%)", cents rounded like
  the emails), counted by the backend; the Claude Console's Billing page has the official balance. On both tabs
  (Businesses opens on Kirana), when the checks stop, a red line says why (credit, the key, the model's name, or no
  key at all), since when, what to do, with a link to the Console page that fixes it; and when no super admin has a
  verified email, that nobody gets the alert emails. Super admins also get an email at 80% and 100% of the credit,
  and when the checks stop and start again.
- Tests: the fake backend answers `GET /admin/shops/licence-ai-usage` (`api.licenceAi`); unit tests for the texts.

### 0.16.0 — 2026-11-14

Needs the backend with V55–V58 (the trade licence checked automatically). Deploy the backend first.

- **A salon's trade licence is checked automatically now**, not by the field team: its section ("Trade licence")
  says whether it passed (number, valid until; customers see "Licensed"), wasn't accepted (why, in words), expired, or
  is being checked; "What the check read from it" shows the number, business, holder, address, trade, issuer and any
  flags. "Mark as checked" and "Registration documents to check" on the dashboard are gone. A wrong or someone else's
  licence can still be removed with a reason the owner is told.
- **Check again** on a salon's trade licence that didn't pass sends it for checking once more (the section then says
  since when it is being checked), and super admins see **"Trade licences to follow up"** on the dashboard: licences
  waiting or not accepted for over 30 minutes.
- **A salon has no GSTIN or Udyam number now**: the rows are gone from a salon's page and "GSTIN / Udyam doesn't
  match" from a salon's visit checklist (a kirana keeps both).

### 0.15.0 — 2026-11-13

- **Any kind of file on tickets** (needs the backend's round-5 helpdesk, V54): Word, Excel, zip, iPhone HEIC photos and
  other files from the apps or emails show as downloads; a PDF has a "Download" link too; support can attach any file
  to a reply ("📎 Add photo, video or file").
- A resolved ticket open on the screen is no longer re-read every 30 seconds; a playing video keeps its place when its
  link is renewed.
- A downloaded file's row names its kind ("DOCX file", "iPhone photo (HEIC)"); a program or script someone emailed is
  saved as "name.exe.download", so it never runs by a double click.

### 0.14.0 — 2026-11-13

- **Files that come by email show on the ticket** (needs the backend's round-4b helpdesk, V52–V53): the photos, PDFs
  and videos in an email to support@clozest.in show on its message; the rest are counted, to open in the support
  Gmail ("📎 1 more file only in the email…"; the email's text names them).

### 0.13.0 — 2026-11-13

- **Photos, videos and PDFs on tickets** (needs the backend's round-4a helpdesk, V49–V51): what the person sent shows on
  their message (photos, a video player, PDF links), and support can attach up to 5 files to a reply ("📎 Add photo,
  video or PDF"; the reply email says the files are in their app; not offered to someone who only wrote by email,
  who has no app). A reply of files alone still waits for a new message of theirs to be read. Files are deleted 6
  months after a ticket is resolved ("removed" shows in their place). An email from an address they gave up shows as
  "Someone else".
- **"Close without reply" checks nothing changed meanwhile**: a ticket opened again or given to someone else asks to
  look again first (the sheet closes, so what changed is in view).
- The Content-Security-Policy allows the R2 address for a video's upload (`connect-src`) and the preview (`media-src
  blob:`).

### 0.12.0 — 2026-11-13

- **Away** (needs the backend's round-3 helpdesk, V48): on the Team page a super admin marks a support person away
  for leave or a sick day ("Mark away", then confirm): their open tickets go to the other support people, no new
  tickets go to them, and a reply to one of their old tickets goes to someone here. Their card says "Away since …";
  "Back from away" ends it. A support person can do the same for themselves on their tickets page ("Going on
  leave? Mark yourself away" / "I'm back"). "Move open tickets" and "Give to someone else" never offer someone away.

### 0.11.0 — 2026-11-12

- **Find a ticket** (needs the backend's round-2 helpdesk, V47): the Tickets tab has a search box for a ticket number
  (CLZ-1042, or just 1042), a mobile number or an email. A support person finds only their own tickets.
- **"N other tickets from them"** on a ticket's page lists every ticket that person has sent.
- **Open again (no email)** on a resolved ticket, for when they come back by phone: it opens again and nobody is emailed.
- **Move open tickets** (Team, super admins): when a support person is away, move all their open tickets to one other
  support person, or share them among the others; a second tap confirms. Tickets are never given to the person who
  asked; the notice says how many stayed and why.
- **Test mode is under More**: a super admin now has five tabs, so the labels fit on small phones. The red test-mode
  line has "Turn it off", and Test mode has a back arrow.
- The search is kept in the address, so ← from a ticket comes back to the same results; a name or half-typed number
  says what can be searched instead of an error; a pasted email subject ("Re: [CLZ-1042] …") finds the ticket.

### 0.10.0 — 2026-11-12

- **Support tickets** (needs backend V46). Questions sent to support@clozest.in or from "Need help" in the customer and
  partner apps become tickets (CLZ-1001…). A new **Tickets** tab: a support person sees only the tickets given to
  them; a super admin sees everyone's, **Unassigned** (no support person yet), one person's (tap their name), and a
  "By person" table (waiting on us, waiting on them, resolved). The tab shows how many wait on you.
- **A ticket's page** (`src/features/tickets/TicketDetail.tsx`): who asked (the account, their business and latest
  bookings; an unknown email address says so), the conversation (their attachments stay in the support Gmail), the
  history, and a reply box: **Send reply** emails them and waits on them, **Send & resolve** also resolves it.
  What you type is kept in this browser until it is sent (leaving, a reload or a refusal never loses it). If they
  wrote again meanwhile the reply is refused, their new message shows and your reply stays. **Close without reply**
  (spam, a mistake) emails nobody; a super admin can **Give to someone else** (or Unassigned, or themselves).
  Banners say when an email is on its way, when one couldn't be sent, and when they deleted their account.
- **Support people on the Team page**: the designation **Support** (no pincodes: "Answers only the support tickets
  given to them"); their card shows open tickets; removing them or changing their designation says their open
  tickets go to the others. A support person sees only Tickets and More; business addresses take them to their
  tickets. Field agents keep keying on the FIELD_AGENT designation (assign lists, pincodes, Move waiting visits).
- The super admins' old **Support** tab (a customer's strikes) is now **Strikes** ("Customer strikes"), so it isn't
  confused with Tickets.
- After review: an email whose sender couldn't be proven says so ("confirm who it is"); a message that arrives
  while you type must be read before Send ("I've read it"); Close without reply sends what you've seen (refused if
  they wrote since); a ticket moved away while open says "This ticket isn't yours"; refusals and "Sent" show right
  above the buttons; unsent replies are kept per person and forgotten on sign-out; phones are tap-to-call; switching
  a field agent to Support warns their pincodes go; "Give to" shows how many each has not resolved.
- Scenarios 221–266 added in `docs/scenarios.md`.

### 0.9.0 — 2026-11-12

- **A live business's re-check while it stays live** (needs backend V41). A business whose owner changed a photo, the
  video, or a kirana's GSTIN or Udyam number now stays live and waits in "Re-check after edit". The decisions, Assign and
  "Unassigned" follow `waitingForVisit` (`src/lib/rules.ts`: `waitingForVisit`, `liveRecheck`) instead of the status
  alone. For a live re-check the choices are **Approve** ("Checked. The business stays live…") and **Ask the owner to
  fix** (`POST …/ask-to-fix`: it stays live and waits, the owner sees your reason; timeline "Asked the owner to fix");
  Send back is only for a first visit (it would take a working salon off the app). A lost answer counts as done only
  when the re-read shows it. With an older backend (no `waitingForVisit`) only PENDING_VISIT waits, as before.
- The Live list says "Last checked … ago" (its time is the last approval, also a re-check's).
- **The owner's address change request** (needs backend V44; `AddressSection.tsx`): an "Address change" badge on the
  list's card, and on the business page "The owner asks for a new address": the address now and the one asked for,
  each with its pin on Google Maps (and Navigate there), and how far the pin moves. **Approve** applies it (the sheet
  says so); **Decline the new address** asks for the reason the owner is told. A request changed or taken back
  meanwhile answers "This business changed…" and reloads.
- **Change address** on the business page (`PATCH /admin/shops/{id}/address`): the field team sets the address and
  pin themselves (typed, from this phone's location at the door, or starting from the owner's request, with "Check
  the pin on Google Maps"); the backend's limits are checked before sending, an unchanged address isn't sent, and the
  version from when the form was opened is sent, so a change made meanwhile is refused instead of overwritten (the
  form keeps what was typed). The owner is told.
- Scenarios 119, 156 and 206 updated; 201–205 and 207–220 added in `docs/scenarios.md`.

### 0.8.0 — 2026-11-11

- **New look from the Clozest logo.** The theme's colours (`src/index.css`) now come from the dark logo: background
  `#0b0f26`, surfaces `#121736`/`#1a2048`, the logo's blue `#3d5bff` on buttons, borders and focus rings (the main
  button fades into the pin's violet `#5b21e6`, with a soft blue glow), links `#8c9cff`, and `#ff8a1f`, a lighter cut
  of the logo's orange `#ff7a00`, as the highlight colour (it was sky blue). `src/theme.test.ts` checks the theme's
  text and button pairs are WCAG AA, now including white on the violet end of the button, and that brand blue is
  never used as text (it is under 4.5:1 on the navy; text in the brand's colour uses link).
- **The logo** (`src/components/Logo.tsx`) is drawn in code on the sign-in screens: the location pin is the "C", then
  "LOZEST" and the orange sparkle. Screen readers hear "Clozest Admin".
- **Poppins** (600, 700) for the logo and screen titles, bundled with the app (`@fontsource/poppins`), so the security
  headers' `font-src 'self'` still holds. Body text keeps the phone's own font.
- **Icons:** `public/icon.svg` is the new dark app icon; the PNGs, the manifest's colours, `theme-color` and the
  offline page follow. The service worker's offline store is `offline-v2`, so installed apps store the new offline page.
- Scenarios 5, 87 and 107 now say Clozest and point to the install and offline rows.
- Scenarios 195–200 in `docs/scenarios.md`.

### 0.7.0 — 2026-11-10

Needs the backend with V34–V36.

- **A salon's page** shows its registration document (which one, and Open), its opening hours (closed days named),
  its services with times and prices, and its rating so far. A new document after approval shows in What changed
  ("The owner sent a new Trade licence", or the kind it was and is now). The document is optional for salons: "None
  added" when there is none (customers see "Unregistered" on its card).
- **Registration documents.** The document section says whether it was checked (customers see "Registered" only
  then). **Mark as checked**, or **Remove** a wrong or expired one with the reason the owner is told. Approving a salon
  after its visit checks the document there, so **remove a wrong document before approving** (the salon itself can
  still be approved: the document is optional). A live salon that adds or changes one stays live; super admins see
  "Registration documents to check" under the Salon tab of Businesses.
- **Lists refresh themselves.** The dashboard counts, "Registration documents to check" and an open shop list are
  read again every 30 seconds while the tab is in front (and at once when it comes back), so a business registered or
  a document uploaded meanwhile shows up without a reload. A shop list refreshes on the timer while one or two pages
  are loaded; after a long "Show more" scroll it refreshes when the tab comes back. A shop's page stays at every 4
  minutes: each read signs new photo links, so a faster one would reload the photos and restart a playing video.

### 0.6.0 — 2026-11-09

- **Field agents and assignment.** Role (Admin or Super admin) and, for an admin, a designation: Field agent, the
  only one so far. Every field agent covers one or more pincodes. Existing admins become field agents with no
  pincodes (they see nothing until a super admin adds some). Several super admins are allowed.
- **Team page.** A super admin adds a member with phone, email, name, role and, for a field agent, pincodes. There
  is no code at adding: they confirm their phone and email at their next sign-in. Pincodes are typed one at a time
  (Add or Enter) and become chips with ×; a pasted list adds them all, says which were already there or not valid,
  and keeps at most 300. A super admin edits everything about any member, any time (a phone or email change signs
  them out; editing your own signs you out here), removes anyone but themselves, and moves all of an agent's
  waiting visits to another agent. A Coverage tab lists each pincode with its agents.
- **Who visits each business.** A business that starts waiting for a visit goes to the field agent covering its
  pincode with the fewest waiting visits (the longest on the team on a tie), never to someone who works in it;
  otherwise it is Unassigned. Shop lists show "Visit by"; an All / Unassigned choice on waiting groups; the shop
  page has Assign / Reassign for a super admin. Removing a pincode from an agent hands its waiting businesses on by
  the same rule.
- **A field agent** sees and decides only the businesses assigned to them (anything else is "not found"); their
  tabs are Businesses and More. **Support** is now for super admins only.
- Stale edits are refused ("Someone changed this member…" with Load the latest); a member removed meanwhile keeps
  the form and says nothing was saved. Needs the backend's field-agents version (V30–V32).

### 0.5.2 — 2026-11-08

- **Test emails** on the Test mode page, like the test numbers: add an email with whose it is, see whether it is
  in use, remove it. While test mode is on, a test account verifies a listed email with any 6-digit code (no email
  is sent). The example.com rule is gone, and the help text says simply that test numbers and test emails take any
  code. Needs the backend's "test emails" version; with an older backend the list stays empty.

### 0.5.1 — 2026-11-08

- The Test mode page now says test numbers can also use **any 6-digit email code** for an email like
  `name@example.com` (no email is sent); a real email address still needs the real code; it only works for accounts made in
  test mode, and recovery and deleting an account always need the real codes. Needs the backend's
  "email step in OTP test mode"; with an older backend the email code stays real.

### 0.5.0 — 2026-11-08

- The business page of a salon has a **Salon video** section: a player (`controls`, `playsinline`, metadata only until
  played) for the short video the owner recorded at registration, so the field team can watch the salon before the
  visit; "No video yet" when there is none. From the backend's `videoUrl` on `GET /admin/shops/{id}` (only there,
  never in lists; customers never see it). A new video on a live salon is listed in "What changed" ("The owner sent
  a new video. Watch it below."). Security headers: a new `media-src` allows playing it from `PHOTO_ORIGIN` (R2).
  Needs the backend's salon video; with an older backend the section shows "No video yet".
- The page reads a fresh link every 4 minutes, but the player keeps the address it loaded (a video being watched
  isn't stopped); it takes the newest only before it loaded or after it failed. A video the browser can't play (a
  phone's codec) shows "This video can't play here." with **Open video** (the same signed link, a new tab).
- **In production set `PHOTO_ORIGIN` to the account's exact `https://<account>.r2.cloudflarestorage.com`**: it then
  replaces the wildcard `https://*.r2.cloudflarestorage.com` in `img-src` and `media-src` (a unit test checks it).

### 0.4.1 — 2026-11-07

- Wording: the field-team app says "business" instead of "shop" on every screen (bottom bar "Businesses", page
  titles, search hint, empty states, "Show more businesses", decision texts, the "Business was shut" checklist item,
  error messages, the offline page), and "Front photo" for the shop photo. No behaviour change: routes (`/shops…`),
  API paths, fields and error codes stay as they are. Messages the backend writes itself are unchanged here.

### 0.4.0 — 2026-11-07

- Security headers as real response headers on Railway: a `Caddyfile` (Railpack serves the build with Caddy) with
  CSP, HSTS, Referrer-Policy, nosniff and Permissions-Policy, worked out from the build's variables
  (`security-headers.ts`); the CSP `<meta>` and the dev-server plugin that removed it are gone. The CSP is stricter:
  API calls only to `VITE_API_URL`, images only from `PHOTO_ORIGIN` (R2), Turnstile only when its key is set, and
  `frame-ancestors 'none'` (a `<meta>` CSP can't do that). CI starts Caddy and checks the headers. `railway.json`
  picks Railpack.
- Installable: a manifest, PNG icons (192, 512, maskable) and the iPhone icon from `icon.svg` (`npm run icons`); a
  service worker with only an offline page (nothing else cached) and "New version available — Reload".
- A refresh answered 409 `TRY_AGAIN` (another tab or request swapped the same token first) uses the newer token that
  was saved and retries the call once; never a loop.
- Dependabot (npm and GitHub Actions, weekly) and `npm audit --audit-level=high` in CI.
- CI: the build job's checkout keeps no token (`persist-credentials: false`), like the other jobs.
- Sign-in codes: 429 `TRY_LATER` (a network that must wait, backend #34's OTP back-off) shows "Too many tries from
  this network. Try again in N minutes." from `Retry-After`; `LOCKED_FOR_TODAY` (now only the guessing network) keeps
  the backend's words.
- Closed shops (backend apni-dukan-backend#34): a sixth group `CLOSED`, "Closed by the owner", on the dashboard and as
  a list ("Closed 3 days ago"); the status `CLOSED` with its label and a grey pill wherever a status shows (the shop
  page, "it is now …" after a `WRONG_STATUS`); no decision buttons for it. Timeline entries `CLOSED` ("Closed by Ravi
  (the owner)", with "Owner's reason:") and `HANDED_OVER` ("Handed over to …").
- 403 `OWN_SHOP` (an admin who works in that shop) on a decision or a note: "You work in this shop (as its owner, a
  helper or a barber), so you can't decide on it or write notes about it. Ask another admin." in the form; it doesn't
  re-read `/admin/me` (it isn't about this person's role).
- Tests: the fake backend has the `CLOSED` group and status, `closeShop`, and answers `OWN_SHOP` first for shops the
  admin works in; end-to-end the closed group and shop page, `OWN_SHOP` on a decision and a note, a hand-over entry.
- Tests: end-to-end headers, install icons and offline page; unit tests of the service worker, the update offer and
  the 409 refresh.

### 0.3.0 — 2026-11-06

Uses the backend's scale PR (apni-dukan-backend#33, "Pages (the exact contract)"; merge that first):

- Shop page: the first 50 timeline entries, then "Show earlier entries" (50 at a time from `timelineNext` / `next`);
  a failed or offline tap keeps what is shown and says so; focus moves to the first new entry; `aria-busy`. A new
  entry meanwhile re-asks as many earlier pages as were loaded, keeping the old ones on screen until then.
- Search: 1 or 2 letters (not a shop number) aren't sent; the box says "Type at least 3 letters (or a shop number
  like #42)". A 400 `{q}` from the backend says the same instead of "Try again".
- A failed read is retried after the backend's `Retry-After` (503 SERVICE_BUSY: 5 s), not after 1 s.
- Tests: the fake backend pages the timeline (at, then seq, to the microsecond), refuses half or unreadable timeline
  cursors, requires `type` and `group` (unknown values 400 BAD_REQUEST) and refuses short searches like the real one;
  end-to-end journeys for a long timeline with ties, exactly 50 and 51, a failed and an offline tap, a note while
  earlier entries are shown, the search hint and a refused search; unit tests of the search rule and the retry delay.

### 0.2.0 — 2026-11-06

Needs the backend's scale PR (apni-dukan-backend #31: list pages with `afterSince` and `afterId`, ETags):

- Shop lists come 50 at a time, longest waiting first, with "Show more shops" (was: at most 100, then "search to
  find a shop further down"). The next page asks after the last shop's `statusSince` (exactly as received) and id,
  until a page is shorter than 50. A new search, group or type starts again from the first page.
- "First 50 shops" / "N shops, longest waiting first"; the count is announced and focus moves to the first new shop.
  A failed "Show more shops" keeps the shops already shown and says so (offline too); the button stays focusable
  while it loads (aria-busy, "Loading more shops…").
- ETags: the API client keeps the last answer to each read in memory only (per person, at most 200 addresses), sends
  its ETag as `If-None-Match` and shows the kept data on a 304, so a screen re-read with nothing changed downloads
  nothing. Answers stay `no-store`; the memory is forgotten on sign-out, when the session ends and when another
  person signs in. A 304 is never an error and never retried.
- A 304 for which nothing is kept (a cache or proxy on the way, or the person signed out or changed while the
  read was on its way) is asked once more without `If-None-Match` and past any cache, instead of becoming an error.
- After an empty last page focus moves to the count (the button is gone); after a failed page it stays on the
  button. "You're offline" from a tap goes with a new search, group or type, or once a page loads.
- Tests: the fake backend pages like the real one (keyset, ties by id, 400 for half or unreadable cursors) and
  answers ETags and 304s the same way; end-to-end journeys for 120 shops over 3 pages, a failed page, exactly 50, a
  search starting over and a 304 refresh; unit tests of the ETag memory.

### 0.1.0 — 2026-11-05 (first version)

First version, against the admin API contract (merge the backend PR "Admin roles, OTP test mode, field-visit
pages" first):

- Sign-in, recovery, email and name steps and the session, copied from the partner app (own storage keys `ada.*`).
  Only `adminRole` ADMIN or SUPER_ADMIN gets in; anyone else sees "This is for the Clozest team" and Sign out.
- A red banner on every screen while OTP test mode is on ("OTP test mode is on until 6:30 PM").
- Dashboard with Kirana / Salon tabs and six counts; shop lists with search and loading, empty, error and offline
  states.
- Shop page: what changed since the last approval, photos, details, Navigate, Call owner, timeline with admin-only
  notes; Approve, Send back, Suspend, Reinstate and Add note, with the checklist, reason and note checks, both 409s
  handled and double taps sending once.
- Support: a customer's strikes by phone, remove one with a reason.
- Super admin: Team (add, remove, refusals in words) and Test mode (test numbers, on for 1–8 hours, off).
- Unit and end-to-end tests in CI, and the scenario list in `docs/scenarios.md`.
- After the independent reviews (contract update):
  - Two admins at once: 409 `WRONG_STATUS` re-reads the shop and says "Someone else decided meanwhile: it is now
    …"; 409 `SHOP_CHANGED` says the shop changed since it was opened (the owner or another admin). Both refresh the
    dashboard, lists and shop, and keep the decision buttons off until a reload works.
  - Weak network: a decision whose answer is lost re-reads the shop and shows success if it went through, otherwise
    keeps the form with the offline message.
  - Text rule for reasons, notes, test-number labels and strike reasons: at least 2 letters or digits after
    trimming (reason 2–200, note 2–500 when given, label 2–60, strike reason 2–200), sent cleaned.
  - New refusals in words: `INVALID_PHONE` (on the phone field), `STRIKE_NOT_FOUND`, `REAL_ACCOUNT`; new
    `TEST_PHONE` wording; a refresh refused with `TEST_MODE_OFF` signs out.
  - Waiting time from `statusSince`; Team shows when each person became an admin.
  - Test mode page states the rules: only numbers nobody has signed in with, any code only while on, email codes
    always real, test accounts signed out when it ends or the number is removed.
  - Writes refused with 403 or 404 re-read `/admin/me` at once.
  - No sideways scroll at 360 px with long names, notes and URLs; the photo dialog traps focus and returns it.
  - Sign-out clears the session and cache first and tells the backend in the background.
  - Support sends one lookup on a double submit.
  - Content-Security-Policy meta tag.
  - Tests rewritten so each proves its scenario row (clock-driven banner and `/admin/me`, cache cleared after
    sign-out, no-reload navigation), and new rows for weak networks, search by "#1042" and "+91", long names,
    shops with no photos, India time, `REAL_ACCOUNT`, test accounts signed out, removal mid-decision and the
    100-row cap.

After Nikhil's review (backend `dd14c882`): a salon's page and its cards load no photo before a tap ("Show this salon's photos",
or one at a time), and wait again after a lock; a covered picture goes back under its cover when closed or when the page goes
out of sight; ticket pictures open inside the page, never in a tab of their own; internal notes' pictures are covered; the
salon video waits for a tap while photos are covered. The link from a ticket to a salon is made only from `requesterShop`,
and the number can't be taken off from a helper's or a staff member's ticket.

After Nikhil's last check: the salon video asks for nothing until Play is tapped, also with nothing reported
(`preload="none"`; from the tap on it keeps its link), and a salon's cards page offers "Show this salon's photos" once.

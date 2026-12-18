# GoFlyTexas Development Guidelines

## Project Purpose
Aviation school website focused on discovery flights and pilot training in Texas.

## Core Features
1. Hero section with clear call-to-action
2. Discovery flight information
3. Aircraft showcase gallery
4. Contact form with validation
5. Mobile-first responsive design

## Design Requirements
- Clean, professional aviation theme
- Sky blue (#0EA5E9) and white color scheme
- High-quality aircraft images
- Fast loading (Core Web Vitals optimized)
- Accessible (WCAG 2.1 AA compliant)

## SEO Priorities
- Primary keyword: "discovery flight Dallas"
- Secondary: "flight school Texas", "learn to fly Dallas"
- Local business schema markup required
- Fast page load speed (<3 seconds)
- Mobile-optimized (60%+ traffic is mobile)

## Technical Stack
- Next.js 14 with App Router
- TypeScript for type safety
- Tailwind CSS for styling
- React Hook Form for forms
- Vercel for hosting
- Sharp for image optimization

## Development Rules
1. Use semantic HTML for better SEO
2. Implement proper heading hierarchy (h1 → h2 → h3)
3. All images must have descriptive alt text
4. Components should be reusable and testable
5. Mobile-first approach (design for mobile, enhance for desktop)
6. Use Next.js Image component for all images
7. Implement proper meta tags on every page

## File Structure
```
app/
├── page.tsx                 # Homepage
├── discovery-flight/        # Discovery flight details
├── aircraft/               # Aircraft showcase
├── contact/                # Contact page
└── layout.tsx              # Root layout with SEO defaults

components/
├── Hero.tsx                # Hero section
├── AircraftCard.tsx        # Individual aircraft display
├── AircraftGrid.tsx        # Aircraft gallery
├── ContactForm.tsx         # Contact form with validation
├── Navigation.tsx          # Main navigation
└── Footer.tsx              # Footer with contact info

lib/
├── schema.ts               # SEO schema markup
└── constants.ts            # Site-wide constants
```

## Performance Targets
- Lighthouse Score: >90 on all metrics
- First Contentful Paint: <1.5s
- Time to Interactive: <3s
- Cumulative Layout Shift: <0.1

## Content Guidelines
- Professional but approachable tone
- Focus on safety and expertise
- Highlight instructor experience
- Clear pricing information
- Strong calls-to-action

## Future Enhancements
- Online booking system
- Student portal
- Weather integration
- Blog for SEO content
- Google Reviews integration
## Recent changes

### 2026-09-05 — SEO, images, and lead-endpoint hardening (portfolio audit C1/C2/H1/H3/H4/H7)

- **Canonicals**: the root layout no longer sets one canonical for the whole site
  (it made Google treat every page as the homepage). `metadataBase` + a per-page
  `alternates.canonical` on every public route; client-component routes
  (`aircraft`, `our-team`, `flight-training`, `contact`, `login`) carry their
  metadata in a `layout.tsx` because a `'use client'` page cannot export it.
  `login`, `admin`, `ack`, `unsubscribe` are `noindex`.
- **Images**: `sharp` is a dependency so `/_next/image` actually optimizes;
  the 18 photos over ~1 MB in `public/` were downscaled in place to ≤2000 px
  (52 MB → 7 MB, same file names, so localStorage image-slot assignments still
  resolve). `ImageCarousel` uses `next/image`. The hero video renders only on
  ≥768 px screens without reduced-motion; phones get the optimized poster.
- **Leads endpoint**: per-IP window (5 / 10 min, `LEADS_RATE_LIMIT`,
  `LEADS_RATE_WINDOW_MS`), a `website` honeypot field on the contact form,
  and a 24-hour dedupe by email (`findRecentLeadByEmail`) so a double submit
  doesn't email Jim twice.
- **Unsubscribe**: GET shows a confirm button, a server action does the
  unsubscribe (mail scanners were unsubscribing leads by prefetching the
  link). `POST /api/unsubscribe?token=` is the RFC 8058 one-click target and
  lead-facing emails carry `List-Unsubscribe` headers.
- **Headers**: HSTS, nosniff, SAMEORIGIN, referrer policy, permissions policy
  from `next.config.mjs`. CI (`.github/workflows/ci.yml`) runs lint,
  typecheck and tests on push/PR.
- Still manual: request indexing of `/discovery-flight` in Search Console (the
  API cannot), the click-to-call conversion action in Google Ads (a write),
  and the Drizzle journal regeneration for migrations 0004–0007.

## Leads: subscription and archive are not statuses (2026-09-24)

Jim (GFT Hub, 9/24): archive contacts once settled; delete the fake leads the AI call bot
made in testing; a name search on the landing page; subscribed/unsubscribed as its own column
("if you select contacted you can no longer tell if they are subscribed").

- `leads.status` is the pipeline only: `new | contacted | converted`. The enum still defines
  `unsubscribed` (Postgres cannot drop a value) but nothing writes it; migration 0008 moved
  those rows back to `contacted` (first_contacted_at set) or `new`. Subscription is the
  `unsubscribed` boolean — `unsubscribeLead` / `setSubscription` touch only that.
- `leads.archived_at` = settled. `listLeads` defaults to `view: 'active'` (archived hidden),
  `?view=archived` shows them; counts and the response stats exclude archived; the drip and
  the call-dedupe skip archived. Archiving never changes subscription.
- `?q=` searches name / email / phone (ilike) from the dashboard box and the leads page;
  `lib/leadFilters.ts` owns the query-string contract (old `?status=unsubscribed` links map to
  `?subscribed=no`).
- `deleteLeadAction` needs the confirm checkbox; notes cascade, calls keep their row with
  `lead_id` nulled.
- Migration `drizzle/0008_archive_and_subscription.sql` is hand-applied like 0006/0007
  (`railway run -s Postgres -e production -- psql "$DATABASE_PUBLIC_URL" -f …`), idempotent.

## On call and Media (2026-11-21)

Jim (11/20): "an on call per day calendar or a batting list" for the phone, and "a repository
for media content… users drop their content in a general media tab".

### On call (`/admin/on-call`)

- `phone_staff` (name + cell), `on_call_rota` (weekday 0 = Sunday → position 1, 2) and
  `on_call_overrides` (one date with its own order). A date with an override uses only the
  override; every other day follows the usual week. Rules are pure in `lib/voice/onCall.ts`
  (`orderFor`, `ringPlan`), storage in `lib/onCallStore.ts`. The day is the Central day
  (`VOICE_TZ`), never the UTC date.
- **It changes nothing while `VOICE_ROUTING_MODE=ai_only`** (the live setting): the page says
  so. In `humans_first`, in business hours, a day WITH people is rung one after another
  (`sequenceDialTwiml`, `VOICE_SEQUENCE_RING_TIMEOUT`, default 15 s each, two people at most),
  then the AI. A day with nobody scheduled keeps the old behaviour: `VOICE_RING_TARGETS` all
  ring together, and with none of those the AI answers.
- The order is chosen once, when the call comes in, and stored on `calls.ring_plan`; the
  dial-result and gather routes read it from the row (`step` in the query), so a schedule edit
  or midnight in the middle of a call cannot ring or name the wrong person.
- Anyone signed in changes the schedule; only an admin adds, switches off or removes a phone
  (whose cell a business call rings). The break-glass key is read-only here. A number that is
  one of our own lines (`reservedNumbers`) is refused, or it would loop.
- The ordered ring has unit tests only. It has never taken a live call: the `humans_first`
  test calls (Stage B) were parked on 8/29 and are still owed before the mode is switched.

### Media (`/admin/media`)

- Files live in the Railway storage bucket `media` (S3 API, private, region `iad`); the table
  `media_items` is the index. The browser sends each file straight to the bucket with a signed
  link (`/admin/media/sign` → PUT → `/admin/media/items`), so a phone video never passes through
  this server. Viewing goes through `/admin/media/file/<id>`, which redirects to a one-hour
  signed link (`?thumb=1`, `?download=1`).
- Variables on the web service: `MEDIA_BUCKET`, `MEDIA_ENDPOINT`, `MEDIA_REGION` (`auto`),
  `MEDIA_ACCESS_KEY_ID`, `MEDIA_SECRET_ACCESS_KEY` (the bucket's own credentials; a copy for
  scripts sits in `~/.config/goflytexas/media.env`, mode 600). Without them the page says
  storage is not set up and takes no uploads.
- The bucket needs CORS for the site's origin or the browser PUT is refused before it starts:
  `npx tsx scripts/media-bucket-cors.ts https://www.goflytexas.com https://goflytexas-production.up.railway.app`
  (every address the site answers on; with only www, uploads from the railway.app address read
  "not added, the connection dropped", Jim 11/23; re-run if an address changes).
- A signed upload link signs the content type (`signableHeaders`); by default only the host is
  signed and the link takes anything. The size cannot be signed, so `/admin/media/items` reads
  the size back from the bucket and removes a file over the limit. It accepts a storage key only
  in the shape the sign route issues for that item (`isKeyFor`).
- Thumbnails are made in the browser (a 640 px JPEG; a frame for a video) and stored beside the
  file as `<id>.thumb.jpg`. A HEIC picked on a desktop gets no thumbnail and shows its file name.
- **"Ready to post" is a plain tick anyone signed in sets (Jim 12/1, undoing the 11/29 sign-off:
  "any media placed in here is for use in social media so I would like to remove this").** No
  consent tick, no admin sign-off, no "Waiting for sign-off" list. The mark lives in the columns
  the sign-off used (`cleared_to_post`, `cleared_at`, `cleared_by_name`), so what was signed off
  reads as ready; `post_requested_*` is no longer written. Rules: `readyMarks`, `readyFromForm`,
  `readyWords` in `lib/media/rules.ts`. Anything that drafts posts still reads only rows with it
  on. **The uploader lists each picked file as its own line** with its own "Who or what is in
  this one?" and its own "Ready to post" tick, and sends nothing until "Add N files to the
  library" is pressed (Jim: both "per line if multiple items are added at one time"). What Jim
  meant by a "made ready" tick was read as this one; he was not asked first.
- Development: `MEDIA_LOCAL_DIR` stands in for the bucket through `/admin/media/local`, only
  when `NODE_ENV` is not production.
- Migrations `drizzle/0009_on_call.sql` and `drizzle/0010_media_library.sql` are hand-applied
  like 0006-0008 and must land before the deploy that reads the new tables.

## Jim's 11/22 call (requirements: `docs/meetings/requirements/call-jim_2026-11-22.md`)

- **The phone assistant never asks for or agrees to a callback time (GFT-1122-10).** Jim: a set
  time is a window the team will miss. `VOICE_PERSONA` says so in its own paragraph and the
  wrap-up turn confirms only the number (`lib/__tests__/voicePersona.test.ts`). A time the caller
  offers on their own is still kept: `preferredTime` in the extraction, printed on the lead as
  "Caller mentioned: …" (it used to read "Best time: …", which looked like an appointment).
- **`LEAD_NOTIFY_EMAILS` is unset on production since 11/23 (GFT-1122-11):** lead emails go to
  `ADMIN_EMAIL` (`info@goflytexas.com`) only. `railway variable delete` did not restart the
  service; a `railway redeploy --service goflytexas` was needed for the change to take effect.

- **A phone lead's email carries the whole conversation under the summary (Jim 12/1: "having it in
  the email is more likely to be used" than a link).** `transcriptHtml` in `lib/email.ts`: every
  line that was said, "Caller:" and "Assistant:" (or the name of the person who answered), after
  the buttons so they stay near the top. Past `EMAIL_TRANSCRIPT_MAX_CHARS` (30,000) it stops and
  links to the call page, because Gmail clips a message near 100 KB. A website lead has no
  conversation and gets nothing; a website chat is not attached to a lead today.
  `lib/__tests__/leadEmailTranscript.test.ts`.

## The lead rotation (2026-11-23, GFT-1122-01/02/03/08)

Jim (11/22): "a batter's list… whoever we select is in that group. And if we want to take them
out for particular days… we can. It doesn't reset each day. It just goes down the list in order
and then goes back to the top", and on the leads list "who that lead went to and then what they
did with it".

- **On call (`/admin/on-call`) is the rotation.** The people come from Users (`users.in_rotation`,
  `users.rotation_order`); an admin adds, takes out and reorders, anyone signed in sets days off
  (`rotation_days_off`, inclusive Central days; one day = the same day twice). The break-glass key
  is read-only. The weekday phone schedule moved, unchanged, to `/admin/on-call/ring-order`
  (linked at the foot of the page); it still only matters in `humans_first`.
- **Rules are pure in `lib/rotation.ts`, storage in `lib/rotationStore.ts`.** `rotation_state`
  (one row) holds who got the last lead and the order number they held. `nextUp` walks on from
  that person; if they have left the rotation it carries on from their number. **Order numbers
  are swapped, never renumbered**, so a person who is taken out leaves a gap the list resumes
  from; a newcomer gets the highest number plus one.
- **`handOutLead` gives a lead to the next person and moves the list on, inside one transaction
  that locks the state row**, so leads arriving together go to different people. Call sites use
  `handOutLeadSafely`: a failed hand-out is logged and the lead email goes to the shared inbox as
  before. Nobody in the rotation, or everyone off today, also leaves the lead with the shared inbox.
- **What is handed out:** a website lead (`/api/leads`) and a call nobody answered (AI answered,
  missed, voicemail; `lib/voice/pipeline.ts`). A repeat caller inside a day stays with whoever
  holds the lead. A call a person answered is not handed out. A lead typed in by hand belongs to
  whoever typed it, and a hand-over on the lead sheet ("Hand over") writes a note; neither moves
  the rotation.
- **The lead email goes to the person whose turn it is and to nobody else (Jim 11/26; until then
  the shared inbox was copied).** `ADMIN_EMAIL` is Mark's own login address, so a copy of another
  person's lead read to him as his to chase. `leadRecipients`: with an owner, `to` is the owner
  alone; with none (nobody in the rotation, everyone off, a failed hand-out) it is `ADMIN_EMAIL`
  plus `LEAD_NOTIFY_EMAILS`, so a lead is never left unannounced. The subject ends "· to Mark"
  and the body has a "Went to" row. The ack page fills "Your name" with that person. Same day
  Jim Malone left the rotation at his own ask (lead emails were reaching his EnviroServe
  address, his hub login): a person who should not get lead email is taken out of the rotation.
- **Leads list:** "Went to" (with a filter, `?owner=<user id>|none`) and "What they did"
  (`whatTheyDid`: the latest note a person wrote and who wrote it, else Converted / Marked
  contacted / Nothing yet; the phone assistant's own notes do not count). The CSV has "Went to".
- Migration `drizzle/0011_lead_rotation.sql` is hand-applied like 0006-0010 and must land before
  the deploy that reads the new columns. After it, the rotation is empty: every lead keeps going
  to the shared inbox until an admin adds people on the On call page.
- Not built: recording Call / Email / Text taps from the lead email (04), a time limit that hands
  an unanswered lead on, a phone on the user, by-name transfer (07), the bot reading Media (09).

## Jim's 11/25 notes (handwritten: AI ask for person, text vs email, suggestion tab, how it says the number)

- **Admin dates are Central (11/25, Jim: "date seem wrong").** The server's clock is UTC, so a
  date printed without a zone showed the next day for anything after 6 PM Central. Every date an
  admin page prints goes through `lib/centralTime.ts`; `lib/__tests__/centralTime.test.ts` fails
  on an admin page that formats a date without naming the zone.
- **The phone assistant says a number one digit at a time, once.** The persona used to give
  "nine forty, nine oh five, thirty ninety" as its example and the call note handed it "2 1 4",
  so it said "two fourteen, four twelve, nine zero forty" and repeated it at the goodbye.
  `formatSpoken` now returns words ("two one four, …"), the persona's example is digit by digit,
  and the closing and the wrap-up turn say not to repeat a number the caller confirmed. Checked
  by asking the voice model itself with the persona (six made-up calls: digit by digit in all,
  said once in five). It has not been heard on a real call.
- **Suggestions (`/admin/suggestions`).** Anyone signed in sends a suggestion or a bug with one
  optional picture and sees the list; an admin marks one done with a line on what was done; the
  break-glass key reads only. `suggestions` table (migration `0012`), rules in
  `lib/suggestions/rules.ts`, storage in `lib/suggestions/store.ts`. The picture goes to the media
  bucket under `suggestions/<yyyy>/<mm>/<id>.<ext>` from the server (`putStored`), through a
  route (`/admin/suggestions/submit`) and not a server action, which stops at 1 MB. A notice is
  mailed to `SUGGESTION_NOTIFY_EMAILS`; with that unset nothing is mailed and the page is the
  record.
- **A cell on each user (`users.phone`, migration `0013`).** An admin keeps it on the Users page
  (`checkCell`: ten-digit US number, never one of our own lines). Nothing reads it yet: it is
  there for lead texts and for ringing a person through.
- **A cell saves when its box is left, and the phone boxes write their own dashes (Jim 12/1: "The User
  phone numbers are not saving", and "format the phone number boxes").** Nothing was broken: the
  request log showed no Save cell press had ever reached the server (the four posts that evening were
  invites), and a save driven on the live page stored and cleared a number. Numbers had been typed and
  the small button never pressed. `app/admin/users/CellBox.tsx` saves on blur through `saveUserCell`
  (which answers with what was stored or why nothing was) and prints "Saved", "Removed" or "Not
  saved. …" beside the box; the button is still there. "Invite a user" takes an optional cell
  (`lib/userInvite.ts` `checkInvite`: a cell that cannot be stored refuses the invite before anyone
  is created or emailed, and a refused invite keeps what was typed). `components/PhoneInput.tsx` +
  `lib/phoneTyping.ts` format as `817-555-0142` while typing, on the invite form and on + Add lead;
  that box holds its own text, so a form `reset()` does not empty it: give it a new `key`. A box that
  needs a button press to keep what was typed must say so, or save by itself.
- **Texting is not built and cannot deliver yet.** The Twilio account holds an approved
  sole-proprietor brand whose only campaign FAILED (January 2026, on the 817 number); every text
  it has sent came back undelivered (30034 unregistered, 30032 toll-free not verified). Lead
  texts need a registration in GoFlyTexas's own name (business name, tax ID, address) first.
  The campaign's own rejection (30903): a business with a tax ID cannot use a sole-proprietor
  brand; file a Low-Volume Standard brand. That review also wants a privacy policy and terms
  page on the public site (neither exists) and a business email on a company domain.
- Migrations `drizzle/0012_suggestions.sql` and `drizzle/0013_user_phone.sql` are hand-applied
  like 0006-0011 and must land before the deploy that reads them.
- **"Send password reset" says what happened (Jim 11/25, picture of the Users page: "these dont
  seem to work").** It worked and showed nothing: he pressed it fifteen times in six minutes for
  one person and fifteen emails were delivered. The action now comes back to
  `/admin/users?reset=<id>&outcome=sent|wait|failed` and the row prints one line
  (`data-testid=reset-notice`, wording in `lib/passwordResetNotice.ts`); a second press for the
  same person inside `RESEND_WAIT_SECONDS` sends nothing and says so; the button reads "Sending…"
  while the email goes out. The link still lasts one hour (`PASSWORD_RESET_MINUTES`). A button
  that sends something must say it did. Checked locally by posting the form itself with a
  stand-in mail server (`RESEND_BASE_URL`), no browser: a local `next dev` plus a browser run has
  twice taken the VM's memory and killed the relay Chrome (11/25, 11/26).
- Not built: lead texts (blocked on the texting registration).

## Ringing a person through (Jim's 11/27 call, GFT-1127-01/02; requirements: `docs/meetings/requirements/call-jim_2026-11-27.md`)

Jim: the AI answers every call; when the caller asks for a person, ring "whoever's next" on the
rotation while the AI keeps talking; about 12 seconds each; "two's enough"; the person hears who
is calling and presses 1; "it skips them if they didn't answer the phone".

- **Off unless `VOICE_RING_THROUGH` is set** (`off` | `business_hours` | `always`; ring time
  `VOICE_RING_THROUGH_TIMEOUT`, default 12 s). With it off the assistant's request is built exactly
  as before and nobody's cell rings. It has unit tests, a real-Postgres run of its SQL and a
  model check; **it has never taken a live call.** Switch it on only for a test call with a real
  phone, and only after cells are saved on Users (nobody had one on 11/27) and a second person is
  in the rotation.
- **Nobody is rung between 9 PM and 7 AM Central, whatever the mode (Jim 12/1: "kill call transfers
  from AI between the hours of 9:00 PM and 7:00 AM").** `ringThroughQuiet` / `quietWindow`
  (`VOICE_RING_THROUGH_QUIET`, default `21:00-07:00`; `off` removes it; a value that is not a window
  keeps the default, so a typo cannot open the night). `ringThroughOpen` is false inside it, and the
  assistant's per-turn note (`kind: 'quiet'`) has it say no one is available to take a call at this
  hour and that a message is being sent to the team, then flag the callback as usual. The On call
  page prints the window. Like the rest of ring-through it has unit tests only.
- **How the call moves.** The caller's Twilio call is bridged to the assistant's number. On each
  turn the assistant's request (`/api/voice/llm/chat/completions`) carries the caller's number,
  which finds the live Twilio row (`liveAiCall`). The assistant is always given the `reach_team`
  tool while the feature is on (so the cached prompt prefix does not change turn to turn) and a
  per-turn note says whether it may use it (`ringThroughNote`). When it does, we place our own
  call from `VOICE_TWILIO_NUMBER` to the next person's cell (`twilioRest.createCall`); the
  assistant's call carries on meanwhile. The person hears `ringThroughWhisperLine` and presses 1
  (`/api/voice/twilio/ring-through/whisper` → `/accept`); the caller's call is then redirected by
  REST into a conference room named after it and the person's leg joins the same room. No 1 (no
  answer, busy, voicemail, hang-up) ends that leg and its status callback
  (`/ring-through/leg-status`) rings the second person, then stops.
- **State is `calls.ring_through` on the caller's Twilio row** (migration `0014`): `ringing`,
  `connected`, `missed`, `ended` (the caller left while it rang). Every change is a conditional
  update (`ringThroughStore.ts`), so a press and a time-out arriving together cannot both win.
  Rules and wording are pure in `lib/voice/ringThrough.ts`; the order of events is
  `lib/voice/ringThroughFlow.ts`, tested with stand-ins for the database and the phone network.
- **Who is rung:** the next two people coming up in the rotation who are working today and have a
  cell on their user (`ringCandidates` + `chooseRingPlan`). No cell = cannot be rung, and is not
  counted as having missed anything.
- **The lead (`processStoredCall`), by Jim's 12/1 text, which replaced the 11/27 rule.** Taken by
  the person whose turn it was: that was their turn and the list moves on. Taken by anyone else
  (the one who was up did not pick up): the list does not move, so that person is still next, and
  the one who took the call owes a turn and is passed over when the list reaches them
  (`afterTakenCall`, `nextUpOwing` in `lib/rotation.ts`; the debts are `rotation_state.owed_skips`,
  a user id once per turn owed; the On call page prints who is passed over). Nobody took it: the
  lead goes to the person whose turn it was, like any other lead. The caller left while it rang:
  handed out as usual. Migration `drizzle/0017_owed_turns.sql`.
- **Two emails when a person takes it:** first the assistant's part ("Call put through", to that
  person), then, when the recording is transcribed, the "Answered by" notes, which for a
  ring-through go to that person and not the shared inbox.
- **Telling the caller nobody picked up:** if the platform sent a control address
  (`call.monitor.controlUrl`, accepted only on `*.vapi.ai` over https) the assistant is made to
  say it at once (`sayOnCall`); otherwise the next turn's note has the assistant say it.
- **The persona's standing "no transfer" sentence now defers to the call details.** With the
  literal old sentence the model offered a callback even when it could ring (1 of 7 made-up
  calls). Check wording changes with
  `railway run -e production -s goflytexas -- npx tsx scripts/voice-ring-through-check.ts`
  (asks the voice model itself; nothing is rung).
- **Assumed from Twilio's behaviour, to be proven on the first test call:** redirecting the
  caller's call ends its leg to the assistant; the `<Dial record>` around a `<Conference>`
  produces the two-channel recording the existing recording route files.
- Open with Jim: business hours only or any hour (built as a setting, shipped off); whether the
  person should see the caller's number instead of ours.
- Migration `drizzle/0014_ring_through.sql` is hand-applied like 0006-0013 and must land before
  the deploy that reads the new column: every `select()` on `calls` names it.

## Calls from our own phones are tests (Jim's 11/27 call, GFT-1127-07)

Jim and Mark rang the line on 11/25 to try the assistant; the call became a lead for Jim Lewis,
used a turn in the rotation and started the reminders. Jim: "not telling me hey, this is fake."

- **Whose phones:** every cell saved on Users (people not disabled), everyone on the on-call list
  (`phone_staff`, active or not), and `VOICE_TEST_CALLERS` for a phone that is on neither
  (`"+18175551234:Chris,Ann:+18175555678"`). `teamPhones()` in `lib/voice/testCallerStore.ts`;
  the rules and the wording are pure in `lib/voice/testCallers.ts`.
- **What happens (`processStoredCall`):** the call is filed with status `test` and its summary, and
  nothing else: no lead, no note on an older lead with that number, no turn used (also when the
  caller asked for a person and somebody took it), no email. A second report of the same call does
  nothing. If the lookup fails the call is treated as a customer's: a real caller is never lost to
  this check.
- **Calls page:** a `test` badge and the line "Test call from <name>'s phone. No lead was made and
  nobody's turn was used." The row Twilio keeps for the same call carries a "<name>'s phone" chip.
- **The way back:** "File as a real call" on a test call re-runs it with the check stepped over
  (`reprocessCallAction` with `real=1`), so it becomes a lead and is handed out the usual way. Use
  it to show the lead half of a ring-through test, then delete that lead.
- No migration: `calls.status` is text.

## Calling a lead back through our line (Jim's 11/22 and 11/27 calls, GFT-1122-06 / GFT-1127-06)

Jim: "if they click the telephone number on the email, it's not going to have that transcript, is
it?… they're just going to see GoFly Texas was calling… and then it'll pull all the transcripts."

- **Off unless `VOICE_CALLBACK=on`.** With it off the lead email and the lead sheet are exactly
  what they were and nothing can be dialed. It has unit tests and a real-Postgres run of its SQL;
  **it has never placed a live call.** Switch it on only for a test with real phones, after cells
  are saved on Users.
- **How the call moves.** A press of "Call through the GoFlyTexas line" (lead email →
  `/call-back?token=<contact token>`, a page whose button does the POST, because mail scanners
  open links) or "Call through our line" (lead sheet) places OUR call from `VOICE_TWILIO_NUMBER`
  to the person's own cell (`twilioRest.createCall`, 25 s). They hear who we are about to call
  and press 1 (`/api/voice/twilio/callback/connect` → `/go`); only then is the customer dialed,
  with our number as caller ID, recorded on two channels (`callbackDialTwiml`). `/callback/done`
  is the dial's result and `/callback/status` the end of the person's leg.
- **Whose cell rings:** from the email, the cell saved for the person the lead went to
  (`leads.owner_id`), never a number from the form or the link; from the lead sheet, the cell of
  whoever is signed in. No cell saved = the page says so and offers a normal call.
- **The row is `calls.direction = 'out'`** (migration `0015`): `from_number` our person's cell,
  `to_number` the customer, `lead_id` set when the button is pressed, `answered_by_name` the
  person. `ringing` (their cell) → `answered` (pressed 1) → `processed` (transcribed), or
  `no_message` with `ended_reason` `callback:not-taken | no_answer | busy | failed`. Every write
  in `callbackStore.ts` names `direction = 'out'`, so an inbound call can never be moved by it.
  Rules, wording and TwiML are pure in `lib/voice/callback.ts`; the order of events is
  `lib/voice/callbackFlow.ts`, tested with stand-ins for the database and the phone network.
- **What lands on the lead.** They spoke (or a voicemail was left): first-response time is
  stamped when the dial ends, and when the recording is transcribed a note "Called back through
  the GoFlyTexas line (4 min): <summary>" with what was booked and the follow-ups is written
  under "<person> (phone)" (`processCallback` in `pipeline.ts`). No answer or busy: a note, and
  no contact stamp. Our person never picked up or never pressed 1: nothing on the lead. No lead
  is created, nothing is handed out, no email is sent. The call shows on the lead sheet under
  Phone calls and on Calls as "to <number>".
- **The customer is the second channel.** On a call we place, the parent leg is our own person,
  so the transcript is read with `callerChannel: 1` (a call that came in keeps 0).
- **`processStoredCall` sends a callback to `processCallback` before anything else**: its
  "from" is our own person's cell, which the own-phone check would otherwise file as a test.
- A second press while a callback for the same lead is ringing or talking dials nothing
  (`CALLBACK_REDIAL_WAIT_SECONDS`).
- **Assumed from Twilio's behaviour, to be proven on the first test call:** the recording
  callback of a `<Dial record>` on a call we placed carries the parent CallSid, as it does on a
  call that came in; `<Dial callerId>` with our own Twilio number needs no further verification.
- Not built: saying "this call may be recorded" to the customer (answered inbound calls do not
  say it either); a callback from the Leads list row.
- Migration `drizzle/0015_call_direction.sql` is hand-applied like 0006-0014 and must land
  before the deploy that reads the new column: every `select()` on `calls` names it.

## Privacy policy and terms (`/privacy`, `/terms`; for the texting registration, GFT-1127-03)

- The texting registration is reviewed against these two pages. The lines a carrier reviewer
  looks for (the mobile number is not shared for marketing, message frequency, "Message and data
  rates may apply", STOP, HELP, carriers not liable, not a condition of purchase) live once in
  `lib/legal.ts` (`SMS`) and both pages print them; `lib/__tests__/legalPages.test.ts` fails if a
  page drops one. The terms' text-message section has the address `/terms#text-messages`.
- **The pages make promises the business has to keep:** no marketing texts; texts only to someone
  who asked for one or texted first; follow-up email stops on unsubscribe; a copy, correction or
  deletion of a person's information on request, answered within 30 days; calls may be recorded.
  Change the wording and `LEGAL.effective` together.
- `LEGAL.businessName` must be the name the registration is filed under. It reads "GoFlyTexas";
  the legal entity's name had not been confirmed when the pages were written.
- Not done: consent wording beside the phone field on the contact form (the registration may ask
  for it), and the registration itself.

## Jim's 12/1 Teams list (after that day's meeting)

- **Soft leads.** A caller who got their answers from the assistant and said they do not want a
  call back (`noCallback` in the call extraction, true only on the caller's own words) is filed
  with `leads.soft` and handed out by `handOutSoftLead`: the same people in the same order, with
  its own place in the list (`rotation_state.soft_last_user_id` / `soft_last_position`), so it
  never uses a turn for a regular lead. The email's subject starts "Soft lead" and says so in the
  body; the leads list and the lead sheet carry a "Soft" mark. A caller who asked for a person, a
  repeat caller and a call a person answered are never soft. Migration `0017`, hand-applied like
  0006-0016 **before** the deploy: every read of `leads` and `rotation_state` names the new columns.
- **"I've reached out"** is outlined in blue on the lead email and solid green inside the blue
  outline on an email for a call the person already took (`REACHED_OUT_OPEN_STYLE` /
  `REACHED_OUT_DONE_STYLE`). A sent email cannot change after a click, so the green state is on
  `/ack` (the mark at the top once the lead has been reached). `/ack` asks four things, all
  optional: where it left off, the next step, the follow-up plan, whether they are booked
  (`FOLLOW_THROUGH`, `composeReachedOutNote` in `lib/outcomes.ts`); each answer is a line of the
  note on the lead sheet.
- **Suggestions take a pasted picture** (a screen clip or a copied photo, pasted anywhere in the
  form); a file picked with the button wins over a pasted one. One picture per suggestion, as before.
- **The number our outgoing calls show** (ringing a person through, a callback through our line)
  is `outgoingCallerId`: `VOICE_OUTGOING_CALLER_ID` when set, else the Twilio number. Jim wants the
  GoFlyTexas number there. Set it only after that number is a verified caller ID in Twilio (it
  lives at Grasshopper): Twilio refuses a call from a number it has not verified, and the ring
  would fail.
- **A text to the person a lead went to** (`lib/leadText.ts`, off unless `LEAD_TEXT=on`): "GoFlyTexas:
  you have a new lead in your email." to the cell on their user, after the email, never with lead
  details, never to someone who just took the caller. It cannot deliver until the texting
  registration is approved; a failed text is logged and touches nothing else.


## Jim's 12/2 tweaks (Teams, after the 12/1 pictures)

- **One phone shape everywhere: `(940) 905-3090`** (Jim: "all phone number formats universal on
  everything… (XXX) XXX-XXXX"). This replaces the `817-555-0142` typing shape from 12/1.
  `formatPhoneDisplay` / `showPhone` / `telHref` in `lib/voice/phone.ts` print it (leads list, lead
  sheet, calls, users, ring order, the reached-out and call-back pages, the CSV, every email and
  subject); `formatPhoneTyping` in `lib/phoneTyping.ts` writes it in every box (contact form,
  discovery form, chat widget, + Add lead, invite, cell, ring order). The closing bracket and the
  dash arrive with the digit after them, so a backspace never sticks on punctuation.
  **What is stored did not change:** a lead's phone is still `XXX-XXX-XXXX` (`leadPhoneKey`), the key
  the phone pipeline matches repeat callers on, and a user's cell is still `+1…`. Never print a
  stored phone directly, and never look a lead up by the printed shape. `leadInputSchema` takes any
  ten-digit shape and stores the key (a page loaded before the change still sends dashes). A search
  that is only a phone number is matched on its digits (`phoneSearchDigits`).
- **Lead email:** no "Read the transcript" link when the conversation is printed in the email (it
  stays when there is no conversation to print; the recording link stays). The interest has its own
  first row, "Interested in". The line under "I've reached out" is `REACHED_OUT_NOTE`.
- **Quick answers in the email (`quickAnswersHtml`, `QUICK_ANSWERS`).** Jim asked for the
  follow-through to be "captured in the email". An email cannot hold boxes to type in (Gmail and
  Outlook drop form fields), so the answers are links: Made contact, Left a voicemail, Sent a text,
  Sent an email. Each opens `/ack?token=…&did=<outcome>` with that box ticked. A link only shows
  the form and nothing is recorded until Save, so a mail scanner opening them records nothing.
  `/ack` needs no sign-in and never did; it now says so.
- **Follow-up reminder ("just like the iPhone follow up").** On `/ack`: one box, a picked day and
  time, Central (the ready-made times shipped that afternoon were taken out the same week: see
  "Jim's 12/2 call" below). Rules are pure in
  `lib/followUpReminder.ts` (`remindPlan`, `followUpAfterTouch`); the time lives on
  `leads.follow_up_at` with `follow_up_set_by` and `follow_up_reminded_at` (migration `0018`,
  hand-applied like 0006-0017 **before** the deploy: every read of `leads` names the columns). It is
  written into the note too. Logging a touch after the time has come clears it unless a new one is
  picked; a time still ahead is kept. The leads list and the lead sheet print it, red once due.
- **The reminder email** (`sendFollowUpReminder`, `lib/followUpSweep.ts`,
  `/api/cron/lead-reminders`) goes to whoever holds the lead (the shared inbox when nobody does),
  with the last note as "Where it stood" and the same button. It rides the hourly `voice-sweep`
  GitHub workflow as a second step (a separate 15-minute schedule would use the repo's Actions
  minutes), and each run sends what is due within the next hour (`REMIND_LOOKAHEAD_MINUTES`), so a
  reminder arrives up to an hour before its time and not after it. A reminder is claimed before its
  email is sent and released when the email fails. Archived leads are not reminded.
- Not done: the same phone shape in EnviroLink ("all apps"); an "add to my phone's calendar" file.

## Jim's 12/2 call (requirements: `docs/meetings/requirements/call-jim_2026-12-02.md`, GFT-1202B-01..06)

- **The reminder is one choice: the day and the time (01).** Jim: "why don't we just make it one
  option and they pick the date and time… remind me on this day at this time". `/ack` has one
  `datetime-local` box (`remindAt`) and, when a reminder is set, a "Clear the reminder" tick
  (`remindClear`). `remindPlan(picked, clear, now)`: a time in the box sets or moves it, the tick
  clears it, an empty box and no tick keeps what is set; a time in the box wins over the tick.
  `remindChoices` and the ready-made times are gone.
- **Every button on the two On call pages says what it did (06).** Jim entered the on-call numbers,
  came back and thought they had not saved; only the cell box on Users said "Saved". The actions in
  `app/admin/on-call/actions.ts` and `ring-order/actions.ts` no longer return quietly: each ends in
  `back('<code>')`, which comes back to the page with `?saved=<code>` (a replace, so the Back button
  does not walk through every save), and the page prints the line from `lib/savedNotice.ts`
  ("Saved. …" or "Not saved. …" with the reason). `lib/__tests__/savedNotice.test.ts` fails on an
  action there with a bare `return;` or a code the page does not know. The add-a-phone form still
  answers inside the form. The line is `sticky` at the top of the window: the first live check
  (12/7) pressed "Save the usual week" at the foot of the ring order and the line was printed at
  the top of the page, out of sight.
- **"I've reached out" outlined in blue, then green (04) was already live** when the call
  happened: Jim was retelling the 12/1 meeting, and that change shipped the morning of 12/2 (PR #24).
- Not built: a text when a reminder comes due (02; nothing can be texted until the texting
  registration), several reminders on one lead (03; one `leads.follow_up_at` today, so a second
  reminder replaces the first), moving the phone line (05; ring-through and callback have still
  never taken a live call).

## Ringing on every real call (Chris 2026-12-11)

Chris, the night before the main number moves onto this line: "we want to answer their
questions but also be searching through the queue on getting a real person to answer."
Until now the assistant rang a person only when the caller asked for one (Jim 11/27).

- **`VOICE_RING_THROUGH_WHEN`**: `asked` (the default, unchanged) or `every_call`. In
  `every_call` the assistant uses `reach_team` as soon as it has the caller's name, without
  being asked, says it is also trying to get one of the team on the line, and keeps answering.
  A recorded message, a sales call or a wrong number rings nobody. Any other value reads as
  `asked`, so a typo cannot start ringing cells on every call. It does nothing while
  `VOICE_RING_THROUGH` is off.
- **`VOICE_RING_THROUGH_MAX_PEOPLE`**: how many people one call may ring, in rotation order.
  Two unless set (Jim: "two's enough"), six at most. Chris wants to be able to go further
  down the list; which number stands is his and Jim's to settle.
- **Only a turn told "reaching a person is possible" can start a ring** (`mayStartRing`). The
  model was seen to reach for the tool on a turn that said nobody could be rung; the route
  now ignores that, and what the caller hears when the tool is used with no words is chosen
  per turn (`toolFallbackLine`), so "I am trying to reach someone" is never said when nobody
  is being rung.
- A ring that started on its own is marked `unasked` on `calls.ring_through`, and the Calls
  page says "Tried the team." where it used to say "Asked for a person."
- When nobody picks up on an every-call ring the assistant says so once and carries on
  helping; a caller who asked is still taken straight to a message.
- Checked with `scripts/voice-ring-through-check.ts` (17 made-up calls against the voice
  model itself, nothing rung): four runs in a row as expected after the guard went in.
  **Like the rest of ring-through it has never taken a live call.**

## The assistant answers first (2026-12-11, the day the school's number moved onto this line)

The school's published number (940) 905-3090 forwards to the assistant since the evening of
12/11 (set at Grasshopper: the number transfers to extension 0, whose forwarding number is our
Twilio line, with the caller's own number passed through; our loop guard refuses a call that
shows the school's number as its caller). Jim's takeaway, through Chris, the same night: the
assistant asks what the caller needs and settles most of it; a person is rung only when the
caller asks for one; when the call is done it is saved as a soft lead the assistant got.

- **Production runs `VOICE_RING_THROUGH_WHEN=asked` again** (it was `every_call` for four hours
  on 12/11). The one forwarded test call in `every_call` showed why: the caller said he did not
  want an instructor and the cells kept ringing. `every_call` stays in the code as a setting.
- **The persona no longer says the team missed the call.** `VOICE_GREETING` and the opening of
  `VOICE_PERSONA` are for a first answer. A callback is no longer part of every call: it is
  offered once when the caller wants something only a person can do (booking, paying, a question
  the documents do not answer) and promised only when agreed; a caller who got their answers is
  asked if there is anything else and let go. **The greeting the caller hears is stored on the
  phone platform (the assistant's first message), not read from this file: change both.**
- **A booking is not a request for a person.** The model was seen to ring a person for "I'd like
  to book" (3 of 9 made-up calls). The rule sits in the per-turn note (`ringThroughNote`,
  `available`), where it holds; the same sentence in the persona did not.
- **Every call the assistant handles is a soft lead (`isSoftCall` in `lib/voice/extract.ts`).**
  Chris confirmed Jim's words cover a caller who wants to book. Soft = the assistant took the
  call and the caller did not ask for a person (`askedForPerson`: any ring that did not start on
  its own, however it ended). A caller who asked for a person keeps Jim's 12/1 rule (the lead is
  the taker's, or goes to the person whose turn it was), and a call a person answered is never
  soft. Soft leads keep their own rotation, so the regular rotation now moves only on website
  leads and on callers who asked for a person. A caller who asks for a person inside the quiet
  hours is rung by nobody, so that call is soft too; its email says a call is wanted.
- **The soft-lead email says whether a call is owed.** The model that reads a finished call
  answers `callbackWanted` (asked for a call or a person, wanted to book, the assistant promised
  one; a doubt reads as owed). `callbackWantedOf` gives true / false / null (the caller's own "do
  not call me" wins; null = the call was not read), and `softWords` in `lib/email.ts` words the
  subject and body: "Soft lead, wants a call back", "Soft lead … no call back asked for", or
  plain "Soft lead". It never changes which list the lead is on.
- **Lead email wording:** a phone lead that is not soft has the subject "Call back" (it was
  "Missed call"); nothing says the call was missed any more.
- Checks: `scripts/voice-assistant-first-check.ts` (what the assistant says, and whether eight
  finished calls are read as owed a call) and `scripts/voice-ring-through-check.ts`, which now counts a ring
  only when one would really start (`mayStartRing`). Four runs in a row of both as expected on
  12/11. No migration: `callbackWanted` lives in `calls.extracted` (json).
- Not done: stopping a ring once the caller changes their mind; proof on a live call that a
  person who presses 1 is joined to the caller (nobody has picked up a test yet).

## A turn to make up (Jim's Teams message, 2026-12-15)

Jim, with a picture of the On call page saying Trent gets the next lead: "Because the last lead
ended up with Trent taking the call shouldn't the next lead go to Kristin and then skip Trent?
Otherwise Trent will get two in a row and Kristine essentially gets skipped." What happened: a
caller asked for a person at 3:02 PM, nobody picked up, and the lead went to Kristin, whose turn
it was. He rang again at 3:07 and Trent took the call. The lead stayed Kristin's (a repeat caller
stays with whoever holds the lead), nothing moved, and the next lead went to Trent.

- **A repeat caller's lead moves to whoever takes the call** when it sits with somebody else who
  has not reached the caller yet (`leadMovesToTaker`: an owner, not the taker, no
  `first_contacted_at`). A lead its owner has already worked stays put. The move writes a note on
  the lead under the assistant's name, so it does not read as something a person did.
- **The first owner gets the next lead ahead of the list** (`rotation_state.make_up`, migration
  `0019`, a user id once per turn to make up, oldest first). `nextLead` in `lib/rotation.ts`: the
  first person in it who is working today gets the lead and the list does not move for it;
  someone off keeps theirs for the day they are back; someone who left the rotation is dropped.
  Only a lead the rotation handed out gives a turn back (`turnToMakeUp`: not a typed-in lead, not
  a soft lead).
- **The taker is settled as on any taken call** (`afterTakenCall`), against the list as it stood
  before the make-up was added: if it was their turn the list moves past them, otherwise they owe
  a turn. Tuesday's case comes out as Jim asked: Kristin next, then past Trent to Mark.
- The On call page shows the make-up person as "Gets the next lead" and prints why
  (`makeUpWords`); `ringCandidates` rings them first.
- `giveLeadTo(leadId, userId, now, { makeUpFor })` does the move and the turns in the one locked
  transaction. Checked against a real local Postgres carrying every migration
  (`~/scripts/el-gate/gft1216/db_check.ts`, 14 checks) and in `lib/__tests__/rotation.test.ts`.
- Migration `drizzle/0019_make_up_turns.sql` is hand-applied like 0006-0018 and must land
  **before** the deploy: every read of `rotation_state` names the new column.
- Not done: telling the first owner by email that the lead moved off them (the note and the On
  call page are the record).

## After the first week on the live line (2026-12-16)

Ten calls, 12/12 to 12/15, read back from `calls` (transcripts and ring state). Three were put
through to a person. What went wrong, and what changed:

- **"Front desk" and "Representative" were not heard as asking for a person**, and the assistant
  kept asking for a name (first, then last) until the caller gave up. `AVAILABLE_NOTE` in
  `lib/voice/ringThrough.ts` now lists those words, takes a first name, asks for the name once,
  and rings with no name when the next reply is not one (the person then hears the caller's
  number).
- **Cells were rung for callers who had not asked for a person**: one who wanted to buy a gift
  certificate, two who asked only for a call back. A caller who wants to book, schedule, buy or
  pay now gets the choice, once: an instructor calls back, or the assistant tries to get someone
  on the line now; it rings only on "now". A caller who asks for a call back is rung for by
  nobody, even if they asked for a person earlier. (Chris's rule stands: ring only when the
  caller asks. The choice is how a buyer gets to ask.)
- **The assistant said it was reaching someone without using the tool** (seen on the live line
  and in the check, most often when the caller gave no name): the caller waits and nobody's
  phone rings. `claimsToBeReaching` reads what it said, and the route starts the ring itself on a
  turn that may ring. Narrow on purpose (a statement, naming who, not a question, not an offer,
  not a call back); `lib/__tests__/ringThrough.test.ts` holds the sentences it must and must not
  match. The other direction already existed (`toolFallbackLine`).
- **It quoted $195 an hour for the glass panel planes; the documents say $190.** The figure was
  the persona's own example sentence. The persona now carries no example that reads like one of
  our prices and says prices come from the documents only
  (`lib/__tests__/voicePersona.test.ts`).
- **Callers who waited quietly while cells rang were cut off** (three calls ended
  `silence-timed-out`): the phone platform's silence limit was unset. It is 90 seconds since
  12/16 (`silenceTimeoutSeconds` on the assistant; four people at 12 seconds each fit inside it).
- `scripts/voice-assistant-first-check.ts` now carries the week's calls in the callers' own
  words (23 cases) and counts a ring the way the route does. Four runs in a row of it and of
  `scripts/voice-ring-through-check.ts` as expected on 12/16.
- **Renter's insurance is in the assistant's documents** (`docs/bot-knowledge/rates-and-block-time.md`
  and the matching `bot_documents` row on production, changed together): at least $80,000 of
  hull coverage, the broker the school uses, and that one checkout covers every 172. The source
  is what Abby White told a caller on 12/14 (Chris: take Abby as the source; Jim asked in Teams
  to confirm). The file in the repo is not read at run time: the database row is, so a change to
  one must be made to the other.
- Abby quoted the round-gauge rate as $170 an hour. `lib/rates.ts`, the website and the
  block-time credit all say $180. **Jim, through Chris, 12/17: $180 is right**, and so are the
  renter's insurance figure ($80,000) and the broker.

## Jim's three suggestions (Suggestions tab, 2026-12-16)

The first asks to arrive through `/admin/suggestions` rather than Teams. All three sit in the
lead flow.

- **Junk leads.** "When it is a junk lead such as someone selling something… add an option to
  'What happened?'… Then maybe delete or arch the lead… I also dont want to it to take the turn
  from the lead distribution for that person." `/ack` has a junk answer (`JUNK_OUTCOME` in
  `lib/outcomes.ts`, deliberately not one of `OUTCOME_OPTIONS`: nobody was reached, so no
  response time is stamped) and the lead sheet has "Mark as junk". `markLeadJunk` in
  `lib/rotationStore.ts` sets `leads.junk_at`, archives the lead and gives the turn back, in one
  locked transaction; only the press that sets `junk_at` gives a turn, so a form sent twice
  hands out one. It archives, never deletes: `/ack` needs no sign-in, and Delete stays on the
  lead sheet.
- **Which turn comes back (`turnBackForJunk`, `turnGivenBack` in `lib/rotation.ts`).** A regular
  lead: the owner gets the next lead ahead of the list (`rotation_state.make_up`, as on 12/15),
  or, if they owe a turn for a call taken out of turn, that debt is cancelled instead. A soft
  lead: the same on the soft list, which now has its own turns to make up
  (`rotation_state.soft_make_up`; `handOutSoftLead` reads it through `nextLead`). A typed-in
  lead, a lead nobody holds, or an owner who has left the rotation: nothing comes back. The
  turn goes to whoever holds the lead when it is marked; a lead handed over by hand first gives
  it to the new holder, not the person the rotation picked.
- **"Not junk"** (`clearLeadJunk`, on `/ack` and the lead sheet) takes the mark and the archive
  off and takes the turn away again if it has not been used (`withoutMakeUp`). It does not put
  back a debt the junk mark cancelled.
- **The status box on `/ack`.** "After they click 'I've reached out' it would be real nice if it
  took them to the screen attached to be able to enter the status… without having to login."
  His picture was the lead sheet's Actions box. Once a touch is saved (or the lead has been
  reached before), `/ack` shows Set status (`STATUS_LABELS`: New, Contacted, Converted (booked))
  and Archive / Unarchive, each a POST behind the lead's contact token, each answering with a
  line (`ackDone`, `?done=<code>`). Mark contacted is what saving the page already does. Delete
  was left off at first and added on 12/17 (see "Delete on the email page" below).
- **"+ Add lead" can give the lead to someone on the On call list.** "Who gets this lead?"
  defaults to "Me"; rules in `lib/manualLead.ts` (`giveToChoice` refuses an id that is not on
  the list). Given to someone else: a note says who typed it and who got it, and that person
  gets the lead email (`sendAdminNotification` with `typedBy`: "Lead typed in by … — given to
  you"), plus the lead text when that is on. A failed email does not lose the lead. The rotation
  does not move either way: a typed lead uses nobody's turn.
- The On call page's make-up line now gives both reasons (the caller's next call went to someone
  else, or the lead was junk) and prints the soft list's make-up turns (`softMakeUpWords`).
- Migration `drizzle/0020_junk_leads.sql` (`leads.junk_at`, `rotation_state.soft_make_up`) is
  hand-applied like 0006-0019 and must land **before** the deploy: every read of `leads` and
  `rotation_state` names the new columns.
- Checked against a real local Postgres carrying every migration
  (`~/scripts/el-gate/gft1216/db_check_junk.ts`, 21 checks) and by posting the real forms of a
  local copy with a stand-in mail server and no browser
  (`~/scripts/el-gate/gft1216/local_forms_check.py`, 39 checks).
- **A typed lead may have no phone** (Chris 2026-12-16). "+ Add lead" has always shown Phone
  without a star, but the server used the website's rule (`leadInputSchema`, a phone needed since
  the first version) and answered an empty box with an error page. `manualLeadInputSchema` takes
  an empty box as no phone; anything typed must still be a ten-digit number. With no phone the
  lead is reached by email whatever was ticked (`manualPreferredContact`). The website form is
  unchanged: a phone is needed there.

### A conversation on each suggestion (Chris, 2026-12-16)

Chris: answer a suggestion in the app, "like we do with EnviroLink", not in Teams. Before this
the only answer was one line written when an admin marked it done: no picture, no answering
without closing, no answering back, and the person who sent it was not told.

- **Replies.** `suggestion_replies` (migration `drizzle/0021_suggestion_replies.sql`, hand-applied
  before the deploy). Anyone signed in replies under a suggestion: words, one picture (picked or
  pasted), or both (`checkReply`). Posted to `app/admin/suggestions/reply/route.ts`, a route and
  not a server action because of the picture's size. The picture is read through
  `/admin/suggestions/reply-picture/<reply id>`.
- **Mark done** is a second button on the same box, for an admin on an open one: it sends what is
  typed, if anything, and closes it. With nothing typed it only closes. `suggestions.reply` is the
  one line the first version wrote: still shown on old rows, never written now.
- **New to the person who sent it.** A reply from someone else is new to the suggestion's author
  until the Suggestions page has been on their screen (`unseenReplies`, `suggestions.author_seen_at`).
  The Suggestions tab carries the number (`app/admin/SuggestionsLink.tsx`, asked from
  `/admin/suggestions/unseen` on every page change, because the admin layout is not drawn again
  between pages). The stamp is sent by the page once shown (`SeenStamp` → `/admin/suggestions/seen`),
  not while the page is drawn: a page fetched ahead of a click must not clear it. A done suggestion
  stays on its author's Open list while it has an unread answer (`showsIn`).
- **Email.** A reply is mailed to `SUGGESTION_NOTIFY_EMAILS` (the people who look after the hub),
  never to the one who wrote it (`replyNoticeRecipients`). The author is NOT emailed, on purpose:
  the hub has one address per person and Jim Malone asked for no GoFlyTexas mail at his.
- Checked by posting real replies on a local copy with a stand-in mail server and local picture
  storage (`~/scripts/el-gate/gft1216/local_replies_check.py`, 36 checks). The three client
  pieces (reply box, tab number, seen stamp) are not covered by that: check them in the browser
  after the deploy.

## Typing a note for the assistant, and opening a document (Jim's Teams, 2026-12-16)

Jim, twice on 12/16: "need a way to update GFT bot by just typing in the box". Until then `/admin/bot-knowledge` took files only and nobody could read or change what was in one.

- **The box.** "Tell the assistant something" sits above the upload on `/admin/bot-knowledge` (`NoteForm.tsx`, `addBotNoteAction`). The words are required; the short name is optional and falls back to the first line (`noteTitle`). A note is one more `bot_documents` row: `source = 'typed'`, `filename = 'Typed note'`, `added_by_name` = whoever typed it. Limit 4,000 characters (`NOTE_MAX`); longer belongs in a document.
- **Open and edit.** Every row has "Open and edit" → `/admin/bot-knowledge/[id]` (`EditForm.tsx`, `saveBotDocumentAction`): the name and every word the assistant reads, in one box. Only the text taken out of an uploaded file was ever kept, so that text is the document. A save that changes something stamps `updated_at` + `updated_by_name` and the list says "Changed by … · date"; a save that changes nothing stamps nothing.
- **What the assistants are handed** (`lib/botKnowledgeRules.ts`, pure, shared by the website chat and the phone assistant): uploaded documents first, by id, exactly as before; then the typed notes, oldest first, under one line (`NOTES_LEAD`) that says a note is right where it disagrees with a document and the later note is right where two disagree. With no typed notes the text is byte-for-byte what it was.
- **When it takes effect.** Every Bot Knowledge action (type, edit, upload, switch on or off, delete) now calls `invalidateKnowledgeCache()`, which had been written and never called: a change used to take up to a minute. The kept copy lives on `globalThis` (`lib/knowledgeCache.ts`), not in a module variable: the site is built as several bundles, each with its own copy of a module, and the Open-and-edit page was clearing a different variable from the one the chat read (measured live 12/17: an edit took up to a minute, everything else was immediate). One copy per server process; production runs one.
- **Who.** Anyone signed in, the same as uploading. Typing and editing need a real account (the name goes on the row); the break-glass key can still upload and read.
- **A typed note changes what the assistant says, nothing else.** A price in a note does not change `lib/rates.ts`, the website or the block-time credit. The page says so.
- The chat assistant's instructions moved from the route file to `lib/chatPersona.ts` (`CHAT_PERSONA`), unchanged, so a script can ask the model with the real thing.
- Migration `drizzle/0022_bot_typed_notes.sql` (four columns on `bot_documents`), applied by hand before the deploy like the others.
- Model check, nothing written anywhere: `railway run -e production -s goflytexas -- npx tsx scripts/bot-notes-check.ts` (both assistants: a note adds a fact, wins over a document, a later note wins over an earlier one, and what a note does not touch still comes from the document).

## A reminder box on the lead sheet (Trent, Suggestions tab, 2026-12-16)

Trent: "Can we add in a reminder for a follow up in this screen", with a picture of the lead sheet. The sheet had only a link to the page the lead email opens, where the reminder box lives beside "I've reached out"; he did not find it.

- The Actions box has "Remind me to follow up": a day-and-time box and "Set reminder"; with one set, "Move reminder" and "Clear reminder" (`setReminderAction`). Same rules as the email page (`remindPlan`: Central time, not in the past, not more than 400 days out) and the same reminder email to whoever holds the lead.
- It does not log a touch: status, first response and last contacted are left alone. The lead gets a line ("Follow-up reminder: Fri, Dec 18, 2:00 PM" or "Follow-up reminder cleared.").
- The page comes back at `?remind=set|moved|cleared|empty|bad#actions` and says what happened (`remindDoneWords`).
- The Follow up row's link is now two: "Set a reminder" (jumps to the box) and "Log a touch" (the email page, as before).

## Delete on the email page, and the passenger price (2026-12-17)

- **Delete on `/ack`.** Jim was asked in the Suggestions tab whether Delete belongs on the page the lead email opens; Chris: yes. It sits under Archive in the status box (so only once the lead has been reached) and under "Not junk" on a junk lead (`DeleteForm`, `deleteAction` in `app/ack/page.tsx`). Same tick as the lead sheet ("Yes, delete this lead for good"); without it the page comes back with "Not deleted. …". The lead is found by its contact token, never by an id from the form. After a delete the address is `/ack?done=deleted`, with no token, and says "Lead deleted"; the link in the old email then reads "Link not recognised".
- **Delete gives no turn back**, here or on the lead sheet. A junk lead's turn comes back when it is marked junk, and deleting it afterwards leaves that turn in place.
- The page asks for no sign-in, so nothing records who pressed it: the server log line `[ack] lead <id> deleted from the email page` is the only trace. Anyone holding a lead email can delete that one lead.
- Checked by posting the real form on a local copy, no browser (`~/scripts/el-gate/gft1217/local_ack_delete_check.py`, 24 checks, which also reads the price off the two pages).
- **Discovery flight with a passenger: $300 in total** (`DISCOVERY_FLIGHT.withPassengerPrice`). Jim's typed note in Bot Knowledge, 12/17: "A discovery flight price is $250. If they bring a passenger it is $300." It replaces the $75 ride-along fee (`passengerPrice`, from his 8/27 pricing document), which he withdrew on 12/16. The flight alone is still $250. Changed together: `lib/constants.ts`, the discovery flight page (FAQ, its search data, the gift section), `/facts`, and `docs/bot-knowledge/rates-and-block-time.md`; the matching `bot_documents` row on production has to be changed by hand from Open and edit, because the file in the repo is not read at run time. `lib/__tests__/rates.test.ts` holds the page, the constant and the document together.

## What the person hears before taking a call, and what the caller is told (Jim's Teams, 2026-12-16)

Jim, after a call was put through on 12/16: "call announce from AI agent could it give a brief summary (5-10 second) about what has been discussed and what their name is prior to connection? Also could it tell the person they will try to put them in contact with someone, start calling them right then and tell them I can continue discussion while waiting to see if I can get someone on the phone".

- **The announce carries what the call is about.** `reach_team` takes a `summary` (one sentence, 25 words at most, no name or number in it) next to `caller_name`. The route makes it fit to read out (`spokenSummary`: plain characters, cut at a sentence or a word at `SUMMARY_MAX_CHARS`, 170) and keeps it on `calls.ring_through.summary`; `ringThroughWhisperLine` reads "GoFlyTexas call for you from Lucas. Asking about the cost from zero to commercial pilot and CFI. Press 1 to take the call." Every person rung for that call hears the same thing. With no summary the line is what it was; with no name the number is read, as before. A 1 pressed while it is still being read takes the call. No migration: the column is json.
- **A ring the route starts by itself has no summary** (the assistant said it was reaching someone and did not use the tool, `claimsToBeReaching`): the person hears the name or number only.
- **What the caller is told when the ring starts:** that the assistant will try to put them in touch with someone on the team right now, and that it can keep going with their questions while it waits to see if someone picks up (`REACHING_LINE`, and the one sentence on it in `AVAILABLE_NOTE`). `claimsToBeReaching` knows "put you in touch / through". While a phone is ringing the per-turn note tells the assistant to keep the conversation going and not to wait in silence.
- **The ring still starts on the turn the tool is used, and the name is still asked for once first** (the 12/16 rule). "Start calling them right then" was read as: no pause between saying it and ringing. It was not read as: ring before asking the name. Jim was not asked.
- **The wording of `AVAILABLE_NOTE` is touchy.** Two fuller versions of the new sentence had the model ring a person for a caller who only wanted to book: 2 of 4 runs with more words inside the first rule, 4 of 4 with the instruction as its own last paragraph. Only the one sentence changed in the end. After any change there, run both `scripts/voice-ring-through-check.ts` (now also checks the summary and both things the caller is told) and `scripts/voice-assistant-first-check.ts` four times each.
- The announce is longer than it was (about ten seconds, then six to press 1). Four people who each send the call to voicemail could keep a caller waiting past the phone platform's 90-second silence limit if the caller and the assistant both say nothing; the "keep the conversation going" note is what stands against that.
- Checked with the unit tests and the two model checks (four runs each as expected, 12/17). **Like the rest of ring-through's wording it has not been heard on a real call.**

## Jim's 12/17 call, round 2 (requirements: `docs/meetings/requirements/call-jim_2026-12-17.md`, GFT-1217-03/04/05/09/11/12/15/16)

- **A PDF dropped into Bot Knowledge (09) had two faults, one behind the other.** pdf.js builds a
  `DOMMatrix` when it loads and the production image has no canvas package to supply one:
  `lib/pdfText.ts` sets a stand-in first (reading text never draws). Past that, a production build
  failed again with "Setting up fake worker failed": bundled into the server's chunks, pdf.js could
  not find `pdf.worker.mjs`. `next.config.mjs` keeps `pdf-parse` and `pdfjs-dist` out of the bundle
  (`serverComponentsExternalPackages`) and names the worker for the standalone output
  (`outputFileTracingIncludes`). **Neither fault shows in `next dev` or in a unit test.** Check a
  change by posting a PDF to a production build of the tree, run as Railway runs it
  (`~/scripts/el-gate/gft1218/standalone_pdf_check.py`; the upload form has no plain form to post,
  so the script sends what the browser sends, the action id in a `Next-Action` header).
- A PDF with no words (a scan, a flyer saved as one picture) is refused with "Type what it says in
  the box above instead" (`PDF_NO_TEXT`); pdf-parse's "-- 1 of 2 --" page lines are no longer added
  to what the assistant reads (with them a picture-only PDF came out as that line alone and was
  taken). A refusal worded for the person is an `UploadRefused`; anything else thrown while reading
  a file is logged and the page says only that the file could not be read.
- **One status control on the lead sheet (04).** `PIPELINE_STATUSES` gained `gave_up` ("Gave up":
  tried and got nowhere; junk stays for a call that was never a lead). "Mark contacted (now)" and
  "Set status" became one drop-down that shows the latest status, with "Save status"
  (`updateStatusAction`); the page comes back with `?saved=status-<value>` and says what was saved,
  or that nothing changed. Picking Contacted stamps first response (once) and last contacted, which
  is what the old button did; Converted and Gave up stamp first response once. The email page's
  status box offers the same four. Labels, badge colours and the list of statuses that still get
  the weekly email live in `lib/leadFilters.ts` (`STATUS_LABELS`, `statusBadgeClass`,
  `WEEKLY_EMAIL_STATUSES`). **A lead marked Gave up gets no more weekly emails** (Chris 12/18; it
  shipped on 12/18 still sending them, because Jim had not said). The saved line says so. Setting
  the lead back to New or Contacted starts them again where the schedule stands. It stays on the
  working list until someone archives it.
- Migration `drizzle/0024_lead_gave_up.sql` (`alter type lead_status add value`) is hand-applied
  **before** the deploy: Postgres refuses a status the type does not have.
- **Handing a lead over emails the person it went to (05).** `lib/handOver.ts` (`handOverPlan`):
  the new holder gets the lead email again, headed "Lead handed to you by …", with the lead's last
  note as "Where it stands". No email when someone takes a lead for themselves, and none to a
  person who is not on the On call list: that list is the one switch for "this person gets lead
  email", and the hand-over list offers every user (Jim Malone is on it and must get no GoFlyTexas
  mail at his address). Handing a lead to whoever already holds it writes nothing. The sheet says
  which of these happened (`?handed=`). The rotation does not move, as before.
- **Dashboard and Leads are one page (03).** `/admin` is the leads list, named Dashboard;
  `/admin/leads?…` redirects there with its filters (`leadListHref` builds `/admin?…`). The lead
  sheet, + Add lead and the CSV keep their addresses under `/admin/leads/`. The old Dashboard's three
  response numbers are one line above the search box and its counts ride on the filter pills; its
  "Recent leads" table went. What moved was Chris's reading of "everything's on leads"; Jim was not
  asked which tiles he wanted kept.
- **The table fits.** It was 1,290 px wide in a 1,118 px box at a 1,280 px window. Cells are
  tighter, an email may break, Subscribed is a tick ("No" when unsubscribed; the word stays for a
  screen reader and on hover), the reply time is the time alone with "waiting" under it (bold, red
  past an hour), Last contact is `centralDateBrief` ("12/17", with the year for another year). It
  fits at 1,280 and at 1,024.
- **Media (11, 12, 13).** The mark reads "Ready to post on social media" everywhere (`READY_LABEL`).
  The 54 old rows that read as ready carried the first uploader's "OK to post publicly" tick (11/21
  version), not the 11/29 sign-off: that tick wrote `cleared_to_post` with no date and no name.
  `drizzle/0023_media_ready_only_marked.sql` unmarks rows that are ready with no `cleared_at`
  (data only, idempotent; **run on production 12/18** on Chris's word: 54 rows, leaving the class
  flyer and the vertical ad ready). No consent tick is left on the page.
- **A person posts, and marks the file as posted (07; Chris 12/18: the app does not post).** Under
  a file's Details: "Posted it? Tick where." (Instagram, Facebook; none is allowed) and "Mark as
  posted" (`markPostedAction`, anyone signed in). The tile then carries "Posted · Instagram" on the
  picture and "Posted on Instagram, Dec 19 by <name>." under Details, with "It was not posted" as
  the way back. Two more lists: "Ready, not posted yet" (`?show=to-post`) and "Posted"
  (`?show=posted`). The posted mark and the ready mark are separate: posting does not take ready
  off. Rules in `lib/media/rules.ts` (`postedMarks`, `postedWords`, `POST_PLACES`); columns
  `posted_at`, `posted_by_name`, `posted_where` (migration `drizzle/0025_media_posted.sql`,
  hand-applied **before** the deploy: every read of `media_items` names them). Not built: a
  reminder to post on a rhythm, and posting from the app.
- Local check of the weekly-email rule and the posted mark, forms posted by script, no browser:
  `~/scripts/el-gate/gft1218/local_gaveup_posted_check.py` (31 checks; the site needs
  `CRON_SECRET` set so the weekly job can be called).
- **Users (15, 16).** The three explaining paragraphs came off. "Change name" under each person
  (`renameUserAction`, admin only, `lib/userName.ts`): the On call list and "Went to" read the new
  name at once; notes already written keep the old one, and the person's own "Signed in as" line
  changes when they next sign in.
- Checked by posting the real forms, no browser: `~/scripts/el-gate/gft1218/local_round2_check.py`
  (59 checks, run against `next dev` and against the production build's own server with
  `BASE=http://localhost:3998`).
- From the look at production on 12/18: the one call where the first person rung missed and the
  next took it was 12/14 (Logan missed, Abby took); the next lead went to Logan and the one after
  passed over Abby, as built. The ring order (`ringCandidates`) still rings a person who owes a
  turn, in list order; only leads pass over them.

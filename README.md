# member-lifecycle-ja-demo

English | [日本語](README.ja.md)

A small learning demo for **the way in and the way out of a members-only app on Supabase** (a fictional online tutoring school: one office user, two tutors, five lesson reports):

- **Sign in without a password**: an emailed one-time code, and a passkey (tested on a local Supabase CLI stack with Chrome's virtual authenticator).
- **Stop a leaver at once**: "Ban user" refuses new sign-ins and refreshes, but an access token issued before the ban still reads data until it expires. The RLS policies here also check "not banned right now".
- **Old sessions after a resume**: a ban does not end sessions, so "Unban" brings an old, forgotten session back. A per-member cutoff time (`sessions_valid_after`) fixes that.
- **Keep what they wrote**: what `on delete restrict / cascade / set null` does to a leaver's reports (every try rolled back).
- **Hand an address over** to the next person: change the leaver's email first, then create the newcomer.
- A tiny **member console** web app (`app/`) for the office: suspend, resume and change email, each with a reason and a history row, through one Edge Function (`member-admin`).

> **A personal learning project.** Not an official tool of any company. Plan conditions, prices and features (passkeys are experimental) change; everything here was checked on 2026-12-11.

This is the code for two Japanese articles on Qiita: a how-to and a web-app article about the member console.

Page/UI texts and code comments are English. Japanese copies (Japanese comments and UI) are in [`ja/`](ja/). All sample data is fictional (Japanese names, emails `@example.com`).

## Files

| File | What it is |
|---|---|
| `sql/01-schema.sql` | Tables `lc_members` (with `sessions_valid_after`), `lc_reports`, `lc_history` (foreign keys `on delete restrict`), schema `lc_private` with `is_active_member()` (member + not banned now + session started after the cutoff) and `is_office()`, `public.lc_email_in_use()` (server only), RLS policies, revokes. Safe to re-run |
| `sql/02-seed.sql` | Registers the three demo users as members (office / tutor / tutor) and adds five reports |
| `sql/cleanup.sql` | Drops everything the demo created |
| `sql/howto/01-naive-policies.sql` | Experiment: a "signed in = can read" policy (to see the problem) |
| `sql/howto/02-sessions-after-ban.sql` | Sessions and live refresh tokens per demo user |
| `sql/howto/03-fk-modes.sql` | Deleting the leaver under restrict / cascade / set null, rolled back |
| `sql/howto/04-cutoff-after-dashboard-ban.sql` | The cutoff to set when you ban from the dashboard |
| `sql/howto/05-new-member.sql` | Registers the newcomer who got the freed address, and shows who owns which reports |
| `scripts/token-check.mjs` | Sign in once, keep the tokens in `.tokens/` (git-ignored), then `read` / `refresh` / `whoami` later |
| `scripts/call-member-admin.mjs` | Calls the function with a saved session, or with no user (`none`) |
| `scripts/otp-check.mjs` | LOCAL stack: the emailed code end to end (wrong code, reused code, resend, old code) |
| `scripts/passkey-check.mjs` | LOCAL stack: register a passkey, sign in with it, ban, try again (Playwright + Chrome virtual authenticator) |
| `supabase/functions/member-admin/index.ts` | Edge Function: `list`, `suspend`, `resume`, `change_email`, each change with a history row |
| `local/config-snippet.toml`, `local/supabase/templates/magic_link.html` | LOCAL stack: the email template with `{{ .Token }}`, passkey settings for `localhost` |
| `local/passkey/` | LOCAL stack: the test page for `passkey-check.mjs` (`config.example.js` -> `config.js`) |
| `app/` | The member console (plain HTML/JS, supabase-js from a CDN) |
| `ja/` | The same files with Japanese comments and Japanese UI |

## Prerequisites

- A Supabase project you can throw away. I used a Pro project (Micro compute); nothing here needs Pro, and it should work the same on the Free plan, but I did not run it there.
- Node.js 18+ (the scripts use only built-in modules, except `passkey-check.mjs`: `npm i playwright` and Google Chrome).
- For the local parts: the Supabase CLI and Docker (`supabase init`, `supabase start`), `psql`.
- Three demo users created in **Authentication -> Users -> Add user -> Create new user** ("Auto confirm user" on): `demo-office@example.com`, `demo-tutor03@example.com`, `demo-tutor04@example.com`. Keep the passwords to yourself (one file per user for `token-check.mjs`, outside git).

## Steps (how-to)

On the hosted project:

1. Create the three demo users, then run `sql/01-schema.sql` and `sql/02-seed.sql` in the SQL Editor.
2. Deploy the function (needed for the app and for suspending from a script): `supabase functions deploy member-admin` with **Verify JWT ON** (the default), or paste `index.ts` into **Edge Functions -> Deploy a new function**.
3. Ban test, with the policy that only checks "signed in":
   ```bash
   export SUPABASE_URL=https://<PROJECT_REF>.supabase.co SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   PASSWORD_FILE=<file with the tutor's password> node scripts/token-check.mjs login demo-tutor03@example.com
   node scripts/token-check.mjs read demo-tutor03@example.com      # 5 rows
   ```
   Run `sql/howto/01-naive-policies.sql`, ban the tutor (**Authentication -> Users -> the row -> Ban user**), then `read` (still 5 rows), `whoami` (403 `user_banned`), `refresh` (400 `Invalid Refresh Token: User Banned`). Run `sql/01-schema.sql` again: `read` gives 0 rows.
4. `sql/howto/02-sessions-after-ban.sql`: the banned tutor still has a session.
5. Resume: unban in the dashboard. Without a cutoff, the old refresh token works again. Run `sql/howto/04-cutoff-after-dashboard-ban.sql` when you ban from the dashboard (the function does it for you); after the resume, the old session reads 0 rows and a fresh sign-in reads 5.
6. `sql/howto/03-fk-modes.sql`: restrict refuses (`violates foreign key constraint`), cascade leaves 2 of 5 reports, set null keeps 5 with 3 without an author.
7. Handover: change the leaver's address (the app, or `call-member-admin.mjs` with `change_email`), create the newcomer with the freed address, run `sql/howto/05-new-member.sql`.

On a local stack (`supabase init` in an empty folder):

8. Add `local/config-snippet.toml` to `supabase/config.toml`, copy `local/supabase/templates/` into `supabase/templates/`, `supabase start`. `eval "$(supabase status -o env)"` gives `API_URL`, `PUBLISHABLE_KEY`, `MAILPIT_URL`, `DB_URL` (names can differ by CLI version).
9. `node scripts/otp-check.mjs` (mails are read from the local mail catcher, Mailpit).
10. Serve `local/` on port 8732 (`python3 -m http.server 8732 --bind 127.0.0.1` in `local/`), fill `local/passkey/config.js`, `node scripts/passkey-check.mjs`.

## The app (`app/`)

1. Do steps 1-2 above.
2. `cp app/config.example.js app/config.js`, fill in the URL and the publishable key.
3. `cd app && python3 -m http.server 8732 --bind 127.0.0.1`, open `http://127.0.0.1:8732/`, sign in as `demo-office@example.com`.

What it does: lists the members (role, email, active / suspended "until resumed", report count read through RLS, last sign-in), suspends or resumes one with a reason (2+ characters), changes an email with a reason, and shows the history. The office user cannot suspend themselves. A tutor who signs in is signed out again with "Only the office can use this screen." A suspended person sees "This account is suspended." A second tab that acts on a stale list gets a 409 and the list reloads. Changing to an address another account uses gives "Another account already uses this address".

Verified on 2026-12-11 on a Pro project, **re-run from scratch with the files in this repo** (cleanup, three new users, `01-schema.sql`, `02-seed.sql`, the function deployed from `index.ts`): 5 rows before the ban; with the naive policy the pre-ban token still read 5 after the suspension (`whoami` 403 `user_banned`, `refresh` 400); `01-schema.sql` again -> 0 rows; one session left after the ban; after resume the old token and its refreshed token read 0, a fresh sign-in 5; the FK modes as in step 6; the app (Japanese and English UI from a clean copy): list, suspend with reason ("until resumed"), resume, email change refused while another account held the address (`email_taken`), then done, newcomer created with the freed address (0 reports, the leaver keeps 3); tutor -> 403 `office_only`, no user -> 401 `not_signed_in`. A token issued before a ban, with the naive policy, got 401 `JWT expired` at its expiry (1 hour after sign-in). The local scripts (`otp-check.mjs`, `passkey-check.mjs`) were re-run from a clean copy on a local stack (Supabase CLI 2.117.0). The re-run found one bug in `01-schema.sql` (it did not remove the experiment policy of `howto/01`, so the old token kept reading 5); fixed and re-checked.

## Cost

Prices from the Supabase pricing page and docs on 2026-12-11; check them again before you rely on them.

| Item | Included | Over that | This demo |
|---|---|---|---|
| Monthly active users (signed in or refreshed in the month) | Free 50,000 / Pro 100,000 | $0.00325 per MAU | a few: $0 |
| Edge Function invocations | Free 500,000 / Pro 2,000,000 | $2 per 1M | a few dozen: $0 |
| Auth emails (codes) | the built-in sender: 2 per hour, only to the project's team members | your own SMTP service (its own price; not checked) | done on the local stack: $0 |
| Passkeys | no price listed that I could find | - | done on the local stack: $0 |

- The app makes one function call when it opens (`list`) and two per action (the action, then `list` again to refresh), plus one data API read per refresh for the report counts. No polling.
- The Pro plan itself ($25/month and up) and the compute of a throwaway project (Micro about $0.01 per hour) are separate from this demo.

## Security notes

- **Verify JWT is not the same as "a signed-in user"**: with Verify JWT ON, a request with only the publishable key in `apikey` still reached my function. The function itself calls `auth.getUser()` with the caller's token and then checks the office role. Keep both checks.
- The function uses the **secret key** from the platform-provided `SUPABASE_SECRET_KEYS` environment variable. It never leaves the function; never put a secret / `service_role` key in `config.js`, a script or git.
- Members and history cannot be changed from a browser (`revoke` in `01-schema.sql`); only the function writes them. `lc_email_in_use()` is callable by the server only, so a browser cannot probe addresses.
- A ban does not end sessions and does not revoke access tokens that were already issued (they last up to the JWT expiry, 1 hour by default). The RLS checks in `is_active_member()` are what stop the reading at once. Other places that trust the token alone (for example your own server code or a Storage policy you add) need the same check.
- When you ban from the dashboard, also set the cutoff (`howto/04`), or a later unban brings old sessions back.
- On the hosted project the demo signs in with **email + password** for the office user. That is a demo shortcut: use the emailed code or a passkey (and MFA for staff) for real.
- The local passkey test uses a virtual authenticator; real fingerprints / Face ID were not tested.
- Unknown addresses: with `shouldCreateUser: false`, the code request for an address that has no account answers differently (422 `Signups not allowed for otp`). Show the same message either way, or the sign-in page tells strangers who is a member.

## Not verified

- Real passkeys on phones and laptops; SMS; social sign-in; MFA.
- Sending codes through a real SMTP service on the hosted project (the built-in sender allows 2 mails per hour to team members only).
- Many members at once; more than two people using the console at the same time.
- The Free plan.

## Cleanup

1. `sql/cleanup.sql` in the SQL Editor.
2. Delete the demo users in **Authentication -> Users** (now possible: the reports are gone).
3. Delete the `member-admin` Edge Function. Put the email template back if you changed it.
4. Local stack: `supabase stop`. Delete `.tokens/` and your password files.

## License

MIT (see [LICENSE](LICENSE)).

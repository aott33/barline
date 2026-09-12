# Accounts setup checklist

What the owner does once so that sign-in works on the hosted app. Everything here is dashboard or CLI work; no value below is ever committed. The migration itself lives in `supabase/migrations`, and the app behaves as if there were no account layer whenever the two `VITE_` variables are missing.

## Vercel: the web app

Set these in the web app's Vercel project (root directory `apps/web`) for both Production and Preview. Names only; the values come from the Supabase project's API settings.

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`
- `VITE_BARLINE_API_URL`, once the API project below is live: its production URL, for example `https://barline-api.vercel.app` or `https://api.barline.io`. Leave it unset until then; without it chart sync is off and My charts stays on the device.

Nothing else. The service role key, the secret key, the database password and the SMTP credentials never go into this project because everything here ends up in the browser bundle.

## Vercel: the API

The FastAPI service runs as Vercel Python functions in a second Vercel project. Once:

1. In Vercel, Add New Project from the same repository. Name it `barline-api`. Set Root Directory to `services/api`. Framework Preset: Other. Leave Build Command and Output Directory at their defaults; `services/api/vercel.json` supplies the build command (`python3 scripts/bundle_schema.py`, which copies the chart schema into the package so the function finds it) and the rewrite that sends every path to `api/index.py`.
2. Under Settings, General, Root Directory, keep "Include source files outside of the Root Directory in the Build Step" on. The build reads `packages/chart-schema` through it; with it off the build stops with a message naming this setting.
3. Under Settings, General, Node.js and Python: choose Python 3.12. Dependencies come from `pyproject.toml` and `uv.lock`; if a build log shows no packages installed, run `uv export --no-dev --no-hashes -o requirements.txt` in `services/api`, commit it, and the runtime installs from that instead.
4. Under Settings, Environment Variables, for Production (and Preview if previews should write charts):
   - `SUPABASE_URL`: the project URL, the same value as `VITE_SUPABASE_URL`.
   - `SUPABASE_SERVICE_ROLE_KEY`: the service role key from the Supabase project's API settings. Mark it Sensitive. This is the one place it lives; it is never set in the web project and never in a `VITE_` variable.
   - `SUPABASE_JWT_SECRET`: only if the project still signs access tokens with the legacy shared secret (Authentication, JWT keys shows either "JWT secret" or "signing keys"). With signing keys, leave it unset: the API fetches the public keys from the project and a rotation needs no deploy.
   - `BARLINE_ALLOWED_ORIGINS`: leave unset for the default, `https://barline.io`. Set it, comma-separated, only to add a preview or local origin; the API answers browser calls from no other origin.
   - `BARLINE_SCHEMA_PATH`: not needed; the build bundles the schema.
5. Photo import (M3-121), on for one account while it is tested. Set `BARLINE_PHOTO_MODEL_KEY` to the model API key, marked Sensitive, and `BARLINE_PHOTO_ALLOWED_USERS` to the auth user id of the testing account (Authentication, Users in the Supabase dashboard; a uuid, never an address; more than one is comma-separated). `BARLINE_PHOTO_MAX_COST_CENTS` is optional and defaults to 25, and it is the cap on one reading. `BARLINE_PHOTO_DAILY_CALLS` and `BARLINE_PHOTO_DAILY_CENTS` are the caps on one account's day and default to 40 readings and 200 cents; the API counts the last 24 hours in the `photo_calls` table before it calls the model, so these hold across cold starts and across copies of the function. `BARLINE_PHOTO_EFFORT` is how hard the reader thinks, one of low, medium or high, default medium; the model thinks by default and spends it from the same ceiling it writes the grid into, so raise it only with benchmark numbers behind you. The function log's first line then reads "photo import on for 1 account" and names no id. Add a firewall rate limit rule on the API project for `/photo/*`, beside the one on `/charts/validate` (M3-68): the route spends money per call, and the in-process window is per copy of the function.
6. Reports from the app (Report a problem in the menu) are filed as issues in the repository. Make a fine-grained personal access token on GitHub limited to the barline repository with one permission, Issues, read and write, and set it as `GITHUB_FEEDBACK_TOKEN` on the API project. `GITHUB_FEEDBACK_REPO` names the repository as owner/name and defaults to the main one. Without the token the form says reports are not set up, and everything else works.
7. Deploy. Check `https://<api-url>/health`: it answers `{"status": "ok", "schema": "/var/task/barline_api/schema/barline-chart.schema.json"}` or similar, and the function log's first line reads "barline api: auth on, chart storage on, ..., photo import on for 1 account". `PUT /charts/<uuid>` without a token answers 401; with a token and a bad chart, 422 naming the rule and bar.
8. A custom domain (`api.barline.io`) is optional; whatever the URL is goes into the web project's `VITE_BARLINE_API_URL` and must also be named in the web app's CSP (see below).

`VITE_BARLINE_API_URL` on the web project and `connect-src` in `apps/web/vercel.json` must name the same origin. `connect-src` now allows `https://api.barline.io`, so that is the value to set; a different one (the `barline-api.vercel.app` address, say) is blocked by the browser before the request leaves, and the app itself still loads, so the symptom is only that charts never reach the account and the browser console shows a refused connection to that origin. Change both together, or chart sync stops.

Local development: `cd services/api && uv run uvicorn barline_api.main:app --reload` works with no environment for validation. To exercise the chart endpoints against the hosted or local Supabase, export `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in the shell (or put them in `services/api/.env.local`, which git ignores, and `set -a; source .env.local; set +a`) and add `http://localhost:5173` to `BARLINE_ALLOWED_ORIGINS`.

## Supabase: Authentication

Under Authentication, URL configuration:

- Site URL: the production origin, `https://barline.io`. The Vercel address keeps working as a fallback but is not the Site URL.
- Redirect URLs: `https://barline.io/**`, `https://www.barline.io/**` and `http://localhost:5173/**` (the Vite dev server); the trailing `/**` allows the hash route. Add the Vercel preview pattern only if previews need sign-in.

Under Authentication, Providers, Email:

- Enable email provider: on.
- Confirm email: leave on; the code and the link both confirm the address.
- OTP length: 6. The app accepts six to ten digits, so a different setting still works, but six is what the emails and the walkthrough describe.
- OTP expiry: 600 seconds. The app gives up on a code after ten minutes and shows the email form again, so a longer window buys nothing; a shorter one leaves less time for guessing at six digits. `supabase/config.toml` sets the same value for the local stack.

Under Authentication, Email templates, Magic Link:

- The template must contain `{{ .Token }}`, which is the code the drummer types. This is the primary path.
- Do the same to the **Confirm sign up** template: a brand-new address gets that template on its first sign-in instead of Magic Link, so without the token the first email carries only a link.
- It may keep `{{ .ConfirmationURL }}` as well. Tapping the link also signs in; the app completes it before the router runs.
- Plain wording. Something like: "Your Bar Line code is {{ .Token }}. Type it in the app, or tap this link: {{ .ConfirmationURL }}. It expires in ten minutes."
- The link only works on the device that asked for the code, and only within those ten minutes. A link opened anywhere else is left alone: no session is made, and the account screen says "That link was not requested on this device. Ask for a code here." This is what stops a crafted link from signing a drummer into someone else's account. The code has no such rule; it is typed on the device that asked for it by nature.

## Vercel: security headers

`apps/web/vercel.json` sets the response headers for every path: a Content-Security-Policy, Referrer-Policy, X-Content-Type-Options, X-Frame-Options, Permissions-Policy and Strict-Transport-Security. Vercel reads it because the project's root directory is `apps/web`; nothing to set in the dashboard.

The policy's `connect-src` names the Supabase project URL, `https://itqilhctuncgzyxoyrry.supabase.co`, and the Bar Line API, `https://api.barline.io`. Both are public (the first is the same value as `VITE_SUPABASE_URL`, the second the API's custom domain) and are fine to commit. If either ever moves, `connect-src` must change with it, or every sign-in, sync or chart write is blocked by the browser while the app itself still loads. The API origin here must match `VITE_BARLINE_API_URL` on the web project exactly, scheme and host; a mismatch shows as a blocked request in the browser console and charts that never leave the device.

## Row limits

Migration `0003_limits.sql` bounds what one row and one account may hold: chart ids and device ids of at most 64 characters, a loop of at most 256 bytes, a practice day of at most 86400 seconds and 10000 passes on a day between 2020 and tomorrow, and at most 2000 chart settings, 2000 favourites and 20000 practice days per account. Migration `0004_charts.sql` bounds the `charts` table the same way: a title of 1 to 120 characters, a chart document of at most 64 KB, and 200 charts per account, a soft-deleted chart keeping its slot until the owner removes it. The API holds the same 64 KB line before any work is done (`barline_api/limits.py`): a request body over 65536 bytes is answered 413 before it is parsed, whether the length is declared or the body is streamed, and a validation reply carries at most 50 issues with a count of the rest. A real account never meets any of these; a script with the public key does. The app pulls at most 1000 rows per table in one request and, if a table fills that, shows "Too much data to sync; contact support." rather than treating a part of the account as the whole. Support means: look at the account in the dashboard and delete the rows a script put there.

## Supabase: custom SMTP through Resend

The built-in mailer is for development only. Under Project settings, Authentication, SMTP settings, turn on custom SMTP and fill in:

- Sender email: `sign-in@mail.barline.io`. The sending subdomain `mail.barline.io` is verified in Resend on its own, so the root domain's reputation stays separate; add the DKIM, SPF and MX records Resend shows, plus a `_dmarc.barline.io` TXT record starting at `p=none`.
- Sender name: Bar Line.
- Host: `smtp.resend.com`
- Port: `465` (or `587`)
- Username: `resend`
- Password: the Resend API key.

Before inviting testers, check that the domain has SPF, DKIM and DMARC set as Resend shows them, and raise the Supabase email rate limit from the default if a class of students will sign in on the same day.

## Apply the migration to the hosted project

From the repo root, with the Supabase CLI installed and logged in:

1. `supabase link --project-ref <project-ref>` once; it asks for the database password, which stays in the CLI's keychain.
2. `supabase db push` to apply every file in `supabase/migrations` that the hosted project has not seen.
3. `supabase db push --dry-run` first if you want to see what will run.

The dashboard stays read-only for schema changes; anything new is a checked-in migration.

If a migration was pasted into the SQL editor by hand instead (the first one was, before the CLI was set up), tell the CLI once so `db push` does not try to run it again:

    supabase migration repair --status applied 0001

Migration `0002_practice_days_last_chart.sql` goes with the slice 4 build, and the order matters:

1. Apply 0002 to the hosted project first: `supabase db push`, or paste the file into the SQL editor and then `supabase migration repair --status applied 0002`. It drops the unused `practice_sessions` table and the `last_chart_id` column, and creates `practice_days` (one row per user, chart, day and device) and `last_chart`. It touches no data because none exists yet.
2. Only then deploy the app build that contains slice 4. That build reads and writes `practice_days` and `last_chart` as soon as someone signs in.

If the build goes live before the migration, a signed-in device's sync shows an error and retries with backoff until the tables exist; nothing is lost, the queue waits on the device. Playback and everything signed out are unaffected either way. Do not deploy the build and then leave the migration for later.

Migration `0003_limits.sql` goes with the security review build. It adds check constraints and the row cap trigger and touches no data: every stored row already sits inside the bounds. Apply it the same way:

1. `supabase db push`, or paste the file into the SQL editor and then `supabase migration repair --status applied 0003`.
2. Deploy the build. The order matters less here than for 0002, since the app works against either schema; applying first is still the habit to keep.

Migration `0004_charts.sql` creates the `charts` table for private charts (M3-1). It touches no existing table. Apply it before the API project above goes live, the same way:

1. `supabase db push`, or paste the file into the SQL editor and then `supabase migration repair --status applied 0004`.
2. Deploy the API project. Until the table exists a chart write answers 502 and the device keeps the chart and retries.
3. Only then set `VITE_BARLINE_API_URL` in the web project (with the M3-3 build).

The table grants insert and update to `service_role` only. The hosted project already has that role; nothing to create in the dashboard.

Migration `0005_practice_without_play.sql` goes with the 1.1 build that carries I practiced this today and the practice timer (M3-19, M3-49). It lets a `practice_days` row carry no tempo while it has no passes and adds `logged`, the hand mark; it touches no data, since every existing row has passes and all three tempos. Apply it before that build is deployed: the build sends `logged` and null tempos, and a column PostgREST does not know is a 400, which the sync queue treats as a permanent refusal and drops.

1. `supabase db push`, or paste the file into the SQL editor and then `supabase migration repair --status applied 0005`.
2. Then deploy the web build.

Migration `0006_photo_calls.sql` creates the table photo import counts a day's readings in (M3-121.6). It touches no existing table. Apply it before the API build that carries the daily caps, because the route reads the tally before it calls the model and a table PostgREST does not know is an error the route treats as a refusal: without the table, photo import answers "Bar Line could not check today's readings just now" and spends nothing.

1. `supabase db push`, or paste the file into the SQL editor and then `supabase migration repair --status applied 0006`.
2. Then deploy the API project.

Nothing in the table is the drummer's to see, so it grants `authenticated` nothing at all; the rows go with the account when it is deleted, by the same cascade as everything else.

Migration `0007_entitlements.sql` creates the one-row-per-account table that says whether an account pays to write (M3-52.1). It touches no existing table and changes nothing a drummer can do: in 2.0 the flag shows one sentence on the account screen and enforces no number.

1. `supabase db push`, or paste the file into the SQL editor and then `supabase migration repair --status applied 0007`.
2. Then deploy the API project.

No row means free, so nothing is written when somebody signs up. To flag an account by hand while there is no checkout, run this in the SQL editor with the account's auth user id in place of the placeholder, never an address:

```sql
insert into public.entitlements (user_id, paid, source)
values ('00000000-0000-0000-0000-000000000000', true, 'manual')
on conflict (user_id) do update set paid = excluded.paid, source = excluded.source, updated_at = now();
```

Set `paid` to `false` by the same statement to take it away. `source` is `manual` for a statement you run and `provider` for anything the billing webhook causes, once there is one.

## Phone walkthrough

Test the whole path from the home-screen app, not a desktop browser, because that is where the code path matters.

1. Open the production site on the phone, add it to the home screen, and open it from there. The library should show the person icon top right.
2. Tap the icon, type your email, tap Send code. The screen should read "Check your email" with your address, and the app behind it should still play charts.
3. Open the mail app, read the six digits, switch back to Bar Line and type them. The screen should read "Signed in" with "Synced just now" a moment later.
4. Set a loop and a tempo on a chart, then open the same account on a laptop. The Continue card should offer that chart with the same loop and tempo.
5. On the phone, go to Account, type delete and tap Delete account. You should land on the sign-in form with the note that the settings on this device stay. The laptop keeps its session until its token expires (an hour by default); the first sync after that cannot renew it, and the laptop shows the sign-in form with a note that it was signed out. Its local settings stay.
6. Sign out, tap Send code and then Send again straight away: the button reads "Send again (59)" and counts down for a minute before it works again.

If step 3 fails, tap the link in the email instead, on the same phone. It should open the library signed in. An expired link opens the account screen with "That link has expired. Ask for a new code." A link opened on another device opens the account screen with "That link was not requested on this device. Ask for a code here." If the link fails without either note, check the Redirect URLs list first; it is the usual cause.


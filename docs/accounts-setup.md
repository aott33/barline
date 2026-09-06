# Accounts setup checklist

What the owner does once so that sign-in works on the hosted app. Everything here is dashboard or CLI work; no value below is ever committed. The migration itself lives in `supabase/migrations`, and the app behaves as if there were no account layer whenever the two `VITE_` variables are missing.

## Vercel

Set these in the Vercel project for both Production and Preview. Names only; the values come from the Supabase project's API settings.

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

Nothing else. The secret key, the database password and the SMTP credentials never go into Vercel because everything there ends up in the browser bundle.

## Supabase: Authentication

Under Authentication, URL configuration:

- Site URL: the production origin, `https://barline.io`. The Vercel address keeps working as a fallback but is not the Site URL.
- Redirect URLs: `https://barline.io/**`, `https://www.barline.io/**` and `http://localhost:5173/**` (the Vite dev server); the trailing `/**` allows the hash route. Add the Vercel preview pattern only if previews need sign-in.

Under Authentication, Providers, Email:

- Enable email provider: on.
- Confirm email: leave on; the code and the link both confirm the address.
- OTP length: 6. The app accepts six to ten digits, so a different setting still works, but six is what the emails and the walkthrough describe.
- OTP expiry: the default is fine; one hour is plenty for a code typed at the kit.

Under Authentication, Email templates, Magic Link:

- The template must contain `{{ .Token }}`, which is the code the drummer types. This is the primary path.
- Do the same to the **Confirm sign up** template: a brand-new address gets that template on its first sign-in instead of Magic Link, so without the token the first email carries only a link.
- It may keep `{{ .ConfirmationURL }}` as well. Tapping the link also signs in; the app completes it before the router runs.
- Plain wording. Something like: "Your Barline code is {{ .Token }}. Type it in the app, or tap this link: {{ .ConfirmationURL }}. It expires in an hour."

## Supabase: custom SMTP through Resend

The built-in mailer is for development only. Under Project settings, Authentication, SMTP settings, turn on custom SMTP and fill in:

- Sender email: `sign-in@mail.barline.io`. The sending subdomain `mail.barline.io` is verified in Resend on its own, so the root domain's reputation stays separate; add the DKIM, SPF and MX records Resend shows, plus a `_dmarc.barline.io` TXT record starting at `p=none`.
- Sender name: Barline.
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

## Phone walkthrough

Test the whole path from the home-screen app, not a desktop browser, because that is where the code path matters.

1. Open the production site on the phone, add it to the home screen, and open it from there. The library should show the person icon top right.
2. Tap the icon, type your email, tap Send code. The screen should read "Check your email" with your address, and the app behind it should still play charts.
3. Open the mail app, read the six digits, switch back to Barline and type them. The screen should read "Signed in" with "Synced just now" a moment later.
4. Set a loop and a tempo on a chart, then open the same account on a laptop. The Continue card should offer that chart with the same loop and tempo.
5. On the phone, go to Account, type delete and tap Delete account. You should land on the sign-in form with the note that the settings on this device stay. The laptop keeps its session until its token expires (an hour by default); the first sync after that cannot renew it, and the laptop shows the sign-in form with a note that it was signed out. Its local settings stay.

If step 3 fails, tap the link in the email instead. It should open the library signed in. An expired link opens the account screen with "That link has expired. Ask for a new code." If the link fails without that note, check the Redirect URLs list first; it is the usual cause.

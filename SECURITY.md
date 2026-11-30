# Security

## Reporting a vulnerability

Please report security problems privately, not in a public issue or through the app's report screen, since both are public.

Use GitHub's private reporting: the **Security** tab of this repository, then **Report a vulnerability**. Include what you found, how to reproduce it and what an attacker could do with it. You will get a reply within a week.

## What is in scope

- The web app under `apps/web`, including what it stores on the device and what it syncs.
- The API under `services/api`, including chart validation, token checks and the report endpoint.
- The database rules under `supabase/migrations`: one account reading or changing another account's rows is the most serious kind of bug here.

Out of scope: rate limits on the public deployment, missing headers with no demonstrated impact, and anything that needs access to the owner's accounts.

## Secrets

No secrets belong in this repository. If you find something that looks like a live key or token, report it privately as above.

# Agent instructions — HOT OR NOT · RMKEC

## Push after every change

This repository is the source of truth and the owner expects it to stay current.

**After completing any change, commit and push it:**

```sh
git add -A
git commit -m "<what changed and why>"
git push origin main
```

- Remote: `https://github.com/harsh-spec-del/hot-or-not-rmk.git`, branch `main`.
- Do not leave finished work uncommitted. If a task spans several steps, push at
  each stable point rather than one giant commit at the end.
- Write commit messages that explain the *why*, not just the file names.

## Never commit secrets

`.env.local` is gitignored and holds the real Supabase URL, anon key and the
Postgres connection string. Never stage it, never echo its password, never copy
it into `.env.example`. `.env.example` is placeholders only.

## Architecture in one paragraph

The site is a **static Next.js export** (`output: "export"`) served by Firebase
Hosting on the Spark plan. Firebase serves files only. All auth, data and photos
come from **Supabase** (Postgres + GoTrue + Storage) called directly from the
browser with the public anon key. There is no server and no service-role key
anywhere, so **every authorization decision must live in the database**: RLS
policies plus `SECURITY DEFINER` RPCs that re-derive identity from the JWT.

## Rules that matter

- Never add a service-role key or any secret to the client bundle.
- Never weaken RLS. Roles are permanent and enforced by a database trigger.
- Girls are anonymous to every student, and to each other. The one exception is
  the admin vault: `admin_dashboard()` returns judge emails because vote
  manipulation has to be traceable. Keep that exposure inside that single
  `SECURITY DEFINER` function behind `admin_require()`; never add an email to
  `profiles` RLS, a public view, or any student-facing RPC.
- A student's role is decided by the college roster, not by the UI toggle.
  `tr_profiles_roster_gender` must stay in front of every profile insert. The
  roster data lives only in `supabase/roster.local.json` (gitignored: real
  student data, public repo). Load it with `npm run db:roster`.
- Student signups are locked to `25cs000`–`25cs314@rmkec.ac.in` for this launch.
  The range lives in two places on purpose: `validateRmkecEmail()` for instant
  feedback and the `check_rmkec_email_domain()` trigger for the real gate. Change
  both, plus a new migration, when the batch changes. Direct SQL as `postgres`
  is exempt so the admin bootstrap and audit fixtures still work.
- Photo visibility is decided in the database, never in the UI.
- The arena must never render blank: every data path needs an explicit
  EMPTY / ERROR state.
- A SQL subquery inside an RLS policy runs as the *caller*. If it reads a table
  the caller cannot see, the policy silently fails. Use a `SECURITY DEFINER`
  helper instead (see `public.is_public_candidate_photo`).

## Local commands

- `npm start` — dependency-free preview of `out/`. Use this instead of
  `next dev` (the project lives on OneDrive, where dev mode is unreliable).
- `npm run db:setup` — apply migrations + storage policies to `DATABASE_URL`.
- `npm run db:storage` — re-apply only the bucket and storage policies.
- `npm test` — offline acceptance tests.
- `npm run test:live` — public-key leak audit against the live project.
- `npm run test:e2e-db` — full end-to-end audit. **Destructive**: it deletes the
  reserved admin address and asserts an empty database. It refuses to run
  against a populated database unless `FORCE_E2E=1`.
- `npm run deploy` — build + `firebase deploy --only hosting`.

## Environment notes

- PowerShell mangles non-ASCII and nested quotes in inline `node -e`. Write a
  script file instead.
- Supabase free projects pause after 7 days idle. `.github/workflows/keepalive.yml`
  pings the project; it needs `SUPABASE_URL` and `SUPABASE_ANON_KEY` repo secrets.

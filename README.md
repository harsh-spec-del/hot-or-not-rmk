# HOT OR NOT · RMKEC (Facemash Campus Web App)

> **"Two candidates enter. One gets tapped. The Elo engine decides campus royalty."**

A high-scale, zero-budget Facemash/Hot-or-Not progressive web application built exclusively for the students of **R.M.K. Engineering College (`@rmkec.ac.in`)**.

Boys are candidates; girls are anonymous judges; an Elo ranking engine powers campus leaderboards with strict privacy guarantees, anti-abuse mechanisms, and a retro Tamil cinema / arcade sticker aesthetic.

---

## 1. THE NON-NEGOTIABLE ARCHITECTURE & RULES

1. **`@rmkec.ac.in` Domain Enforcement:**
   - Enforced at **UI level** (real-time regex validation), **Server API level** (auth callbacks and server actions), and **Database level** (PostgreSQL `BEFORE INSERT OR UPDATE` trigger on `auth.users` that raises an exception if the email domain is not exactly `rmkec.ac.in`).
   - Emails are canonicalized (`trim().toLowerCase()`).
   - Any local part containing `+` (e.g. `user+alias@rmkec.ac.in`) is strictly rejected to prevent multi-accounting.
   - **Cohort lock for this launch:** only `25cs000@rmkec.ac.in` through `25cs310@rmkec.ac.in` may register. The trigger rejects anything else — `25cs311`, `25cs999`, `24cs001`, `25cs01` — with `Don't fuck around: only 25CS000-25CS310 @rmkec.ac.in accounts are allowed.` Migrations and the admin bootstrap connect as `postgres` and skip the range check; real signups arrive as `supabase_auth_admin` and never do. Changing the block later means a new migration, not an edit to the old one.
2. **Single Account Across Roles:**
   - Enforced with a `UNIQUE` index on `profiles.email_canonical`.
   - A college email can never hold more than one account across both roles.
3. **Role Immutability:**
   - Role (`boy` | `girl`) is selected once at first registration and is **PERMANENT**.
   - Enforced by a PostgreSQL database trigger (`tr_profiles_role_immutable`) on `profiles`. Only the designated super-admin can reset a role.
4. **Candidates (Boys):**
   - Candidates only. They can never vote, duel, or inspect girl profiles.
   - Profile includes: Stage Name (goofy-name suggester + profanity filter), Year (1-4), Department, Section (A-F), and 1 auto-moderated photo.
   - Dashboard provides: Rank, HEAT score (`Elo - 700`), win rate %, "picked X times today" counter, rank-movement banner, pause/hide toggle, and a client-side canvas share card generator.
5. **Judges (Girls):**
   - Anonymous judges only. They can never upload photos or appear in duels.
   - **Anonymity scope:** Boys, and judges themselves, cannot `SELECT` from `voters`, `votes`, or `duels_issued`; RLS and database grants revoke access. Boys never see who voted or girl aliases. The single exception is the admin vault: `admin_dashboard()` returns judge emails to the reserved admin address only, because vote manipulation cannot be investigated otherwise. Any other caller — including a judge holding a valid session — is rejected by `admin_require()`.
   - Energy system: **50 votes per round**. Reaching 0 triggers a 12-hour cooldown with a live countdown display.
   - No repeat pairs: A girl never sees the same pair twice in either order (`UNIQUE(voter_id, least(a,b), greatest(a,b))`).
6. **Elo Engine & Anti-Manipulation:**
   - Base Elo: 1200. Displayed HEAT: `elo - 700` (new candidates start at 500 HEAT).
   - Dynamic K-factor: `K=48` (first 15 placement duels), `K=32` (until 50 duels), `K=20` (seasoned).
   - Minimum 600ms latency check rejects bot click-farms.
   - Weight decay: Extra votes by the same girl involving the same boy decay by $0.7^{\text{prior\_votes}}$ down to a floor of 0.2.
   - Deadlock-free atomic transactions: Row-level locks acquired in deterministic ascending order of candidate IDs (`SELECT FOR UPDATE WHERE id IN (least, greatest)`).

---

## 2. STRICT VISUAL DESIGN SYSTEM (Zero AI-Slop)

The design is a high-energy collage blending **Tamil cinema poster hoardings, vintage arcade cabinets, tabloid newspaper front pages, and brass-and-tinsel awards nights**.

### Palette (Strictly Enforced: ZERO Purple, Blue, or Orange)
- **Background:** Cream "Kolam Chalk" (`#F4EFE6`)
- **Borders, Ink, Hard Shadows:** Deep Ink Black (`#14110F`)
- **Primary Brand / Action:** Chilli Red (`#E4262B`)
- **Secondary / Nature / Energy:** Curry-Leaf Green (`#1F6F4A`)
- **Accent / Voltage / Winner:** Lime-Zap (`#C8F169`)

### Typography
- **Display:** *Bagel Fat One*
- **Body:** *Familjen Grotesk*
- **Handwritten Stickers:** *Caveat Brush*

---

## 3. FREE-TIER STACK & CAPACITY BUDGET (5,000 ACCOUNTS)

The site is a **static export** (`output: "export"`): `next build` emits plain HTML/CSS/JS into `out/`, and Firebase Hosting serves those files. There is no Node server anywhere, so there is nothing to keep warm and nothing to pay for.

| Component | Provider / Tier | Usage / 5k Students | Limit / Quota | Headroom |
|---|---|---|---|---|
| **Web Frontend** | Firebase Hosting (Spark, $0) | ~50k requests/mo | 10 GB/month transfer | ~100% Free |
| **Database** | Supabase Postgres Free ($0) | ~45 MB database storage | 500 MB quota | > 10x headroom |
| **Storage** | Supabase Storage Free ($0) | 5,000 boys x 70 KB = ~350 MB | 1 GB quota | > 2.8x headroom |
| **Auth** | Supabase Auth (Email + password) | ~4,500 active students | 50,000 MAU free | > 11x headroom |
| **Keep-Alive** | GitHub Actions cron (every 3 days) | 10 pings/month | Free on public repos | Never pauses |

### Why there is no server-side key in this project
There is **no service-role key and no `SUPABASE_SERVICE_ROLE_KEY`** in the codebase. Every privileged operation is a `SECURITY DEFINER` RPC that re-proves `auth.uid()` / `is_admin()` on every call, and photos live in a **private** bucket reached only through short-lived signed URLs. That is what makes a fully static, `$0` deploy safe.

If storage ever outgrows the 1 GB free quota, the fix is to point `PHOTO_BUCKET` at a second Supabase project or move the `candidates/` prefix to another bucket — the storage access in the app is confined to a single helper (`signPhotos`) in `lib/api.ts`.

---

## 4. ENVIRONMENT SETUP & LOCAL EXECUTION

### 1. Prerequisites
- Node.js v20+ or v24+
- npm or pnpm

### 2. Environment Variables (`.env.local`)

Copy `.env.example` to `.env.local` and fill in the values:

```env
# Supabase (Free Tier) - Settings -> API
NEXT_PUBLIC_SUPABASE_URL=https://YOUR-PROJECT-REF.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJhbGciOi...

# Firebase (Analytics ONLY - Firebase is not the backend, Supabase is).
# Firebase console -> Project settings -> General -> Your apps -> SDK setup.
NEXT_PUBLIC_FIREBASE_API_KEY=
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=your-project-id.firebaseapp.com
NEXT_PUBLIC_FIREBASE_PROJECT_ID=
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=your-project-id.firebasestorage.app
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=
NEXT_PUBLIC_FIREBASE_APP_ID=
NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID=G-XXXXXXXXXX

# Direct Postgres URI for the migration scripts only (never shipped to the browser)
DATABASE_URL=postgresql://postgres.PROJECTREF:PASSWORD@aws-0-REGION.pooler.supabase.com:5432/postgres
```

Every `NEXT_PUBLIC_*` value is inlined into the static bundle at build time, so run `npm run build` *after* creating `.env.local`. The Supabase anon key is public by design; RLS is the security boundary. The Firebase values only feed Analytics (`lib/firebase.ts`); Auth, Firestore, and Storage are never imported, so they never reach the browser bundle.

There is deliberately no `AUTH_MODE`, no `ADMIN_EMAIL` and no `CRON_SECRET` in the client. The admin address lives in the `app_config` table, and the keep-alive cron authenticates with the public anon key against a read-only RPC.

### 3. Installation & Run
```bash
# Install dependencies
npm install

# Build production bundle
npm run build

# Start local server
npm run start
# Or development mode:
npm run dev
```

---

## 5. DATABASE MIGRATIONS & SETUP

Everything is scripted — you do not paste SQL by hand:

```bash
# 1. Create .env.local with DATABASE_URL (see section 4)
# 2. Apply all 5 migrations, then the storage bucket + RLS policies
npm run db:setup
```

`db:setup` = `db:migrate` + `db:storage`, which together:

1. `supabase/migrations/20261004000001_initial_schema.sql` — tables, constraints, indexes
2. `supabase/migrations/20261004000002_triggers_and_security.sql` — domain check, role lock, auto-hide, RLS
3. `supabase/migrations/20261004000003_rpcs.sql` — `next_duel`, `cast_vote`, `get_leaderboard`, `get_hall_of_fame`, `get_my_stats`
4. `supabase/migrations/20261004000004_admin_and_voting_fix.sql` — admin RPC suite, audit log, kill switch
5. `supabase/migrations/20261004000005_ui_contract_alignment.sql` — server/UI contract alignment (empty-campus reasons, unified activity feed, real storage figures)
6. `supabase/storage-policies.sql` — private `candidate-photos` bucket + 4 object policies

Re-running is safe: migrations are tracked in `_applied_migrations`, the bucket insert is `ON CONFLICT DO NOTHING`, and every policy is `DROP`ped before it is recreated. To force one migration to run again:

```bash
node scripts/reapply-migration.mjs 20261004000005_ui_contract_alignment.sql
npm run db:migrate
```

The campus **boots empty on purpose** — there is no seed data and no sample login. The only identity that exists before real students sign up is the admin vault.

---

## 6. AUTOMATED ACCEPTANCE TESTS & LOAD BENCHMARKS

Three suites, in increasing order of how much they touch:

```bash
# 1. 14 offline acceptance rules (no network, no database)
npm test

# 2. External audit: RLS leak check + public read models against the live project
npm run test:live

# 3. End-to-end audit: real signups, real duels, real admin actions, then cleanup
npm run test:e2e-db

# Everything at once
npm run test:all
```

Expected output:

```
ACCEPTANCE TESTS RESULT: 14 / 14 PASSED
EXTERNAL AUDIT CLEAN
END-TO-END AUDIT CLEAN
```

Suites 2 and 3 write real rows and then delete them, so they always finish with the database back to zero. If suite 2 reports that per-user isolation checks were `[SKIP]`, Supabase **Confirm email** is still switched on (Dashboard → Authentication → Providers → Email → *Confirm email* = **OFF**) and signup returns no session.

---

## 7. HONEST AUTO-MODERATION & RESIDUAL RISK NOTICE

Our client-side moderation pipeline includes:
- Face detection: Exactly 1 face, confidence >= 0.9, face width >= 25% of frame, frontal alignment.
- Facial landmark heuristics checking for sunglasses, masks, and hands covering the face.
- Laplacian variance blur detection (rejects blurry photos).
- Minimum 480px short-side resolution.
- Canvas re-encoding to WebP <= 70 KB stripping all EXIF metadata.

**Residual Risk Disclosure:**
Client-side checks can be bypassed by malicious actors sending raw API requests. To guarantee safety:
1. Candidate photos default to `photo_status = 'pending'`.
2. The `candidate-photos` bucket itself rejects anything but `image/webp` / `image/jpeg` and caps uploads at **2 MB**, while the client pipeline targets WebP <= 70 KB.
3. **3-Strike Safety Net:** Any photo receiving 3 distinct reports is **automatically hidden** campus-wide pending admin review.
4. The admin moderation queue (`/admin`) allows 1-click photo bans and permanent candidate removals.

---

## 8. ASSUMPTIONS & DESIGN DECISIONS

1. **Authentication is email + password only.** There is no OAuth provider and no `AUTH_MODE` flag: Supabase Auth issues a session for `*@rmkec.ac.in`, and the database trigger enforces the domain plus role immutability regardless of how the session was minted. Sign-up uses Supabase's built-in email flow, so **Confirm email should be OFF** for a campus rollout — otherwise students get a verification link first and land on a "signed out" page.
2. **Leaderboard Rookie Status:** A boy enters the public Top 50 leaderboard as soon as he has completed at least one duel. The board stays empty on a fresh campus until the first vote, which is the intended launch behaviour.
3. **Kindness Rule Threshold:** Exact rank positions are displayed only for ranks 1 through 50. For ranks below 50, candidates see a respectful percentile tier (e.g. "Top 35%"), ensuring a supportive campus vibe.
4. **Web Audio Synthesizer:** Sound effects are generated client-side using pure Web Audio API sine/square waveforms, requiring zero external audio downloads, zero latency, and remaining default OFF with a persistent toggle.
5. **Admin can see judge emails — nobody else can.** The owner needs to trace vote manipulation to an account, so `admin_dashboard()` returns each judge's email, join time, last activity and vote counts, and `recent_votes` carries `voter_id`. The exposure is deliberately narrow: `profiles` RLS is unchanged, so a judge still cannot read another judge's row, and `admin_require()` raises `Permission Denied` for every caller that is not `admin@rmkec.ac.in`. The vault also gained a BAN / REINSTATE action (`admin_set_profile_banned`) so a suspicious account can be suspended by opaque id without further identity lookup.

---

## 9. DEPLOYING TO FIREBASE HOSTING (FREE / SPARK)

`next.config.mjs` sets `output: "export"`, so `npm run build` writes a plain static site into `out/`. Firebase Hosting serves those files; Supabase serves everything dynamic. **No Blaze plan and no credit card.**

### One-time setup

```bash
# 1. Log in and create a project (Spark / free)
npx -y firebase-tools login
npx -y firebase-tools projects:create hot-or-not-rmk --name "HOT OR NOT RMKEC"

# `.firebaserc` is already committed and targets `hot-or-not-rmk`, so no
# `firebase use` is needed. If you named the project something else, rebind:
#   npx -y firebase-tools use <your-project-id>

# 2. Build and preview locally first
npm run build
npm run start                                        # http://localhost:3000

# 3. Deploy
npm run deploy                                       # = build + firebase deploy --only hosting
```

`firebase.json` already carries the security headers (`nosniff`, `DENY` framing, referrer policy, HSTS, permissions policy) and the cache rules (immutable `/_next/static`, `no-cache` on HTML/RSC payloads) that `headers()` used to set - `headers()` is ignored by `next build` when `output: "export"` is on, so it lives there now.

`firebase.json` also declares a `predeploy` hook (`scripts/verify-build.mjs`) that refuses to upload unless `out/` is this app: it checks for `index.html`, `404.html` and the app's routes, and rejects a foreign export. It exists because the site was once overwritten by another project's build, which replaced `index.html` and made every route return Firebase's default "Page Not Found". Deploy only from this directory, and never point another project's `firebase deploy` at `hot-or-not-rmk`.

### Keep-alive (so Supabase never auto-pauses the free project)

`.github/workflows/keepalive.yml` runs every 3 days and executes one read-only RPC against PostgREST. Add two repository secrets:

| Secret | Value |
|---|---|
| `SUPABASE_URL` | `https://YOUR-PROJECT-REF.supabase.co` |
| `SUPABASE_ANON_KEY` | the public/anon key |

### First-run checklist

1. Supabase > Authentication > Providers > Email > **Confirm email: OFF** (otherwise signup returns no session).
2. `npm run db:setup` - migrations + private photo bucket + storage policies.
3. `npm run test:all` - all three suites must be clean.
4. Sign up the single admin account `admin@rmkec.ac.in`, then open `/admin/login`.
5. Every other signup creates a student; the campus starts empty by design.

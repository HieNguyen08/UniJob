# Open security holes (fix in sub-project B)

Firestore/Storage holes found while building the agent pipeline. Fix them in sub-project B, server-side where the rules say so (Cloud Functions / Admin SDK).

## Pinned by `it.fails('KNOWN HOLE …')` in `unijob-web/tests/rules/firestore.rules.test.ts`

None open.

When you fix one, turn its `it.fails` into a normal `it` **and** add a sanity `assertSucceeds` for the allowed case in the same setup, so a broken fixture (which also makes the call fail) cannot make the test pass.

## Not yet pinned by tests

Add a failing (`it.fails('KNOWN HOLE …')`) test for each before fixing it.

- **Private data in profiles that are not migrated yet** — email, phone, student id and bookmarks now live in `userPrivate/{uid}` (owner only), and clients can no longer write them to `users/{uid}`. Until `scripts/migrate-private-profiles.mjs --apply` has run, every member can still read the old values left in `users/{uid}` through the API (the UI drops them). Editing a profile does not remove them; only the script does. A `REVIEW ... unusable value, left in users` line means that value is still exposed: fix or delete it by hand. Anything copied before the migration stays leaked. Remove this item only after a dry-run that plans nothing and every `REVIEW` profile has been handled by hand; until then the exposure is not closed.
- **workHistory read** — every signed-in user can read every `workHistory` doc (the collaboration graph, which de-anonymises anonymous posters). Not covered by the `userPrivate` split.
- **Download URLs are bearer links** — Storage `get` needs sign-in, but a `getDownloadURL` link (with its token) works for anyone who has it, and `jobs.attachments` stores those links, readable by every signed-in user. Acceptable for job attachments; revisit before storing private files (CVs, IDs).
- **Storage quota / abuse** — a poster can upload up to 10 MB files repeatedly under any open job of their own (the rules bound size, type and name, not count or total volume), and each file stays reachable through its bearer download URL. Needs a server sweep of orphan or excess files, App Check enforcement on Storage and a billing budget alert.
- **Orphan attachments** — `onJobDeleted` deletes a job's files when the job document is deleted. Still orphaned: files left while the job still exists (the job doc update fails after upload, or the 10-file cap trips), files of jobs deleted before that function was deployed, and an upload that finishes just after the cleanup ran. Needs a scheduled sweep.
- **Legacy job docs without an `applicants` field** — non-poster applies are rejected (the jobs rule errors on a missing field). Needs a data check/migration before deploy.
- **Legacy applications with random ids** — cannot be assigned (the jobs rule looks up `applications/{jobId}_{uid}`). Migrate them to `{jobId}_{uid}` ids before deploy.
- **What the verified name relies on** — name and photo come from the HCMUT Google Workspace entry of the account, so they are only as trustworthy as that Workspace's settings: if it lets students edit their own Google name or photo, they can still choose what UniJob shows. Without a usable Google name, the profile shows the local part of the HCMUT email (a `+tag` removed). That publishes the local part, and with it the full address, to every member.
- **Names stored before the server-verified name** — `users.displayName` / `photoURL` are now written only by the server, from the Google provider record (`onUserWritten`), and job posters and applicants must match them. Until the migration below has run, a profile renamed under the old rules keeps its forged name, and new jobs and applications copy it. `jobs.postedByName` / `postedByPhoto` and `applications.applicantName` / `applicantPhoto` written earlier are never corrected, not even by the migration: review them for forged names. Profiles without a verified HCMUT account are listed as `REVIEW` and keep their name. A later name change in the Google directory is not copied until the script runs again.
- **Auth still creates accounts for any Google user** — Firestore and Storage rules deny everyone but a verified `@hcmut.edu.vn` account, and the client signs others out at once, but an Auth record is still created. A `beforeUserCreated` blocking function was decided against (it needs an Identity Platform upgrade); clean up stray Auth accounts by hand if they pile up.
- **Escrow triggers do not check HCMUT membership** — `onJobEscrow` holds and releases for any poster/payee uid; the triggers rely on the rules (only verified HCMUT accounts can post, apply or accept). Jobs and applications of non-HCMUT accounts from before those rules still go through; review them before deploying.
- **No dispute resolution path** — a `disputed` escrow stays frozen: nothing (admin callable or otherwise) moves it to `released` or `refunded` yet.
- **Legacy jobs with a non-HCMUT member** — `confirmCompletion` and `cancelJob` use `requireVerifiedMember`, so an old in-progress job with a non-HCMUT poster or worker can never complete, and that person cannot cancel it. New ones cannot appear once the rules are live; list and close the existing ones by hand.
- **Pre-deploy audit of `source: 'server'` payments** — before the slice 4 functions deploy, list and delete every `payments` doc with `source == 'server'` (clients could forge them under the old rules; the 4b rules close this).
- **maxJobLimit is not maintained** — locked at 2 for every user since slice 6 and not enforced anywhere (`canAcceptMoreJobs` has no caller). Decide server-side limits with the gamification spec.
- **Server profile stubs** — when a rating or cancel touches a user without a `users` doc, 6a writes a server stub (`uid` + server fields). The client sign-in skips creating a profile when the doc exists, so that user's first-sign-in payload is never written. Resolved in slice 6b review: 6a marks stubs `stub: true` and `signInWithGoogle` completes them once (rules `stubCompletionOk`).
- **Legacy ratings on old completed jobs** — ratings created for jobs the client completed under the old rules (no server work history) stay in `ratings`, and since 6b the rules refuse new ones. The server aggregate counts only canonical, de-duplicated ratings; review the ratings the backfill excludes (see its output) before deleting or keeping them.

## Before the first money/reputation callable

- `requireVerifiedMember` (`functions/src/lib/auth.ts`, slice 4a): verified `@hcmut.edu.vn` email, not anonymous. Used by `disputePayment`; use it for every money/reputation callable.
- App Check is **not** enforced on `disputePayment` (decided in slice 4a: the web client has no App Check and the escrow is a ledger record only). It must be enabled (client + `enforceAppCheck: true`) before any real payment provider integration.
- Notification ids: server notifications are written to `notifications/{type}_{sourceId}` with `source: 'server'`. Clients cannot create notifications since slice 3; `writeNotification` still replaces a legacy client document at the same id that lacks `source: 'server'`.

## Before deploying these rules

**Private profiles and verified names.** Order, in one window: (1) `firebase deploy --only functions` (adds `onUserWritten`; without it new members would stay nameless under the new rules), (2) `firebase deploy --only firestore:rules,hosting` together, (3) the migration:

```
cd unijob-web
node scripts/migrate-private-profiles.mjs           # dry-run: review the name changes, NOTE and REVIEW lines
node scripts/migrate-private-profiles.mjs --apply
node scripts/migrate-private-profiles.mjs           # must plan nothing: "profiles to change=0"
```

The script was rehearsed on the Firestore and Auth emulators with 235 fake profiles (the dry-run wrote nothing, `--apply` moved everything, the second dry-run planned nothing). It has never run on real data, so review the first dry-run closely. `REVIEW` profiles are not fixed by `--apply`: handle each one by hand before counting the exposure as closed.

Not before step 2: the old web app reads and writes these fields in `users/{uid}`, so migrating first would show empty values and let it store them there again. Between (2) and (3) owners see their old values (the app falls back to them) and the exposure described above remains, so run (3) right away. Between (1) and (2) nothing breaks. Tabs still open on the old web app cannot save phone, student id, name or bookmarks, or complete a first sign-in, until reloaded.

**Verified HCMUT membership and poster identity.** Deploy the functions first, then rules and hosting together (`firebase deploy --only firestore:rules,storage,hosting`). With the new rules but old hosting, posting fails for anyone whose cached profile name is stale and non-HCMUT users see unexplained permission errors. Existing non-HCMUT (or unverified) accounts lose all access the moment the rules are live: before deploying, list the Auth users without a verified `@hcmut.edu.vn` email together with their open or in-progress jobs, applications and held payments, and settle those by hand.

Run the data migration first, otherwise legacy data is locked out (random-id applications cannot be assigned; jobs missing `applicants` cannot be applied to):

```
cd unijob-web
node scripts/migrate-applications.mjs           # dry-run: prints the plan
node scripts/migrate-applications.mjs --apply   # re-keys applications to {jobId}_{uid}, backfills jobs.applicants
node scripts/migrate-applications.mjs --apply --force-with-report   # only after reviewing every CONFLICT / INVALID line
```

`--apply` refuses to run (exit code 1) while the plan has any CONFLICT or INVALID entry. Review and resolve them first; `--force-with-report` migrates everything else and leaves those docs untouched.

It needs `unijob-web/scripts/service-account.json` (gitignored, same as `seed.mjs`) and targets database `kirigitejkf8095h`. Review the dry-run output before `--apply`.

Run it in a maintenance window (no one applying or accepting). New deterministic docs are written with `create()`, so a doc that appears after the snapshot makes the batch fail instead of being overwritten; a failed batch means "re-run". Migrated docs are rebuilt from the `applications.create` allowlist (other keys dropped) and must pass the same field checks (`applicantName` ≤100, `applicantPhoto` `''` or `https://` ≤2048, `message` ≤1000, `createdAt` a Firestore Timestamp, `updatedAt` a Timestamp when present). Legacy docs that conflict with an existing deterministic doc, fail validation, were written by the job poster, or are `accepted` without being in the job's `assignedTo` are listed as CONFLICT / INVALID and left untouched for manual review. Already-canonical docs that fail validation (including the jobId/uid id checks), and docs whose id has the `{jobId}_{uid}` shape of an existing job without matching their own data, are listed as INVALID, never modified, not used for the `applicants` backfill, and block legacy docs from migrating onto that id. At most 200 uids are added to one job's `applicants`; the rest are listed as CONFLICT. The last line prints counts: migrated / conflicts / invalid / backfilled jobs.

**Legacy job completions.** Completions now live at `jobCompletions/{jobId}` (one per job) and `getJobCompletion` reads that id with a `get` (list is denied). Legacy completion docs with a random id are invisible to the client and can no longer be updated by it (the rules require `jobId == completionId`). Before deploying, either migrate each in-progress job's legacy completion to `jobCompletions/{jobId}` (keeping `workerConfirmed` / `posterConfirmed` / `status` / `completedAt`; if a job has several, keep the most advanced one and list the rest for review) or accept that those jobs restart the two-step confirmation. Completed jobs need no migration. `scripts/migrate-applications.mjs` does not handle completions yet. Since slice 5 the server (and `getJobCompletion`) treats any `jobCompletions` doc without `source: 'server'` and `serverVersion: 'completion-v1'` (and `jobId` equal to its id) as absent, including a legacy doc already at `jobCompletions/{jobId}`. The worker must report again ("Báo cáo hoàn thành"), which overwrites that doc; until then the poster sees the waiting state and cannot confirm. Random-id completions stay ignored. Review the jobs the poster marked `completed` directly under the old rules (no server completion, no work history, and the escrow trigger may not have matched what both parties agreed) before deploying.

**Legacy work history.** `workHistory` docs without `source: 'server'` and `serverVersion: 'completion-v1'` (random ids from before slice 5, or forged under the old create rule) are ignored by the client from now on (`getWorkHistory`, `haveWorkedTogether`, `getSmartMatchedWorkers`). They are never rewritten; delete them if you want a clean collection.

**Legacy payments.** Before slice 4 the client created payments with random ids (`addDoc`), and could release them itself. Since slice 4 the server only creates, releases and disputes `payments/{jobId}_{payeeId}`. Legacy random-id payments stay readable for payer and payee (`getPaymentForJob` falls back to `where('jobId')` + `where('payerId'|'payeeId')`), but they are never released, refunded or disputable server-side. Before deploying, list every `payments` doc whose id is not `{jobId}_{payeeId}` (and those created between the functions deploy and the hosting deploy, when old tabs could still create them) for manual review. A job may then have both a legacy and a server payment; the client shows the server one.

**Legacy reputation.** Before slice 6 owners could write any field of their own profile, so stored `ratingScore`, `totalRatings`, `activeJobCount` and `maxJobLimit` may be forged, and the rating trigger only recomputes a user on their next rating. The backfill below fixes the reputation fields and counters; review users whose stored values differ, and reset `maxJobLimit` to 2 if needed.

**Reputation backfill.** After the 6b rules are live, run `node scripts/recompute-reputation.mjs` (dry-run) in a quiet window (nobody rating, assigning or completing jobs), then `--apply`, then a second dry-run that must plan nothing. It fixes profile values forged under the old `users.update` rule and writes `jobCounters` markers for in-progress and completed jobs. It cannot recover cancel penalties lowered between the 6a and 6b deploys.

/**
 * UniJob — move email, phone, studentId and bookmarks from users/{uid} (readable by every member) to
 * userPrivate/{uid} (owner only), and correct displayName / photoURL from the Auth record.
 *
 *   node scripts/migrate-private-profiles.mjs            # dry-run (default): prints the plan only
 *   node scripts/migrate-private-profiles.mjs --apply    # performs it
 *
 * Run once after the functions, the rules and the hosting of this change are deployed (functions/README.md):
 * 1. A field is copied only when userPrivate/{uid} does not have it yet (the private value is newer), and is deleted
 *    from users/{uid} in the same transaction. The stored email is the one of the Auth record.
 * 2. A name or photo that differs from the verified Google account is replaced (same rule as onUserWritten).
 * 3. REVIEW lines are left untouched: a value the rules would refuse, or a profile without a verified HCMUT account.
 *
 * --apply reads every profile again inside its own transaction, so users may stay online. Safe to rerun; a second
 * dry-run must plan nothing. The output has no phone numbers, student ids or emails.
 *
 * Uses the Admin SDK with scripts/service-account.json (gitignored; same as seed.mjs).
 * Named database: kirigitejkf8095h. Never commit a service-account file.
 */
import { initializeApp, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { planPrivateProfile } from './migrate-private-profiles-plan.ts';
import { chunk } from './recompute-reputation-plan.ts';

const apply = process.argv.includes('--apply');

const SA_PATH = resolve(dirname(fileURLToPath(import.meta.url)), 'service-account.json');
if (!existsSync(SA_PATH)) {
  console.error('scripts/service-account.json không tìm thấy (xem hướng dẫn trong scripts/seed.mjs).');
  process.exit(1);
}
initializeApp({ credential: cert(JSON.parse(readFileSync(SA_PATH, 'utf8'))) });
const db = getFirestore('kirigitejkf8095h');
const auth = getAuth();

const [userSnap, privateSnap] = await Promise.all([db.collection('users').get(), db.collection('userPrivate').get()]);
const privateDocs = new Map(privateSnap.docs.map((d) => [d.id, d.data()]));
const accounts = new Map();
for (const part of chunk(userSnap.docs, 100)) {
  const { users } = await auth.getUsers(part.map((d) => ({ uid: d.id })));
  for (const record of users) accounts.set(record.uid, record);
}

const isEmpty = (plan) =>
  Object.keys(plan.setPrivate).length + plan.removeFromUser.length + Object.keys(plan.setPublic).length === 0;

console.log(`${apply ? 'APPLY' : 'DRY-RUN'}: ${userSnap.size} users, ${privateSnap.size} private docs, ${accounts.size} Auth accounts`);
const planned = [];
let review = 0;
for (const d of userSnap.docs) {
  const user = d.data();
  const plan = planPrivateProfile({ uid: d.id, user, privateDoc: privateDocs.get(d.id), account: accounts.get(d.id) ?? null });
  if (!isEmpty(plan)) planned.push(d.id);
  // Everything read from Firestore is untrusted: print it with JSON.stringify.
  const who = `users/${JSON.stringify(d.id)}`;
  if (plan.removeFromUser.length > 0) {
    console.log(`  ${who}: store [${Object.keys(plan.setPrivate).join(', ')}], remove [${plan.removeFromUser.join(', ')}]`);
  }
  for (const [field, value] of Object.entries(plan.setPublic)) {
    console.log(`  ${who}: ${field} ${JSON.stringify(user[field]) ?? '(none)'} -> ${JSON.stringify(value)}`);
  }
  for (const note of plan.notes) console.log(`  ${who}: NOTE ${note}`);
  for (const issue of plan.issues) console.log(`  ${who}: REVIEW ${issue}`);
  if (plan.issues.length > 0) review += 1;
}
console.log(`Summary: profiles to change=${planned.length} to review=${review}`);

if (!apply) {
  console.log('Dry-run only. Re-run with --apply to write.');
  process.exit(0);
}

let changed = 0;
for (const uid of planned) {
  const userRef = db.collection('users').doc(uid);
  const privateRef = db.collection('userPrivate').doc(uid);
  const wrote = await db.runTransaction(async (tx) => {
    const [user, priv] = await tx.getAll(userRef, privateRef);
    if (!user.exists) return false;
    const plan = planPrivateProfile({ uid, user: user.data(), privateDoc: priv.data(), account: accounts.get(uid) ?? null });
    if (isEmpty(plan)) return false;
    if (Object.keys(plan.setPrivate).length > 0) {
      tx.set(privateRef, { ...plan.setPrivate, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    }
    const removals = Object.fromEntries(plan.removeFromUser.map((field) => [field, FieldValue.delete()]));
    if (Object.keys(removals).length + Object.keys(plan.setPublic).length > 0) tx.update(userRef, { ...plan.setPublic, ...removals });
    return true;
  });
  if (wrote) changed += 1;
}
console.log(`Done: ${changed} profiles changed.`);

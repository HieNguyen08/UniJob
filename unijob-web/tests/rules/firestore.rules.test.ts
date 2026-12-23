import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  arrayUnion,
  writeBatch,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

let env: RulesTestEnvironment;

// Default token = a verified HCMUT Google account, so a denied call is denied by the rule under test, not by the membership check.
const as = (uid: string, token: Record<string, unknown> = {}) =>
  env
    .authenticatedContext(uid, {
      email: `${uid}@hcmut.edu.vn`,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
      ...token,
    })
    .firestore();
const anon = () => env.unauthenticatedContext().firestore();

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-unijob',
    firestore: { rules: readFileSync(join(process.cwd(), 'firestore.rules'), 'utf8') },
  });
});

afterAll(async () => {
  await env.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'users/alice'), { uid: 'alice', displayName: 'Alice' });
    await setDoc(doc(db, 'users/bob'), { uid: 'bob', displayName: 'Bob' });
    await setDoc(doc(db, 'users/poster'), { uid: 'poster', displayName: 'Poster', photoURL: 'https://x.co/poster.png' });
    await setDoc(doc(db, 'jobs/job1'), {
      title: 'Nhập liệu',
      postedBy: 'poster',
      applicants: ['carol'],
      status: 'open',
    });
    await setDoc(doc(db, 'payments/pay1'), {
      jobId: 'job1',
      payerId: 'poster',
      payeeId: 'worker',
      amount: 100_000,
      status: 'held',
    });
    await setDoc(doc(db, 'jobCompletions/c1'), {
      jobId: 'job1',
      workerConfirmed: false,
      posterConfirmed: false,
      status: 'pending',
    });
    await setDoc(doc(db, 'notifications/n1'), { userId: 'alice', message: 'hi', read: false });
  });
});

// Keep in sync with the same table in storage.rules.test.ts and requireVerifiedMember (functions/src/lib/auth.ts).
const google = { sign_in_provider: 'google.com' };
const NOT_MEMBERS: [string, Record<string, unknown>][] = [
  ['no email', { email_verified: true, firebase: google }],
  ['no email_verified', { email: 'eve@hcmut.edu.vn', firebase: google }],
  ['an unverified email', { email: 'eve@hcmut.edu.vn', email_verified: false, firebase: google }],
  ['a non-boolean email_verified', { email: 'eve@hcmut.edu.vn', email_verified: 'true', firebase: google }],
  ['a non-string email', { email: 5, email_verified: true, firebase: google }],
  ['the anonymous provider', { email: 'eve@hcmut.edu.vn', email_verified: true, firebase: { sign_in_provider: 'anonymous' } }],
  ['no sign-in provider', { email: 'eve@hcmut.edu.vn', email_verified: true, firebase: {} }],
  ...[
    'eve@gmail.com', 'eve@hcmut.edu.vn.evil.com', 'eve@evil@hcmut.edu.vn', 'eve@sub.hcmut.edu.vn', 'eve@evilhcmut.edu.vn',
    'eve@hcmutxedu.vn', 'eve@hcmut.edu.vnx', '@hcmut.edu.vn', 'hcmut.edu.vn', '', 'eve@hcmut.edu.vn@evil.com', 'eve@hcmut.edu.vn\n', 'a b@hcmut.edu.vn',
  ].map((email): [string, Record<string, unknown>] => [`email ${JSON.stringify(email)}`, { email, email_verified: true, firebase: google }]),
];
describe('verified HCMUT membership', () => {
  // eve has a profile, a job, an application, a payment and a notification, so only the token can cause a denial
  const profile = { uid: 'eve', displayName: 'Eve', photoURL: '' };
  const job = () => ({
    title: 'x', postedBy: 'eve', postedByName: 'Eve', postedByPhoto: '', status: 'open', applicants: [], assignedTo: [], createdAt: serverTimestamp(),
  });
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'users/eve'), profile);
      await setDoc(doc(db, 'userPrivate/eve'), { phone: '0901' });
      await setDoc(doc(db, 'jobs/evejob'), { title: 'x', postedBy: 'eve', applicants: [], status: 'open' });
      await setDoc(doc(db, 'applications/job1_eve'), { jobId: 'job1', applicantId: 'eve', status: 'pending' });
      await setDoc(doc(db, 'payments/evepay'), { jobId: 'evejob', payerId: 'eve', payeeId: 'bob', status: 'held' });
      await setDoc(doc(db, 'notifications/even'), { userId: 'eve', message: 'hi', read: false });
      await setDoc(doc(db, 'workHistory/evewh'), { user1: 'eve', user2: 'bob' });
      await setDoc(doc(db, 'ratings/evert'), { toUserId: 'eve', score: 5 });
    });
  });
  type Db = ReturnType<typeof as>;
  const ops: [string, (db: Db) => Promise<unknown>][] = [
    ...['users/eve', 'users/alice', 'userPrivate/eve', 'jobs/job1', 'applications/job1_eve', 'payments/evepay', 'notifications/even', 'workHistory/evewh', 'ratings/evert', 'jobCompletions/evejob']
      .map((path): [string, (db: Db) => Promise<unknown>] => [`get ${path}`, (db) => getDoc(doc(db, path))]),
    ['list jobs', (db) => getDocs(collection(db, 'jobs'))],
    ['update own profile', (db) => updateDoc(doc(db, 'users/eve'), { bio: 'x' })],
    ['update own job', (db) => updateDoc(doc(db, 'jobs/evejob'), { title: 'y' })],
    ['apply', (db) => updateDoc(doc(db, 'jobs/job1'), { applicants: ['carol', 'eve'] })],
    ['mark own notification read', (db) => updateDoc(doc(db, 'notifications/even'), { read: true })],
    ['create a job', (db) => setDoc(doc(db, 'jobs/evenew'), job())],
    ['delete own job', (db) => deleteDoc(doc(db, 'jobs/evejob'))],
  ];
  it.each(NOT_MEMBERS)('denies every read and write for %s', async (_label, token) => {
    const db = env.authenticatedContext('eve', token).firestore();
    for (const [, op] of ops) await assertFails(op(db));
    await assertFails(setDoc(doc(db, 'userPrivate/eve'), { email: token.email ?? '', updatedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(env.authenticatedContext('eve2', token).firestore(), 'users/eve2'), { uid: 'eve2' }));
  });
  it.each(['eve@hcmut.edu.vn', 'Eve.Nguyen_K22@HCMUT.edu.VN', 'eve+tag@hcmut.edu.vn'])('allows the same operations for a verified %s', async (email) => {
    const db = as('eve', { email });
    for (const [, op] of ops) await assertSucceeds(op(db));
    await assertSucceeds(setDoc(doc(db, 'userPrivate/eve'), { email, updatedAt: serverTimestamp() }));
    await assertSucceeds(setDoc(doc(as('eve2', { email }), 'users/eve2'), { uid: 'eve2' }));
  });
});

describe('users', () => {
  it('signed-out users cannot read profiles', async () => {
    await assertFails(getDoc(doc(anon(), 'users/alice')));
  });
  it('a user can update their own profile', async () => {
    await assertSucceeds(updateDoc(doc(as('alice'), 'users/alice'), { bio: 'A' }));
  });
  it("a user cannot update someone else's profile", async () => {
    await assertFails(updateDoc(doc(as('alice'), 'users/bob'), { bio: 'pwned' }));
  });
  // Since slice 6 the server (Cloud Functions) owns reputation and job counters on users/{uid}.
  const SERVER_OWNED = ['ratingScore', 'ratingAverage', 'totalRatings', 'penaltyPoints', 'activeJobCount', 'completedJobs', 'maxJobLimit', 'xp', 'level', 'badges', 'role', 'uid'];
  // exact shape of signInWithGoogle (auth.service.ts)
  const signIn = (uid: string) => ({
    uid, faculty: '', department: '', bio: '', skills: [], ratingScore: 0, totalRatings: 0, activeJobCount: 0, maxJobLimit: 2,
    isAnonymous: false, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
  const signInPrivate = (uid: string) => ({ email: `${uid}@hcmut.edu.vn`, phone: '', studentId: '', bookmarks: [], updatedAt: serverTimestamp() });
  const PRIVATE: [string, unknown][] = [['email', 'newbie@hcmut.edu.vn'], ['phone', ''], ['studentId', '22'], ['bookmarks', []]];
  const seedReputation = () =>
    env.withSecurityRulesDisabled((ctx) =>
      updateDoc(doc(ctx.firestore(), 'users/alice'), {
        ratingScore: 3.2, ratingAverage: 4.2, totalRatings: 5, penaltyPoints: 10, activeJobCount: 1, completedJobs: 4, maxJobLimit: 2,
      }),
    );

  it('the first sign-in payload (signInWithGoogle) is allowed, also without the default fields', async () => {
    await assertSucceeds(setDoc(doc(as('newbie'), 'users/newbie'), signIn('newbie')));
    const bare: Record<string, unknown> = signIn('newbie2');
    for (const k of ['ratingScore', 'totalRatings', 'activeJobCount', 'maxJobLimit']) delete bare[k];
    await assertSucceeds(setDoc(doc(as('newbie2'), 'users/newbie2'), bare));
  });
  it('first sign-in batch: public and private doc together', async () => {
    const db = as('newbie');
    const batch = writeBatch(db);
    batch.set(doc(db, 'users/newbie'), signIn('newbie'));
    batch.set(doc(db, 'userPrivate/newbie'), signInPrivate('newbie'));
    await assertSucceeds(batch.commit());
  });
  it.each([...PRIVATE, ['displayName', 'newbie'], ['displayName', ''], ['photoURL', '']] as [string, unknown][])('a new profile cannot contain %s = %j', async (field, value) => {
    const ref = doc(as('newbie'), 'users/newbie');
    await assertFails(setDoc(ref, { ...signIn('newbie'), [field]: value }));
    await assertSucceeds(setDoc(ref, signIn('newbie'))); // sanity
  });
  it('the owner cannot change their name or photo (the server sets them from the Google account)', async () => {
    const ref = doc(as('poster'), 'users/poster');
    for (const change of [{ displayName: 'Phòng Đào tạo HCMUT' }, { displayName: deleteField() }, { photoURL: 'https://x.co/logo.png' }, { photoURL: '' }]) {
      await assertFails(updateDoc(ref, change));
      await assertFails(updateDoc(ref, { bio: 'x', ...change, updatedAt: serverTimestamp() }));
    }
    await assertSucceeds(updateDoc(ref, { bio: 'x', displayName: 'Poster', updatedAt: serverTimestamp() })); // sanity: unchanged name
  });
  it('listing migrated profiles returns no private field', async () => {
    await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'userPrivate/bob'), { email: 'bob@hcmut.edu.vn', phone: '0901', studentId: '22', bookmarks: ['job1'] }));
    const snap = await assertSucceeds(getDocs(collection(as('alice'), 'users')));
    expect(snap.size).toBe(3);
    for (const d of snap.docs) for (const [field] of PRIVATE) expect(d.data()).not.toHaveProperty(field);
  });
  describe('legacy profile that still has the private fields', () => {
    const LEGACY = { email: 'alice@hcmut.edu.vn', phone: '0901', studentId: '2212345', bookmarks: ['job1'] };
    beforeEach(() => env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), 'users/alice'), LEGACY)));
    it('can still be updated, also when the old values are sent again unchanged', async () => {
      const ref = doc(as('alice'), 'users/alice');
      await assertSucceeds(updateDoc(ref, { bio: 'x', updatedAt: serverTimestamp() }));
      await assertSucceeds(updateDoc(ref, { bio: 'y', ...LEGACY, updatedAt: serverTimestamp() }));
    });
    it.each([['email', 'x@hcmut.edu.vn'], ['phone', '0999'], ['studentId', '1'], ['bookmarks', ['job1', 'job2']]])('cannot change %s there', async (field, value) => {
      await assertFails(updateDoc(doc(as('alice'), 'users/alice'), { [field]: value }));
      await assertFails(updateDoc(doc(as('alice'), 'users/alice'), { bio: 'x', [field]: value, updatedAt: serverTimestamp() }));
    });
  });
  it('a user cannot create a profile for someone else or with a foreign uid', async () => {
    await assertFails(setDoc(doc(as('alice'), 'users/eve'), signIn('eve')));
    await assertFails(setDoc(doc(as('newbie'), 'users/newbie'), { ...signIn('newbie'), uid: 'bob' }));
  });
  it.each([
    ['ratingScore', 5], ['ratingAverage', 5], ['totalRatings', 10], ['penaltyPoints', -20], ['activeJobCount', -5],
    ['completedJobs', 50], ['maxJobLimit', 99], ['ratingScore', '0'],
    ['xp', 0], ['level', 1], ['badges', []], ['role', 'admin'],
  ])('first sign-in cannot seed %s = %j', async (field, value) => {
    await assertFails(setDoc(doc(as('newbie'), 'users/newbie'), { ...signIn('newbie'), [field]: value }));
    await assertSucceeds(setDoc(doc(as('newbie'), 'users/newbie'), signIn('newbie'))); // sanity: same doc, defaults
  });
  it.each(SERVER_OWNED)('the owner cannot change %s on their own profile', async (field) => {
    await seedReputation();
    const value = field === 'badges' ? ['fake'] : field === 'role' || field === 'uid' ? 'admin' : 0;
    await assertFails(updateDoc(doc(as('alice'), 'users/alice'), { [field]: value }));
    await assertFails(updateDoc(doc(as('alice'), 'users/alice'), { bio: 'x', [field]: value, updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(as('alice'), 'users/alice'), { bio: 'x', updatedAt: serverTimestamp() })); // sanity
  });
  it('the owner cannot reset penalties by deleting the field or overwriting the profile', async () => {
    await seedReputation();
    const ref = doc(as('alice'), 'users/alice');
    await assertFails(updateDoc(ref, { penaltyPoints: deleteField() }));
    await assertFails(updateDoc(ref, { ratingScore: deleteField(), totalRatings: deleteField() }));
    await assertFails(setDoc(ref, signIn('alice'))); // setDoc on an existing doc is an update that drops penaltyPoints
    await assertSucceeds(getDoc(ref)); // sanity
  });
  describe('server profile stub completion', () => {
    const asEmail = (uid: string, email: string) => as(uid, { email });
    const seedStub = (uid: string, extra: Record<string, unknown> = {}) =>
      env.withSecurityRulesDisabled((ctx) =>
        setDoc(doc(ctx.firestore(), `users/${uid}`), { uid, stub: true, ratingScore: 3, totalRatings: 2, penaltyPoints: 10, ...extra }));
    const completion = () => ({
      faculty: '', department: '', bio: '', skills: [], isAnonymous: false, maxJobLimit: 2, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      stub: deleteField(),
    });
    it('a stub owner completes the profile once, in one batch with the private doc', async () => {
      await seedStub('stubby', { displayName: 'Tên từ server' }); // onUserWritten may have named the stub already
      const db = as('stubby');
      const batch = writeBatch(db);
      batch.update(doc(db, 'users/stubby'), completion());
      batch.set(doc(db, 'userPrivate/stubby'), signInPrivate('stubby'));
      await assertSucceeds(batch.commit());
      // done: the stub flag is gone, so the path is closed (and the normal allowlist forbids createdAt)
      await assertFails(updateDoc(doc(asEmail('stubby', 'stubby@hcmut.edu.vn'), 'users/stubby'), { createdAt: serverTimestamp() }));
    });
    it('stub: false also counts as completed', async () => {
      await seedStub('stubby');
      await assertSucceeds(updateDoc(doc(asEmail('stubby', 'stubby@hcmut.edu.vn'), 'users/stubby'), { ...completion(), stub: false }));
    });
    it('denies private fields, a client-chosen name or photo, a foreign maxJobLimit, a client createdAt and keeping the stub flag', async () => {
      await seedStub('stubby');
      const ref = doc(asEmail('stubby', 'stubby@hcmut.edu.vn'), 'users/stubby');
      for (const [field, value] of [...PRIVATE, ['displayName', 'Mạo danh'], ['photoURL', '']] as [string, unknown][]) {
        await assertFails(updateDoc(ref, { ...completion(), [field]: value }));
      }
      await assertFails(updateDoc(ref, { ...completion(), maxJobLimit: 99 }));
      await assertFails(updateDoc(ref, { ...completion(), createdAt: Timestamp.fromMillis(1) }));
      await assertFails(updateDoc(ref, { ...completion(), stub: true }));
    });
    it('denies touching server-owned fields or unknown keys on the stub path', async () => {
      await seedStub('stubby');
      const ref = doc(asEmail('stubby', 'stubby@hcmut.edu.vn'), 'users/stubby');
      await assertFails(updateDoc(ref, { ...completion(), penaltyPoints: 0 }));
      await assertFails(updateDoc(ref, { ...completion(), ratingScore: 5 }));
      await assertFails(updateDoc(ref, { ...completion(), isAdmin: true }));
      await assertFails(updateDoc(ref, { ...completion(), uid: 'bob' }));
    });
    it('a non-stub profile cannot use the path, and nobody completes someone else’s stub', async () => {
      const ref = doc(asEmail('alice', 'alice@hcmut.edu.vn'), 'users/alice');
      await assertFails(updateDoc(ref, { createdAt: serverTimestamp(), maxJobLimit: 2, updatedAt: serverTimestamp() }));
      await seedStub('stubby');
      await assertFails(updateDoc(doc(asEmail('alice', 'stubby@hcmut.edu.vn'), 'users/stubby'), completion()));
    });
  });
  it('unknown keys are denied on create and update (allowlist)', async () => {
    await assertFails(setDoc(doc(as('newbie'), 'users/newbie'), { ...signIn('newbie'), isAdmin: true }));
    await assertFails(setDoc(doc(as('newbie'), 'users/newbie'), { ...signIn('newbie'), ratingAverage: 0 })); // not part of the sign-in payload
    await assertSucceeds(setDoc(doc(as('newbie'), 'users/newbie'), signIn('newbie'))); // sanity
    await assertFails(updateDoc(doc(as('alice'), 'users/alice'), { isAdmin: true }));
    await assertFails(updateDoc(doc(as('alice'), 'users/alice'), { bio: 'x', isAdmin: true, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(as('alice'), 'users/alice'), { email: 'x@hcmut.edu.vn' }));
    await assertSucceeds(updateDoc(doc(as('alice'), 'users/alice'), { bio: 'x', isAnonymous: true, updatedAt: serverTimestamp() })); // sanity
  });
  it('updatedAt on a profile update must be the server time', async () => {
    await assertFails(updateDoc(doc(as('alice'), 'users/alice'), { bio: 'x', updatedAt: Timestamp.fromMillis(1) }));
    await assertSucceeds(updateDoc(doc(as('alice'), 'users/alice'), { bio: 'x', updatedAt: serverTimestamp() }));
  });
  it('profile edit (Profile.handleSave) still works on a profile with server fields', async () => {
    await seedReputation();
    const ref = doc(as('alice'), 'users/alice');
    await assertSucceeds(updateDoc(ref, { faculty: 'CSE', department: 'KHMT', bio: 'hi', skills: ['react', 'figma'], updatedAt: serverTimestamp() }));
  });
});

describe('userPrivate', () => {
  const mine = (over: Record<string, unknown> = {}) => ({
    email: 'alice@hcmut.edu.vn', phone: '0901', studentId: '2212345', bookmarks: ['job1'], updatedAt: serverTimestamp(), ...over,
  });
  const ref = (uid: string, id = 'alice') => doc(as(uid), `userPrivate/${id}`);
  const seed = () => env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'userPrivate/alice'), mine()));

  it('only the owner can get it, also while it does not exist yet', async () => {
    await assertSucceeds(getDoc(ref('alice')));
    await assertFails(getDoc(ref('bob')));
    await seed();
    await assertSucceeds(getDoc(ref('alice')));
    await assertFails(getDoc(ref('bob')));
    await assertFails(getDoc(doc(anon(), 'userPrivate/alice')));
  });
  it('nobody can list it, not even with a filter on the own email', async () => {
    await seed();
    for (const uid of ['alice', 'bob']) {
      await assertFails(getDocs(collection(as(uid), 'userPrivate')));
      await assertFails(getDocs(query(collection(as(uid), 'userPrivate'), where('email', '==', 'alice@hcmut.edu.vn'))));
    }
  });
  it('the owner can create and update it; nobody else can', async () => {
    await assertFails(setDoc(ref('bob'), mine({ email: 'bob@hcmut.edu.vn' })));
    await assertSucceeds(setDoc(ref('alice'), mine()));
    await assertSucceeds(setDoc(ref('alice'), mine({ bookmarks: ['job1', 'job2'] })));
    await assertFails(setDoc(ref('bob'), mine({ email: 'bob@hcmut.edu.vn' })));
    await assertFails(updateDoc(ref('bob'), { phone: '1', updatedAt: serverTimestamp() }));
  });
  it('nobody can delete it', async () => {
    await seed();
    for (const uid of ['alice', 'bob']) await assertFails(deleteDoc(ref(uid)));
  });
  it.each([
    ['another email', { email: 'bob@hcmut.edu.vn' }], ['no email', { email: deleteField() }], ['a null email', { email: null }],
    ['an unknown key', { isAdmin: true }], ['a server field', { ratingScore: 5 }],
    ['a non-string phone', { phone: 901 }], ['a too long phone', { phone: '0'.repeat(31) }],
    ['a non-string studentId', { studentId: 22 }], ['a too long studentId', { studentId: '2'.repeat(31) }],
    ['bookmarks that are not a list', { bookmarks: 'job1' }], ['too many bookmarks', { bookmarks: Array.from({ length: 1001 }, (_, i) => `j${i}`) }],
    ['a client updatedAt', { updatedAt: Timestamp.fromMillis(1) }], ['no updatedAt', { updatedAt: deleteField() }],
  ])('denies %s on create and update', async (_label, over) => {
    const created = Object.fromEntries(Object.entries(mine(over)).filter(([k]) => !(k in over && ['no email', 'no updatedAt'].includes(_label))));
    await assertFails(setDoc(ref('alice'), created));
    await seed();
    await assertFails(updateDoc(ref('alice'), { updatedAt: serverTimestamp(), ...over }));
    await assertSucceeds(updateDoc(ref('alice'), { phone: '0999', updatedAt: serverTimestamp() })); // sanity
  });
  it('accepts values at the limits', async () => {
    await assertSucceeds(setDoc(ref('alice'), mine({ phone: '0'.repeat(30), studentId: '2'.repeat(30), bookmarks: Array.from({ length: 1000 }, (_, i) => `j${i}`) })));
  });
  it('savePrivateProfile: a transaction that reads both docs and writes the private one, or both', async () => {
    const db = as('alice');
    const save = (withPublic: boolean) =>
      runTransaction(db, async (tx) => {
        await tx.get(doc(db, 'userPrivate/alice')); // missing the first time
        await tx.get(doc(db, 'users/alice'));
        if (withPublic) tx.update(doc(db, 'users/alice'), { bio: 'hi', updatedAt: serverTimestamp() });
        tx.set(doc(db, 'userPrivate/alice'), mine());
      });
    await assertSucceeds(save(false));
    await assertSucceeds(save(true));
  });
  it('profile save writes both docs in one batch', async () => {
    const db = as('alice');
    const batch = writeBatch(db);
    batch.update(doc(db, 'users/alice'), { faculty: 'CSE', department: 'KHMT', bio: 'hi', skills: ['react'], updatedAt: serverTimestamp() });
    batch.set(doc(db, 'userPrivate/alice'), mine());
    await assertSucceeds(batch.commit());
  });
});

describe('jobs', () => {
  it('signed-in users can read jobs; signed-out cannot', async () => {
    await assertSucceeds(getDoc(doc(as('alice'), 'jobs/job1')));
    await assertFails(getDoc(doc(anon(), 'jobs/job1')));
  });
  it('the poster can edit their job', async () => {
    await assertSucceeds(updateDoc(doc(as('poster'), 'jobs/job1'), { title: 'Mới' }));
  });
  it('a non-poster cannot edit job fields other than applicants', async () => {
    await assertFails(updateDoc(doc(as('alice'), 'jobs/job1'), { title: 'pwned' }));
  });
  it('a non-poster can apply (applicants + updatedAt only)', async () => {
    await assertSucceeds(
      updateDoc(doc(as('alice'), 'jobs/job1'), { applicants: ['carol', 'alice'], updatedAt: serverTimestamp() }),
    );
  });
  // same shape as createJob: createdAt is the server time, postedByName/postedByPhoto come from the seeded profile
  const profileOf: Record<string, { postedByName: string; postedByPhoto: string }> = {
    alice: { postedByName: 'Alice', postedByPhoto: '' },
    poster: { postedByName: 'Poster', postedByPhoto: 'https://x.co/poster.png' },
  };
  const newJob = (postedBy: string, extra: Record<string, unknown> = {}) => ({
    title: 'x',
    postedBy,
    ...profileOf[postedBy],
    status: 'open',
    applicants: [],
    assignedTo: [],
    createdAt: serverTimestamp(),
    ...extra,
  });
  const fbUrl = (jobId: string, n: number | string = 0) =>
    `https://firebasestorage.googleapis.com/v0/b/unijob-ad6eb.appspot.com/o/jobs%2F${jobId}%2Fattachments%2F1761400000000_f${n}.pdf?alt=media&token=00000000-0000-0000-0000-000000000000`;
  const urlsFor = (jobId: string, n: number) => Array.from({ length: n }, (_, i) => fbUrl(jobId, i));
  const inFuture = () => Timestamp.fromMillis(Date.now() + 86_400_000);
  const inPast = () => Timestamp.fromMillis(Date.now() - 60_000);
  it('job create must set postedBy to the caller', async () => {
    await assertSucceeds(setDoc(doc(as('alice'), 'jobs/mine'), newJob('alice')));
    await assertFails(setDoc(doc(as('alice'), 'jobs/forged'), newJob('alice', { postedBy: 'bob' })));
  });
  it('job create must start open with no applicants or assignees', async () => {
    await assertFails(setDoc(doc(as('alice'), 'jobs/j2'), newJob('alice', { status: 'completed' })));
    await assertFails(setDoc(doc(as('alice'), 'jobs/j3'), newJob('alice', { assignedTo: ['bob'] })));
    await assertFails(setDoc(doc(as('alice'), 'jobs/j4'), newJob('alice', { applicants: ['bob'] })));
  });
  it('the poster cannot change postedBy', async () => {
    await assertFails(updateDoc(doc(as('poster'), 'jobs/job1'), { postedBy: 'alice' }));
  });
  it('a non-poster cannot add another uid to applicants', async () => {
    await assertFails(updateDoc(doc(as('alice'), 'jobs/job1'), { applicants: ['carol', 'bob'], updatedAt: serverTimestamp() }));
  });
  it('a non-poster cannot remove other applicants', async () => {
    await assertFails(updateDoc(doc(as('alice'), 'jobs/job1'), { applicants: [] }));
  });
  it('an applicant can withdraw themselves', async () => {
    await assertSucceeds(updateDoc(doc(as('carol'), 'jobs/job1'), { applicants: [], updatedAt: serverTimestamp() }));
  });
  it('a non-poster cannot change status alongside applicants', async () => {
    await assertFails(
      updateDoc(doc(as('alice'), 'jobs/job1'), {
        applicants: ['carol', 'alice'],
        status: 'completed',
        updatedAt: serverTimestamp(),
      }),
    );
  });
  const seedJob = async (id: string, extra: Record<string, unknown>) => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `jobs/${id}`), {
        title: 'x',
        postedBy: 'poster',
        applicants: ['carol'],
        assignedTo: [],
        status: 'open',
        ...extra,
      });
    });
  };
  it('the poster cannot edit the applicants list', async () => {
    await assertFails(updateDoc(doc(as('poster'), 'jobs/job1'), { applicants: ['carol', 'mallory'] }));
  });
  it('the poster can only assign a uid with an accepted application', async () => {
    const j = doc(as('poster'), 'jobs/job1');
    await assertFails(updateDoc(j, { assignedTo: ['mallory'] }));
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'applications/job1_carol'), {
        jobId: 'job1',
        applicantId: 'carol',
        status: 'pending',
      });
    });
    await assertFails(updateDoc(j, { assignedTo: ['carol'] }));
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'applications/job1_carol'), {
        jobId: 'job1',
        applicantId: 'carol',
        status: 'accepted',
      });
    });
    await assertSucceeds(updateDoc(j, { assignedTo: ['carol'] }));
    await assertFails(updateDoc(j, { assignedTo: ['carol', 'bob'] }));
    await assertSucceeds(updateDoc(j, { assignedTo: [] }));
  });
  it("assignment requires the accepted application to belong to this job and this uid", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'applications/job1_x'), { jobId: 'other', applicantId: 'x', status: 'accepted' });
      await setDoc(doc(db, 'applications/job1_y'), { jobId: 'job1', applicantId: 'z', status: 'accepted' });
    });
    const j = doc(as('poster'), 'jobs/job1');
    await assertFails(updateDoc(j, { assignedTo: ['x'] }));
    await assertFails(updateDoc(j, { assignedTo: ['y'] }));
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'applications/job1_x'), { jobId: 'job1', applicantId: 'x', status: 'accepted' });
    });
    await assertSucceeds(updateDoc(j, { assignedTo: ['x'] }));
  });
  it('assignment is frozen once the job leaves open', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'applications/ipj_carol'), { jobId: 'ipj', applicantId: 'carol', status: 'accepted' });
      await setDoc(doc(ctx.firestore(), 'applications/cj_carol'), { jobId: 'cj', applicantId: 'carol', status: 'accepted' });
    });
    await seedJob('ipj', { status: 'in-progress', assignedTo: ['carol'] });
    await seedJob('cj', { status: 'completed', assignedTo: ['carol'] });
    await assertFails(updateDoc(doc(as('poster'), 'jobs/ipj'), { assignedTo: [] }));
    await assertFails(updateDoc(doc(as('poster'), 'jobs/cj'), { assignedTo: [] }));
  });
  it('poster cannot swap the assignee of an in-progress or completed job', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'applications/ipj_bob'), { jobId: 'ipj', applicantId: 'bob', status: 'accepted' });
      await setDoc(doc(ctx.firestore(), 'applications/cj_bob'), { jobId: 'cj', applicantId: 'bob', status: 'accepted' });
    });
    await seedJob('ipj', { status: 'in-progress', assignedTo: ['carol'] });
    await seedJob('cj', { status: 'completed', assignedTo: ['carol'] });
    await assertFails(updateDoc(doc(as('poster'), 'jobs/ipj'), { assignedTo: ['bob'] }));
    await assertFails(updateDoc(doc(as('poster'), 'jobs/cj'), { assignedTo: ['bob'] }));
  });
  it('the accept write (assignedTo + in-progress + updatedAt) is allowed on an open job', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'applications/job1_carol'), { jobId: 'job1', applicantId: 'carol', status: 'accepted' });
    });
    await assertSucceeds(
      updateDoc(doc(as('poster'), 'jobs/job1'), { assignedTo: ['carol'], status: 'in-progress', updatedAt: serverTimestamp() }),
    );
  });
  it('poster cannot mark a job completed directly (only the confirmCompletion callable)', async () => {
    await seedJob('ipj', { status: 'in-progress', assignedTo: ['carol'] });
    await assertFails(updateDoc(doc(as('poster'), 'jobs/ipj'), { status: 'completed' }));
    await assertFails(updateDoc(doc(as('poster'), 'jobs/ipj'), { status: 'completed', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(as('carol'), 'jobs/ipj'), { status: 'completed', updatedAt: serverTimestamp() }));
    // sanity: other poster edits on the same in-progress job still work
    await assertSucceeds(updateDoc(doc(as('poster'), 'jobs/ipj'), { location: 'Mới', updatedAt: serverTimestamp() }));
  });
  it('poster cannot cancel an in-progress job while escrow is held (only the cancelJob callable)', async () => {
    await seedJob('paid', { status: 'in-progress', assignedTo: ['carol'], paymentStatus: 'held' });
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'payments/paidpay'), {
        jobId: 'paid', payerId: 'poster', payeeId: 'carol', amount: 100_000, status: 'held',
      });
    });
    await assertFails(updateDoc(doc(as('poster'), 'jobs/paid'), { status: 'cancelled', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(as('poster'), 'jobs/paid'), { status: 'cancelled' }));
    // sanity: the same poster still cancels an open job in the same setup, and still edits the in-progress one
    await seedJob('paidopen', { status: 'open' });
    await assertSucceeds(updateDoc(doc(as('poster'), 'jobs/paidopen'), { status: 'cancelled', updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(as('poster'), 'jobs/paid'), { location: 'Mới', updatedAt: serverTimestamp() }));
  });
  describe('poster status transitions', () => {
    const setStatus = (id: string, status: string) =>
      updateDoc(doc(as('poster'), `jobs/${id}`), { status, updatedAt: serverTimestamp() });
    it('in-progress -> open is denied', async () => {
      await seedJob('ipj', { status: 'in-progress', assignedTo: ['carol'] });
      await assertFails(setStatus('ipj', 'open'));
    });
    it('completed -> open is denied', async () => {
      await seedJob('cj', { status: 'completed', assignedTo: ['carol'] });
      await assertFails(setStatus('cj', 'open'));
    });
    it('cancelled -> open is denied', async () => {
      await seedJob('xj', { status: 'cancelled' });
      await assertFails(setStatus('xj', 'open'));
    });
    it('open -> cancelled is allowed (posterCancelJob)', async () => {
      await assertSucceeds(setStatus('job1', 'cancelled'));
      await seedJob('exp', { status: 'open' });
      await assertSucceeds(updateDoc(doc(as('poster'), 'jobs/exp'), { status: 'cancelled', updatedAt: serverTimestamp() })); // updateJob shape
    });
    it('in-progress -> cancelled is denied (only the cancelJob callable)', async () => {
      await seedJob('ipj', { status: 'in-progress', assignedTo: ['carol'] });
      await assertFails(setStatus('ipj', 'cancelled'));
      await assertSucceeds(setStatus('job1', 'cancelled')); // sanity
    });
    it('only the server sets cancelReason: a poster cancel with it is denied, without it allowed', async () => {
      // the server expiry job writes cancelReason 'expired', which suppresses the "cancelled by poster" notification
      await seedJob('cr', { status: 'open' });
      await assertFails(updateDoc(doc(as('poster'), 'jobs/cr'), { status: 'cancelled', cancelReason: 'expired' }));
      await assertFails(updateDoc(doc(as('poster'), 'jobs/cr'), { cancelReason: 'expired' }));
      await assertFails(setDoc(doc(as('poster'), 'jobs/cr-new'), newJob('poster', { cancelReason: 'expired' })));
      // sanity (posterCancelJob): the same cancel without cancelReason succeeds
      await assertSucceeds(updateDoc(doc(as('poster'), 'jobs/cr'), { status: 'cancelled' }));
    });
    it('the poster cannot change or remove a server-set cancelReason', async () => {
      await seedJob('crx', { status: 'cancelled', cancelReason: 'expired' });
      await assertFails(updateDoc(doc(as('poster'), 'jobs/crx'), { cancelReason: 'poster' }));
      await assertFails(updateDoc(doc(as('poster'), 'jobs/crx'), { cancelReason: deleteField() }));
      // sanity: other poster edits on that job still work
      await assertSucceeds(updateDoc(doc(as('poster'), 'jobs/crx'), { location: 'Mới' }));
    });
    it('only the server sets cancelledBy', async () => {
      await seedJob('cb', { status: 'open' });
      await assertFails(updateDoc(doc(as('poster'), 'jobs/cb'), { status: 'cancelled', cancelledBy: 'worker' }));
      await assertFails(updateDoc(doc(as('poster'), 'jobs/cb'), { cancelledBy: 'poster' }));
      await seedJob('cbx', { status: 'cancelled', cancelledBy: 'poster' });
      await assertFails(updateDoc(doc(as('poster'), 'jobs/cbx'), { cancelledBy: deleteField() }));
      await assertSucceeds(updateDoc(doc(as('poster'), 'jobs/cbx'), { location: 'Mới' })); // sanity
      await assertSucceeds(updateDoc(doc(as('poster'), 'jobs/cb'), { status: 'cancelled' })); // sanity
    });
    it('only the server sets cancelledAt', async () => {
      await seedJob('ca', { status: 'open' });
      await assertFails(updateDoc(doc(as('poster'), 'jobs/ca'), { status: 'cancelled', cancelledAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(as('poster'), 'jobs/ca'), { cancelledAt: serverTimestamp() }));
      await assertFails(setDoc(doc(as('poster'), 'jobs/ca-new'), newJob('poster', { cancelledAt: serverTimestamp() })));
      await seedJob('cax', { status: 'cancelled', cancelledAt: inPast() });
      await assertFails(updateDoc(doc(as('poster'), 'jobs/cax'), { cancelledAt: deleteField() }));
      await assertSucceeds(updateDoc(doc(as('poster'), 'jobs/cax'), { location: 'Mới' })); // sanity
      await assertSucceeds(updateDoc(doc(as('poster'), 'jobs/ca'), { status: 'cancelled' })); // sanity
    });
    it('open -> cancelled cannot change assignedTo in the same write', async () => {
      await seedJob('oc', { status: 'open' });
      await assertFails(updateDoc(doc(as('poster'), 'jobs/oc'), { status: 'cancelled', assignedTo: ['carol'] }));
      await assertSucceeds(updateDoc(doc(as('poster'), 'jobs/oc'), { status: 'cancelled' })); // sanity
    });
    it('once the job is not open the poster may only extend the deadline (the penalty is computed from it)', async () => {
      const soon = Timestamp.fromMillis(Date.now() + 3_600_000);
      const later = Timestamp.fromMillis(Date.now() + 2 * 86_400_000);
      await seedJob('dl', { status: 'in-progress', assignedTo: ['carol'], deadline: inFuture() });
      const ref = doc(as('poster'), 'jobs/dl');
      await assertFails(updateDoc(ref, { deadline: soon })); // shorten -> inflates the worker's penalty
      await assertFails(updateDoc(ref, { deadline: Timestamp.fromMillis(Date.now() + 1000) }));
      await assertSucceeds(updateDoc(ref, { deadline: later })); // extend
      await assertSucceeds(updateDoc(ref, { deadline: null })); // remove the deadline
      await seedJob('dl0', { status: 'in-progress', assignedTo: ['carol'], deadline: null });
      await assertFails(updateDoc(doc(as('poster'), 'jobs/dl0'), { deadline: later })); // old null: only null
      await assertSucceeds(updateDoc(doc(as('poster'), 'jobs/dl0'), { location: 'Mới' })); // sanity
      // while open the deadline can still be shortened (to a future time)
      await seedJob('dlo', { status: 'open', applicants: [], deadline: inFuture() });
      await assertSucceeds(updateDoc(doc(as('poster'), 'jobs/dlo'), { deadline: soon }));
    });
    it('with applicants the poster cannot shorten the deadline even while open (forced max cancel penalty)', async () => {
      const soon = Timestamp.fromMillis(Date.now() + 3_600_000);
      const later = Timestamp.fromMillis(Date.now() + 2 * 86_400_000);
      await seedJob('dlap', { status: 'open', applicants: ['carol'], deadline: inFuture() });
      await assertFails(updateDoc(doc(as('poster'), 'jobs/dlap'), { deadline: soon }));
      await assertSucceeds(updateDoc(doc(as('poster'), 'jobs/dlap'), { deadline: later })); // extend
      await seedJob('dlap0', { status: 'open', applicants: ['carol'], deadline: null });
      await assertFails(updateDoc(doc(as('poster'), 'jobs/dlap0'), { deadline: soon })); // old null: only null
      await seedJob('dlna', { status: 'open', applicants: [], deadline: inFuture() });
      await assertSucceeds(updateDoc(doc(as('poster'), 'jobs/dlna'), { deadline: soon })); // sanity: no applicants yet
    });
    it('assigning a worker cannot shorten the deadline in the same write', async () => {
      await seedJob('dla', { status: 'open', deadline: inFuture() });
      await env.withSecurityRulesDisabled((ctx) =>
        setDoc(doc(ctx.firestore(), 'applications/dla_carol'), { jobId: 'dla', applicantId: 'carol', status: 'accepted' }));
      await assertFails(updateDoc(doc(as('poster'), 'jobs/dla'), { assignedTo: ['carol'], status: 'in-progress', deadline: Timestamp.fromMillis(Date.now() + 1000) }));
      await assertSucceeds(updateDoc(doc(as('poster'), 'jobs/dla'), { assignedTo: ['carol'], status: 'in-progress' })); // sanity
    });
    it('open -> in-progress without assigning in the same write is denied', async () => {
      await assertFails(setStatus('job1', 'in-progress'));
      await env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'applications/aj_carol'), { jobId: 'aj', applicantId: 'carol', status: 'accepted' });
      });
      await seedJob('aj', { status: 'open', assignedTo: ['carol'] });
      await assertFails(setStatus('aj', 'in-progress'));
    });
    it('open -> in-progress with an empty assignedTo is denied', async () => {
      await seedJob('ej', { status: 'open', assignedTo: ['carol'] });
      await assertFails(
        updateDoc(doc(as('poster'), 'jobs/ej'), { assignedTo: [], status: 'in-progress', updatedAt: serverTimestamp() }),
      );
    });
    it('open -> completed is denied', async () => {
      await assertFails(setStatus('job1', 'completed'));
    });
    it('cancelled and completed jobs cannot change status', async () => {
      await seedJob('xj', { status: 'cancelled' });
      await seedJob('cj', { status: 'completed', assignedTo: ['carol'] });
      await assertFails(setStatus('xj', 'in-progress'));
      await assertFails(setStatus('xj', 'completed'));
      await assertFails(setStatus('cj', 'cancelled'));
      await assertFails(setStatus('cj', 'in-progress'));
    });
    it('an unknown status is denied', async () => {
      await assertFails(setStatus('job1', 'weird'));
    });
  });
  it('poster can change payment and paymentType only while the job is open', async () => {
    await seedJob('ipay', { status: 'in-progress', assignedTo: ['carol'], payment: 100000, paymentType: 'fixed' });
    const ip = doc(as('poster'), 'jobs/ipay');
    await assertFails(updateDoc(ip, { payment: 1 }));
    await assertFails(updateDoc(ip, { paymentType: 'hourly' }));
    await assertFails(updateDoc(ip, { payment: 1, paymentType: 'hourly', updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(ip, { location: 'Mới', updatedAt: serverTimestamp() }));
    // not together with the assignment (the price must not change in the accept batch)
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'jobs/swap'), { title: 'x', postedBy: 'poster', applicants: ['alice'], assignedTo: [], status: 'open', payment: 100000, paymentType: 'fixed' });
      await setDoc(doc(ctx.firestore(), 'applications/swap_alice'), { jobId: 'swap', applicantId: 'alice', status: 'pending' });
    });
    const pdb = as('poster');
    const swap = writeBatch(pdb);
    swap.update(doc(pdb, 'applications/swap_alice'), { status: 'accepted', updatedAt: serverTimestamp() });
    swap.update(doc(pdb, 'jobs/swap'), { assignedTo: ['alice'], status: 'in-progress', payment: 1, updatedAt: serverTimestamp() });
    await assertFails(swap.commit());
    await assertFails(updateDoc(doc(pdb, 'jobs/swap'), { payment: 1, status: 'cancelled', updatedAt: serverTimestamp() }));
    const ok = writeBatch(pdb);
    ok.update(doc(pdb, 'applications/swap_alice'), { status: 'accepted', updatedAt: serverTimestamp() });
    ok.update(doc(pdb, 'jobs/swap'), { assignedTo: ['alice'], status: 'in-progress', updatedAt: serverTimestamp() });
    await assertSucceeds(ok.commit());
    await seedJob('opay', { status: 'open', applicants: [], payment: 100000, paymentType: 'fixed' });
    await assertSucceeds(updateDoc(doc(as('poster'), 'jobs/opay'), { payment: 150000, paymentType: 'hourly', updatedAt: serverTimestamp() }));
  });
  describe('price bait', () => {
    const seedBait = async (id: string, extra: Record<string, unknown>) => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `jobs/${id}`), {
          title: 'x', postedBy: 'poster', applicants: ['alice'], assignedTo: [], status: 'open', payment: 100000, paymentType: 'fixed', ...extra,
        });
        await setDoc(doc(ctx.firestore(), `applications/${id}_alice`), { jobId: id, applicantId: 'alice', status: 'pending' });
      });
    };
    it('with applicants: lowering the price is denied, then the accept batch has nothing to exploit', async () => {
      await seedBait('b1', {});
      const db = as('poster');
      await assertFails(updateDoc(doc(db, 'jobs/b1'), { payment: 1, updatedAt: serverTimestamp() }));
      const ok = writeBatch(db);
      ok.update(doc(db, 'applications/b1_alice'), { status: 'accepted', updatedAt: serverTimestamp() });
      ok.update(doc(db, 'jobs/b1'), { assignedTo: ['alice'], status: 'in-progress', updatedAt: serverTimestamp() });
      await assertSucceeds(ok.commit());
    });
    it('with applicants: a single batch that lowers the price and accepts is denied', async () => {
      await seedBait('b2', {});
      const db = as('poster');
      const batch = writeBatch(db);
      batch.update(doc(db, 'jobs/b2'), { payment: 1, updatedAt: serverTimestamp() });
      batch.update(doc(db, 'applications/b2_alice'), { status: 'accepted', updatedAt: serverTimestamp() });
      batch.update(doc(db, 'jobs/b2'), { assignedTo: ['alice'], status: 'in-progress', updatedAt: serverTimestamp() });
      await assertFails(batch.commit());
    });
    it('with applicants: switching paymentType is denied, raising the price is allowed', async () => {
      await seedBait('b3', {});
      const j = doc(as('poster'), 'jobs/b3');
      await assertFails(updateDoc(j, { paymentType: 'volunteer', updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(j, { paymentType: 'volunteer', payment: 0, updatedAt: serverTimestamp() }));
      await assertSucceeds(updateDoc(j, { payment: 150000, updatedAt: serverTimestamp() }));
      await assertSucceeds(updateDoc(j, { payment: 150000, title: 'Mới', updatedAt: serverTimestamp() }));
    });
    it('without applicants: lowering the price and switching type are allowed', async () => {
      await seedBait('b4', { applicants: [] });
      const j = doc(as('poster'), 'jobs/b4');
      await assertSucceeds(updateDoc(j, { payment: 1, updatedAt: serverTimestamp() }));
      await assertSucceeds(updateDoc(j, { paymentType: 'volunteer', updatedAt: serverTimestamp() }));
    });
  });
  describe('job delete', () => {
    it.each([
      ['open', {}, true],
      ['cancelled', {}, true],
      ['cancelled', { paymentStatus: 'released' }, true],
      ['in-progress', { assignedTo: ['carol'] }, false],
      ['completed', { assignedTo: ['carol'] }, false],
      ['cancelled', { paymentStatus: 'held' }, false],
      ['cancelled', { paymentStatus: 'disputed' }, false],
    ])('poster deleting a %s job %j -> %s', async (status, extra, allowed) => {
      await seedJob('del', { status, ...extra });
      const op = deleteDoc(doc(as('poster'), 'jobs/del'));
      await (allowed ? assertSucceeds(op) : assertFails(op));
    });
    it('a non-owner cannot delete an open job', async () => {
      await seedJob('del2', { status: 'open' });
      await assertFails(deleteDoc(doc(as('carol'), 'jobs/del2')));
    });
  });
  it('poster cannot set paymentStatus directly (only the server escrow writes it)', async () => {
    await seedJob('ps', { status: 'in-progress', assignedTo: ['carol'], paymentStatus: 'held' });
    const j = doc(as('poster'), 'jobs/ps');
    await assertFails(updateDoc(j, { paymentStatus: 'released' }));
    await assertFails(updateDoc(j, { paymentStatus: 'refunded', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(j, { paymentStatus: deleteField() }));
    await assertFails(updateDoc(doc(as('poster'), 'jobs/job1'), { paymentStatus: 'held' }));
    await assertFails(updateDoc(doc(as('carol'), 'jobs/ps'), { paymentStatus: 'released' }));
    // sanity: other poster edits on the same job still work while the server-set paymentStatus stays
    await assertSucceeds(updateDoc(j, { location: 'Mới', updatedAt: serverTimestamp() }));
  });
  it('job create accepts deadline null (no deadline) or a future timestamp, and a payload without the key', async () => {
    await assertSucceeds(setDoc(doc(as('alice'), 'jobs/d1'), newJob('alice', { deadline: null })));
    await assertSucceeds(setDoc(doc(as('alice'), 'jobs/d2'), newJob('alice', { deadline: inFuture() })));
    await assertSucceeds(setDoc(doc(as('alice'), 'jobs/d3'), newJob('alice')));
  });
  it('job create denies a deadline in the past (the scheduler would cancel it at once)', async () => {
    await assertFails(setDoc(doc(as('alice'), 'jobs/d7'), newJob('alice', { deadline: inPast() })));
    await assertFails(setDoc(doc(as('alice'), 'jobs/d8'), newJob('alice', { deadline: Timestamp.fromMillis(0) })));
  });
  it('job create requires createdAt to be the server time', async () => {
    await assertFails(setDoc(doc(as('alice'), 'jobs/c1'), newJob('alice', { createdAt: Timestamp.fromMillis(Date.now() - 30 * 86_400_000) })));
    await assertFails(setDoc(doc(as('alice'), 'jobs/c2'), newJob('alice', { createdAt: inFuture() })));
    const withoutCreatedAt: Record<string, unknown> = newJob('alice');
    delete withoutCreatedAt.createdAt;
    await assertFails(setDoc(doc(as('alice'), 'jobs/c3'), withoutCreatedAt));
    await assertSucceeds(setDoc(doc(as('alice'), 'jobs/c4'), newJob('alice')));
  });
  it('the poster can move the deadline to the future or clear it, never into the past or to a non-timestamp', async () => {
    await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), 'jobs/job1'), { applicants: [] })); // with applicants only extending is allowed
    const j = doc(as('poster'), 'jobs/job1');
    await assertSucceeds(updateDoc(j, { deadline: inFuture() }));
    await assertSucceeds(updateDoc(j, { deadline: null }));
    await assertFails(updateDoc(j, { deadline: inPast() }));
    await assertFails(updateDoc(j, { deadline: '2099-01-01' }));
  });
  it('a poster edit that leaves a legacy past deadline untouched is still allowed', async () => {
    await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), 'jobs/job1'), { deadline: inPast() }));
    await assertSucceeds(updateDoc(doc(as('poster'), 'jobs/job1'), { title: 'Mới' }));
  });
  it('the poster cannot rewrite createdAt (the scheduler and sorting trust it)', async () => {
    await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), 'jobs/job1'), { createdAt: Timestamp.fromMillis(Date.now() - 86_400_000) }));
    const j = doc(as('poster'), 'jobs/job1');
    await assertFails(updateDoc(j, { createdAt: Timestamp.fromMillis(0) }));
    await assertFails(updateDoc(j, { createdAt: serverTimestamp() }));
    await assertFails(updateDoc(j, { createdAt: deleteField() }));
    await assertSucceeds(updateDoc(j, { title: 'Mới', updatedAt: serverTimestamp() })); // sanity: same doc, normal edit
  });
  it('the poster cannot forge updatedAt; a serverTimestamp updatedAt is allowed', async () => {
    const j = doc(as('poster'), 'jobs/job1');
    await assertFails(updateDoc(j, { title: 'Mới', updatedAt: Timestamp.fromMillis(Date.now() + 86_400_000) }));
    await assertFails(updateDoc(j, { title: 'Mới', updatedAt: Timestamp.fromMillis(0) }));
    await assertFails(updateDoc(j, { title: 'Mới', updatedAt: 'hôm nay' }));
    await assertSucceeds(updateDoc(j, { title: 'Mới', updatedAt: serverTimestamp() }));
  });
  it('existing client poster writes still pass (updateJob attachments, open cancel)', async () => {
    const j = doc(as('poster'), 'jobs/job1');
    await assertSucceeds(updateDoc(j, { attachments: [fbUrl('job1')], updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(j, { status: 'cancelled', updatedAt: serverTimestamp() }));
  });
  it('attachments: a list of at most 10 strings on create', async () => {
    await assertSucceeds(setDoc(doc(as('alice'), 'jobs/a10'), newJob('alice', { attachments: urlsFor('a10', 10) })));
    await assertSucceeds(setDoc(doc(as('alice'), 'jobs/a0'), newJob('alice'))); // field absent
    await assertFails(setDoc(doc(as('alice'), 'jobs/a11'), newJob('alice', { attachments: urlsFor('a11', 11) })));
    await assertFails(setDoc(doc(as('alice'), 'jobs/anum'), newJob('alice', { attachments: [...urlsFor('anum', 9), 7] })));
    await assertFails(setDoc(doc(as('alice'), 'jobs/astr'), newJob('alice', { attachments: fbUrl('astr') })));
    await assertFails(setDoc(doc(as('alice'), 'jobs/amap'), newJob('alice', { attachments: [{ url: 'x' }] })));
  });
  it('attachments: every entry must be a download URL of its own job storage folder', async () => {
    const good = fbUrl('u1');
    await assertSucceeds(setDoc(doc(as('alice'), 'jobs/u1'), newJob('alice', { attachments: [good] })));
    const newBucket = fbUrl('u2').replace('unijob-ad6eb.appspot.com', 'unijob-ad6eb.firebasestorage.app');
    await assertSucceeds(setDoc(doc(as('alice'), 'jobs/u2'), newJob('alice', { attachments: [newBucket] })));
    const bad = (id: string) => {
      const g = fbUrl(id);
      return [
        g.replace('firebasestorage.googleapis.com', 'evil.example.com'),
        g.replace('unijob-ad6eb.appspot.com', 'attacker-project.appspot.com'),
        g.replace('unijob-ad6eb.appspot.com', 'unijob-ad6eb.evil.com'),
        g.replace('unijob-ad6eb.appspot.com', 'unijob-ad6eb.appspot.com.evil.com'),
        fbUrl('otherJob'),
        'javascript:alert(1)',
        'https://example.com/a.pdf',
        g.replace('https://', 'http://'),
        g.replace('alt=media&token=00000000-0000-0000-0000-000000000000', 'alt=media&token=zzz'),
        g.replace(`jobs%2F${id}`, `jobs%2F${id}x`),
      ];
    };
    for (let i = 0; i < bad('ub').length; i++) {
      await assertFails(setDoc(doc(as('alice'), `jobs/ub${i}`), newJob('alice', { attachments: [bad(`ub${i}`)[i]] })));
    }
    // update path: same binding to the job id
    const j = doc(as('poster'), 'jobs/job1');
    await assertSucceeds(updateDoc(j, { attachments: [fbUrl('job1')], updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(j, { attachments: [fbUrl('u1')], updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(j, { attachments: ['javascript:alert(1)'], updatedAt: serverTimestamp() }));
  });
  it('attachments: the poster update (updateJob after upload) must keep the same shape', async () => {
    const j = doc(as('poster'), 'jobs/job1');
    await assertSucceeds(updateDoc(j, { attachments: urlsFor('job1', 10), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(j, { attachments: urlsFor('job1', 11), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(j, { attachments: [null], updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(j, { attachments: 'x', updatedAt: serverTimestamp() }));
  });
  it('a legacy job with more than 10 attachments can still be edited when attachments do not change', async () => {
    await seedJob('legacyAtt', { attachments: Array.from({ length: 12 }, (_, i) => `u${i}`) });
    await assertSucceeds(updateDoc(doc(as('poster'), 'jobs/legacyAtt'), { title: 'Mới', updatedAt: serverTimestamp() }));
  });
  it('job create rejects a deadline that is not a timestamp (string, number, map)', async () => {
    await assertFails(setDoc(doc(as('alice'), 'jobs/d4'), newJob('alice', { deadline: '2026-10-17' })));
    await assertFails(setDoc(doc(as('alice'), 'jobs/d5'), newJob('alice', { deadline: 1_760_000_000_000 })));
    await assertFails(setDoc(doc(as('alice'), 'jobs/d6'), newJob('alice', { deadline: { seconds: 1 } })));
  });
  it('job create rejects paymentStatus (server-only) and unknown keys', async () => {
    await assertFails(setDoc(doc(as('alice'), 'jobs/p1'), newJob('alice', { paymentStatus: 'held' })));
    await assertFails(setDoc(doc(as('alice'), 'jobs/p2'), newJob('alice', { extra: 1 })));
  });
  it('job create accepts a realistic full payload', async () => {
    await assertSucceeds(
      setDoc(doc(as('alice'), 'jobs/full'), {
        title: 'Nhập liệu',
        description: 'mô tả',
        category: 'other',
        faculty: 'CSE',
        location: 'online',
        payment: 100000,
        paymentType: 'fixed',
        duration: '2h',
        deadline: inFuture(),
        maxApplicants: 3,
        isUrgent: false,
        isAnonymous: false,
        tags: ['a'],
        attachments: [],
        postedBy: 'alice',
        postedByName: 'Alice',
        postedByPhoto: '',
        status: 'open',
        applicants: [],
        assignedTo: [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
  });
  describe('poster identity (postedByName / postedByPhoto / isAnonymous)', () => {
    const PHOTO = 'https://x.co/poster.png';
    const ANON = { isAnonymous: true, postedByName: 'Ẩn danh', postedByPhoto: '' };
    const REAL = { isAnonymous: false, postedByName: 'Poster', postedByPhoto: PHOTO };
    const create = (id: string, extra: Record<string, unknown>, uid = 'poster') =>
      setDoc(doc(as(uid), `jobs/${id}`), newJob(uid, extra));
    const edit = (id: string, data: Record<string, unknown>) =>
      updateDoc(doc(as('poster'), `jobs/${id}`), { ...data, updatedAt: serverTimestamp() });

    it('create: the name and photo of the own profile are allowed (a missing photoURL counts as empty)', async () => {
      await assertSucceeds(create('i1', REAL));
      await assertSucceeds(create('i2', { isAnonymous: false, postedByName: 'Alice', postedByPhoto: '' }, 'alice'));
    });
    it.each([
      ['another name', { postedByName: 'Phòng Đào tạo HCMUT' }],
      ['another photo', { postedByPhoto: 'https://x.co/logo.png' }],
      ['an empty photo while the profile has one', { postedByPhoto: '' }],
      ['the anonymous label without isAnonymous', { ...ANON, isAnonymous: false }],
      ['isAnonymous with the real name', { ...REAL, isAnonymous: true, postedByPhoto: '' }],
      ['isAnonymous with a photo', { ...ANON, postedByPhoto: PHOTO }],
      ['isAnonymous with a forged name', { ...ANON, postedByName: 'Phòng Đào tạo HCMUT' }],
      ['a non-boolean isAnonymous', { isAnonymous: 'yes' }],
      ['a null name', { postedByName: null }],
    ])('create: denies %s', async (_label, extra) => {
      await assertFails(create('bad', { ...REAL, ...extra }));
      await assertSucceeds(create('bad', REAL)); // sanity: same doc, own identity
    });
    it('create: denies a payload without the name or the photo', async () => {
      for (const key of ['postedByName', 'postedByPhoto']) {
        const payload: Record<string, unknown> = newJob('poster', REAL);
        delete payload[key];
        await assertFails(setDoc(doc(as('poster'), 'jobs/nokey'), payload));
      }
    });
    it('create: an anonymous job is allowed, also for a poster without a profile', async () => {
      await assertSucceeds(create('i3', ANON));
      await assertSucceeds(create('i4', ANON, 'noprofile'));
    });
    it('create: a non-anonymous job needs a profile with a displayName', async () => {
      await assertFails(create('i5', { postedByName: 'X', postedByPhoto: '' }, 'noprofile'));
      await assertFails(create('i5', { postedByName: '', postedByPhoto: '' }, 'noprofile'));
      await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'users/noprofile'), { uid: 'noprofile', stub: true }));
      await assertFails(create('i5', { postedByName: 'X', postedByPhoto: '' }, 'noprofile'));
      await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), 'users/noprofile'), { displayName: 'X' }));
      await assertSucceeds(create('i5', { postedByName: 'X', postedByPhoto: '' }, 'noprofile')); // sanity
    });

    it('update: other fields of a legacy job with a forged, stale or missing identity can still be edited', async () => {
      await seedJob('leg', { postedByName: 'Tên cũ', postedByPhoto: 'https://x.co/old.png', isAnonymous: false });
      await assertSucceeds(edit('leg', { title: 'Mới' }));
      await assertSucceeds(edit('leg', { title: 'Mới 2', postedByName: 'Tên cũ' })); // unchanged value sent again
      await assertSucceeds(edit('leg', { status: 'cancelled' }));
      await assertSucceeds(edit('job1', { title: 'Mới' })); // job1 has none of the three fields
    });
    it.each([
      ['a forged name', { postedByName: 'Phòng Đào tạo HCMUT' }],
      ['a forged photo', { postedByPhoto: 'https://x.co/logo.png' }],
      ['isAnonymous alone (the real name stays)', { isAnonymous: true }],
      ['isAnonymous with a forged name', { ...ANON, postedByName: 'Phòng Đào tạo HCMUT' }],
      ['a removed name', { postedByName: deleteField() }],
      ['a removed photo', { postedByPhoto: deleteField() }],
      ['a forged name next to a normal edit', { title: 'Mới', postedByName: 'Phòng Đào tạo HCMUT' }],
    ])('update: denies %s', async (_label, data) => {
      await seedJob('real', REAL);
      await assertFails(edit('real', data));
      await assertSucceeds(edit('real', { title: 'Mới' })); // sanity
    });
    it('update: an anonymous job cannot be flipped to non-anonymous while keeping the anonymous label', async () => {
      await seedJob('an', ANON);
      await assertFails(edit('an', { isAnonymous: false }));
      await assertFails(edit('an', { isAnonymous: false, postedByName: 'Bob', postedByPhoto: '' }));
      await assertFails(edit('an', { isAnonymous: deleteField() }));
      await assertSucceeds(edit('an', REAL));
    });
    it('update: switching to anonymous and refreshing a stale identity from the profile are allowed', async () => {
      await seedJob('sw', REAL);
      await assertSucceeds(edit('sw', ANON));
      await seedJob('st', { ...REAL, postedByName: 'Tên cũ' });
      await assertSucceeds(edit('st', { postedByName: 'Poster' }));
    });
    it('update: the identity cannot be forged in the accept write', async () => {
      await seedJob('acc', REAL);
      await env.withSecurityRulesDisabled((ctx) =>
        setDoc(doc(ctx.firestore(), 'applications/acc_carol'), { jobId: 'acc', applicantId: 'carol', status: 'accepted' }));
      const accept = { assignedTo: ['carol'], status: 'in-progress' };
      await assertFails(edit('acc', { ...accept, postedByName: 'Phòng Đào tạo HCMUT' }));
      await assertSucceeds(edit('acc', accept)); // sanity
    });
  });
  describe('agreed work (title, description, category, duration) is frozen once the job leaves open', () => {
    const AGREED = { title: 'T', description: 'D', category: 'other', duration: '2h' };
    const CHANGES: [string, unknown][] = [['title', 'Mới'], ['description', 'Mới'], ['category', 'it'], ['duration', '9h']];
    const edit = (id: string, data: Record<string, unknown>) =>
      updateDoc(doc(as('poster'), `jobs/${id}`), { ...data, updatedAt: serverTimestamp() });
    it.each(CHANGES)('the poster can change %s while the job is open', async (field, value) => {
      await seedJob('fz', AGREED);
      await assertSucceeds(edit('fz', { [field]: value }));
    });
    it.each(['in-progress', 'completed', 'cancelled'])('a job that is %s: none of them changes, other fields still do', async (status) => {
      await seedJob('fz', { ...AGREED, status, assignedTo: ['carol'] });
      for (const [field, value] of CHANGES) {
        await assertFails(edit('fz', { [field]: value }));
        await assertFails(edit('fz', { [field]: deleteField() }));
      }
      await assertSucceeds(edit('fz', { ...AGREED, location: 'Mới' })); // sanity: same values sent again
    });
    it.each(CHANGES)('%s cannot change in the write that accepts or cancels', async (field, value) => {
      await seedJob('fz', AGREED);
      await env.withSecurityRulesDisabled((ctx) =>
        setDoc(doc(ctx.firestore(), 'applications/fz_carol'), { jobId: 'fz', applicantId: 'carol', status: 'accepted' }));
      const accept = { assignedTo: ['carol'], status: 'in-progress' };
      await assertFails(edit('fz', { ...accept, [field]: value }));
      await assertFails(edit('fz', { status: 'cancelled', [field]: value }));
      await assertSucceeds(edit('fz', accept)); // sanity
    });
  });
  // The rules engine aborts (denies) above 1000 expressions or 10 document reads per request.
  describe('the largest legitimate writes stay under the rules limits', () => {
    const REAL = { isAnonymous: false, postedByName: 'Poster', postedByPhoto: 'https://x.co/poster.png' };
    it('create with every field and 10 attachments', async () => {
      await assertSucceeds(setDoc(doc(as('poster'), 'jobs/big'), newJob('poster', {
        ...REAL, description: 'd', category: 'other', faculty: 'CSE', location: 'online', isUrgent: true, payment: 1, paymentType: 'fixed',
        duration: '2h', deadline: inFuture(), maxApplicants: 3, tags: ['a'], attachments: urlsFor('big', 10), updatedAt: serverTimestamp(),
      })));
    });
    it('poster update of every editable field, and the accept write with every compatible field', async () => {
      await seedJob('big', { payment: 1, paymentType: 'fixed', deadline: inFuture(), isAnonymous: true, postedByName: 'Ẩn danh', postedByPhoto: '' });
      const later = (days: number) => Timestamp.fromMillis(Date.now() + days * 86_400_000);
      const ref = doc(as('poster'), 'jobs/big');
      await assertSucceeds(updateDoc(ref, {
        ...REAL, title: 'Mới', description: 'Mới', category: 'it', duration: '9h', payment: 2, deadline: later(5), attachments: urlsFor('big', 10), updatedAt: serverTimestamp(),
      }));
      await env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'applications/big_carol'), { jobId: 'big', applicantId: 'carol', status: 'accepted' });
        await updateDoc(doc(ctx.firestore(), 'jobs/big'), { postedByName: 'Tên cũ', attachments: [] });
      });
      await assertSucceeds(updateDoc(ref, {
        ...REAL, location: 'Mới', deadline: later(9), attachments: urlsFor('big', 10), assignedTo: ['carol'], status: 'in-progress',
        updatedAt: serverTimestamp(),
      }));
    });
    it('accept batch that rejects 60 other applications', async () => {
      const others = Array.from({ length: 60 }, (_, i) => `w${i}`);
      await env.withSecurityRulesDisabled(async (ctx) => {
        const seed = writeBatch(ctx.firestore());
        for (const uid of ['carol', ...others]) {
          seed.set(doc(ctx.firestore(), `applications/job1_${uid}`), { jobId: 'job1', applicantId: uid, status: 'pending' });
        }
        await seed.commit();
      });
      const db = as('poster');
      const batch = writeBatch(db);
      batch.update(doc(db, 'applications/job1_carol'), { status: 'accepted', updatedAt: serverTimestamp() });
      batch.update(doc(db, 'jobs/job1'), { assignedTo: ['carol'], status: 'in-progress', updatedAt: serverTimestamp() });
      for (const uid of others) batch.update(doc(db, `applications/job1_${uid}`), { status: 'rejected', updatedAt: serverTimestamp() });
      await assertSucceeds(batch.commit());
    });
  });
  it('applying requires an open job; withdrawing works in any status', async () => {
    await seedJob('done', { status: 'completed' });
    await seedJob('busy', { status: 'in-progress' });
    await assertFails(
      updateDoc(doc(as('alice'), 'jobs/done'), { applicants: ['carol', 'alice'], updatedAt: serverTimestamp() }),
    );
    await assertSucceeds(
      updateDoc(doc(as('carol'), 'jobs/busy'), { applicants: [], updatedAt: serverTimestamp() }),
    );
  });
  it('a non-poster cannot forge updatedAt', async () => {
    await assertFails(
      updateDoc(doc(as('alice'), 'jobs/job1'), {
        applicants: ['carol', 'alice'],
        updatedAt: Timestamp.fromMillis(Date.now() + 86_400_000),
      }),
    );
  });
  it('applicants list must be exactly old +/- the caller', async () => {
    const j = doc(as('alice'), 'jobs/job1');
    await assertFails(updateDoc(j, { applicants: ['carol', 'alice', 'alice'] }));
    await assertFails(updateDoc(doc(as('carol'), 'jobs/job1'), { applicants: ['carol', 'carol'] }));
    await assertFails(updateDoc(j, { applicants: ['alice'] }));
    await assertFails(updateDoc(j, { applicants: ['alice', 'bob'] }));
  });
  it('only the poster can delete a job', async () => {
    await assertFails(deleteDoc(doc(as('alice'), 'jobs/job1')));
    await assertSucceeds(deleteDoc(doc(as('poster'), 'jobs/job1')));
  });
});

describe('applications', () => {
  // applicantName / applicantPhoto must equal users/{uid}
  const NAMES: Record<string, string> = { alice: 'Alice', bob: 'Bob', poster: 'Poster', carol: 'Carol', dave: 'Dave', erin: 'Erin' };
  const setProfile = (uid: string, data: Record<string, unknown>) =>
    env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), `users/${uid}`), { uid, ...data }));
  const body = (over: Record<string, unknown> = {}) => ({
    jobId: 'job1',
    applicantId: 'alice',
    applicantName: NAMES[String(over.applicantId ?? 'alice')],
    applicantPhoto: '',
    message: 'Em muốn làm',
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...over,
  });
  const ref = (uid: string, id: string) => doc(as(uid), `applications/${id}`);
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      for (const uid of ['carol', 'dave', 'erin']) await setDoc(doc(db, `users/${uid}`), { uid, displayName: NAMES[uid] });
      await setDoc(doc(db, 'jobs/done'), { title: 'Xong', postedBy: 'poster', applicants: [], status: 'completed' });
      await setDoc(doc(db, 'applications/job1_alice'), { jobId: 'job1', applicantId: 'alice', status: 'pending' });
      await setDoc(doc(db, 'applications/job1_bob'), { jobId: 'job1', applicantId: 'bob', status: 'rejected' });
    });
  });
  it('a user can create a pending application with id jobId_uid', async () => {
    await assertSucceeds(setDoc(ref('carol', 'job1_carol'), body({ applicantId: 'carol' })));
  });
  it('a wrong or auto-generated document id is denied', async () => {
    await assertFails(setDoc(ref('carol', 'random1'), body({ applicantId: 'carol' })));
    await assertFails(setDoc(ref('carol', 'job1_alice'), body({ applicantId: 'carol' })));
  });
  it('a second create on the same id is denied', async () => {
    await assertSucceeds(setDoc(ref('carol', 'job1_carol'), body({ applicantId: 'carol' })));
    await assertFails(setDoc(ref('carol', 'job1_carol'), body({ applicantId: 'carol' })));
  });
  it('a user cannot create an application on behalf of someone else', async () => {
    await assertFails(setDoc(ref('carol', 'job1_bob2'), body({ applicantId: 'bob' })));
    await assertFails(setDoc(ref('carol', 'job1_bob'), body({ applicantId: 'bob' })));
  });
  it('create with a status other than pending is denied', async () => {
    await assertFails(setDoc(ref('carol', 'job1_carol'), body({ applicantId: 'carol', status: 'accepted' })));
    await assertFails(setDoc(ref('carol', 'job1_carol'), body({ applicantId: 'carol', status: 'rejected' })));
    const noStatus: Record<string, unknown> = body({ applicantId: 'carol' });
    delete noStatus.status;
    await assertFails(setDoc(ref('carol', 'job1_carol'), noStatus));
  });
  it('an application to a non-existent job is denied', async () => {
    await assertFails(setDoc(ref('carol', 'nope_carol'), body({ applicantId: 'carol', jobId: 'nope' })));
  });
  it('an application to a job that is not open is denied', async () => {
    await assertFails(setDoc(ref('carol', 'done_carol'), body({ applicantId: 'carol', jobId: 'done' })));
  });
  it('the poster cannot apply to their own job', async () => {
    await assertFails(setDoc(ref('poster', 'job1_poster'), body({ applicantId: 'poster', applicantPhoto: 'https://x.co/poster.png' })));
  });
  it('create with an extra key is denied', async () => {
    await assertFails(setDoc(ref('carol', 'job1_carol'), body({ applicantId: 'carol', isAdmin: true })));
  });
  it('create with a message over 1000 chars is denied', async () => {
    await assertSucceeds(setDoc(ref('carol', 'job1_carol'), body({ applicantId: 'carol', message: 'a'.repeat(1000) })));
    await assertFails(setDoc(ref('dave', 'job1_dave'), body({ applicantId: 'dave', message: 'a'.repeat(1001) })));
  });
  // the profile holds the same value each time, so only the type or length check can deny
  it('create with an applicantName over 100 chars or a non-string is denied', async () => {
    for (const [applicantName, ok] of [['a'.repeat(100), true], ['a'.repeat(101), false], [5, false]] as const) {
      await env.withSecurityRulesDisabled((ctx) => deleteDoc(doc(ctx.firestore(), 'applications/job1_carol')));
      await setProfile('carol', { displayName: applicantName });
      const write = setDoc(ref('carol', 'job1_carol'), body({ applicantId: 'carol', applicantName }));
      await (ok ? assertSucceeds(write) : assertFails(write));
    }
  });
  it('applicantPhoto must be empty or an https url of at most 2048 chars', async () => {
    for (const [applicantPhoto, ok] of [
      ['', true], ['https://x.co/a.png', true], ['https://x.co/' + 'a'.repeat(2035), true],
      ['https://x.co/' + 'a'.repeat(2036), false], [5, false], ['javascript:alert(1)', false], ['http://x.co/a.png', false],
    ] as const) {
      await env.withSecurityRulesDisabled((ctx) => deleteDoc(doc(ctx.firestore(), 'applications/job1_carol')));
      await setProfile('carol', { displayName: 'Carol', photoURL: applicantPhoto });
      const write = setDoc(ref('carol', 'job1_carol'), body({ applicantId: 'carol', applicantPhoto }));
      await (ok ? assertSucceeds(write) : assertFails(write));
    }
  });
  it.each([
    ['another name', { applicantName: 'Phòng Đào tạo HCMUT' }],
    ['an empty name', { applicantName: '' }],
    ['another photo', { applicantPhoto: 'https://x.co/logo.png' }],
    ['no photo while the profile has one', { applicantPhoto: '' }],
  ])('create: denies %s than the profile has', async (_label, over) => {
    await setProfile('carol', { displayName: 'Carol', photoURL: 'https://x.co/carol.png' });
    const own = body({ applicantId: 'carol', applicantPhoto: 'https://x.co/carol.png' });
    await assertFails(setDoc(ref('carol', 'job1_carol'), { ...own, ...over }));
    await assertSucceeds(setDoc(ref('carol', 'job1_carol'), own)); // sanity
  });
  it('a stub without a name or photo can apply with empty strings, not with a made-up name', async () => {
    await setProfile('carol', { stub: true });
    await assertFails(setDoc(ref('carol', 'job1_carol'), body({ applicantId: 'carol', applicantName: 'Carol' })));
    await assertSucceeds(setDoc(ref('carol', 'job1_carol'), body({ applicantId: 'carol', applicantName: '' })));
  });
  it('a user can get their own missing application id but not another users', async () => {
    await assertSucceeds(getDoc(ref('carol', 'job1_carol')));
    await assertFails(getDoc(ref('carol', 'job1_bob2')));
    await assertFails(getDoc(ref('carol', 'job1_dave')));
  });
  it('apply batch (application create + applicants arrayUnion) succeeds on an open job', async () => {
    const db = as('dave');
    const batch = writeBatch(db);
    batch.set(doc(db, 'applications/job1_dave'), body({ applicantId: 'dave' }));
    batch.update(doc(db, 'jobs/job1'), { applicants: ['carol', 'dave'], updatedAt: serverTimestamp() });
    await assertSucceeds(batch.commit());
  });
  it('apply batch stays within the rules limits on a full-size job and application', async () => {
    const applicants = Array.from({ length: 200 }, (_, i) => `applicant${i}`);
    await setProfile('dave', { displayName: 'D'.repeat(100), photoURL: 'https://x.co/' + 'a'.repeat(2035) });
    await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), 'jobs/job1'), { applicants }));
    const db = as('dave');
    const batch = writeBatch(db);
    batch.set(doc(db, 'applications/job1_dave'), body({ applicantId: 'dave', applicantName: 'D'.repeat(100), applicantPhoto: 'https://x.co/' + 'a'.repeat(2035), message: 'm'.repeat(1000) }));
    batch.update(doc(db, 'jobs/job1'), { applicants: arrayUnion('dave'), updatedAt: serverTimestamp() });
    await assertSucceeds(batch.commit());
  });
  it('apply batch on a completed job is denied entirely', async () => {
    const db = as('dave');
    const batch = writeBatch(db);
    batch.set(doc(db, 'applications/done_dave'), body({ applicantId: 'dave', jobId: 'done' }));
    batch.update(doc(db, 'jobs/done'), { applicants: ['dave'], updatedAt: serverTimestamp() });
    await assertFails(batch.commit());
    await env.withSecurityRulesDisabled(async (ctx) => {
      const snap = await getDoc(doc(ctx.firestore(), 'applications/done_dave'));
      if (snap.exists()) throw new Error('application must not be written');
    });
  });
  it('accept batch (application accepted + job assigned) by the poster succeeds', async () => {
    const db = as('poster');
    const batch = writeBatch(db);
    batch.update(doc(db, 'applications/job1_alice'), { status: 'accepted', updatedAt: serverTimestamp() });
    batch.update(doc(db, 'jobs/job1'), { assignedTo: ['alice'], status: 'in-progress', updatedAt: serverTimestamp() });
    await assertSucceeds(batch.commit());
  });
  it('accept batch that also rejects the other pending applications succeeds', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'applications/job1_dave'), { jobId: 'job1', applicantId: 'dave', status: 'pending' });
      await setDoc(doc(db, 'applications/job1_erin'), { jobId: 'job1', applicantId: 'erin', status: 'pending' });
    });
    const db = as('poster');
    const batch = writeBatch(db);
    batch.update(doc(db, 'applications/job1_alice'), { status: 'accepted', updatedAt: serverTimestamp() });
    batch.update(doc(db, 'jobs/job1'), { assignedTo: ['alice'], status: 'in-progress', updatedAt: serverTimestamp() });
    batch.update(doc(db, 'applications/job1_dave'), { status: 'rejected', updatedAt: serverTimestamp() });
    batch.update(doc(db, 'applications/job1_erin'), { status: 'rejected', updatedAt: serverTimestamp() });
    await assertSucceeds(batch.commit());
  });
  it("accept batch that rejects an application of a job the caller does not own, or that is not open, is denied", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'jobs/theirs'), { title: 'x', postedBy: 'mallory', applicants: ['dave'], status: 'open' });
      await setDoc(doc(db, 'applications/theirs_dave'), { jobId: 'theirs', applicantId: 'dave', status: 'pending' });
      await setDoc(doc(db, 'jobs/busy'), { title: 'x', postedBy: 'poster', applicants: [], assignedTo: ['bob'], status: 'in-progress' });
      await setDoc(doc(db, 'applications/busy_dave'), { jobId: 'busy', applicantId: 'dave', status: 'pending' });
    });
    for (const other of ['theirs_dave', 'busy_dave']) {
      const db = as('poster');
      const batch = writeBatch(db);
      batch.update(doc(db, 'applications/job1_alice'), { status: 'accepted', updatedAt: serverTimestamp() });
      batch.update(doc(db, 'jobs/job1'), { assignedTo: ['alice'], status: 'in-progress', updatedAt: serverTimestamp() });
      batch.update(doc(db, `applications/${other}`), { status: 'rejected', updatedAt: serverTimestamp() });
      await assertFails(batch.commit());
    }
  });
  it('accept batch assigning a uid whose application is not accepted in the batch is denied', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'applications/job1_zed'), { jobId: 'job1', applicantId: 'zed', status: 'pending' });
    });
    const db = as('poster');
    const batch = writeBatch(db);
    batch.update(doc(db, 'applications/job1_alice'), { status: 'accepted', updatedAt: serverTimestamp() });
    batch.update(doc(db, 'jobs/job1'), { assignedTo: ['zed'], status: 'in-progress', updatedAt: serverTimestamp() });
    await assertFails(batch.commit());
  });
  it('create with a forged updatedAt is denied', async () => {
    await assertFails(
      setDoc(ref('carol', 'job1_carol'), body({ applicantId: 'carol', updatedAt: Timestamp.fromDate(new Date('2020-01-01')) }))
    );
  });
  it('create with a forged createdAt is denied', async () => {
    await assertFails(
      setDoc(ref('carol', 'job1_carol'), body({ applicantId: 'carol', createdAt: Timestamp.fromDate(new Date('2020-01-01')) }))
    );
  });
  it('the poster can accept a pending application', async () => {
    await assertSucceeds(updateDoc(ref('poster', 'job1_alice'), { status: 'accepted', updatedAt: serverTimestamp() }));
  });
  it('the poster cannot change a decided application', async () => {
    await assertFails(updateDoc(ref('poster', 'job1_bob'), { status: 'accepted', updatedAt: serverTimestamp() }));
  });
  it('the poster cannot forge updatedAt', async () => {
    await assertFails(
      updateDoc(ref('poster', 'job1_alice'), { status: 'accepted', updatedAt: Timestamp.fromDate(new Date('2020-01-01')) })
    );
  });
  it('the poster cannot change applicantId together with status', async () => {
    await assertFails(
      updateDoc(ref('poster', 'job1_alice'), { status: 'accepted', applicantId: 'bob', updatedAt: serverTimestamp() })
    );
  });
  it('the poster cannot set an invalid status', async () => {
    await assertFails(updateDoc(ref('poster', 'job1_alice'), { status: 'pending', updatedAt: serverTimestamp() }));
  });
  it('the poster cannot decide an application on an in-progress or completed job', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'jobs/busy'), { title: 'Dang lam', postedBy: 'poster', applicants: [], assignedTo: ['bob'], status: 'in-progress' });
      await setDoc(doc(db, 'applications/busy_alice'), { jobId: 'busy', applicantId: 'alice', status: 'pending' });
      await setDoc(doc(db, 'applications/done_alice'), { jobId: 'done', applicantId: 'alice', status: 'pending' });
    });
    for (const id of ['busy_alice', 'done_alice']) {
      await assertFails(updateDoc(ref('poster', id), { status: 'rejected', updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(ref('poster', id), { status: 'accepted', updatedAt: serverTimestamp() }));
    }
  });
  it('the poster can reject a pending application on an open job', async () => {
    await assertSucceeds(updateDoc(ref('poster', 'job1_alice'), { status: 'rejected', updatedAt: serverTimestamp() }));
  });
  it('the applicant and outsiders cannot update the application', async () => {
    await assertFails(updateDoc(ref('alice', 'job1_alice'), { status: 'accepted', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref('mallory', 'job1_alice'), { status: 'accepted', updatedAt: serverTimestamp() }));
  });
  it('the applicant and the poster can read; outsiders cannot', async () => {
    await assertSucceeds(getDoc(ref('alice', 'job1_alice')));
    await assertSucceeds(getDoc(ref('poster', 'job1_alice')));
    await assertFails(getDoc(ref('mallory', 'job1_alice')));
  });
});

describe('payments', () => {
  // Since slice 4 only the server writes payments (escrow triggers, disputePayment callable).
  const pay = (uid: string, id = 'pay1') => doc(as(uid), `payments/${id}`);
  const forged = { jobId: 'job1', payerId: 'poster', payeeId: 'mallory', amount: 9_999_999, status: 'released' };

  it('a third party cannot read a payment', async () => {
    await assertFails(getDoc(pay('mallory')));
  });
  it('payer and payee can read the payment', async () => {
    await assertSucceeds(getDoc(pay('poster')));
    await assertSucceeds(getDoc(pay('worker')));
  });
  it('the payee cannot release escrow to themselves', async () => {
    await assertSucceeds(getDoc(pay('worker'))); // sanity: worker is the payee of pay1
    await assertFails(updateDoc(pay('worker'), { status: 'released' }));
    await assertFails(updateDoc(pay('worker'), { status: 'released', releasedAt: serverTimestamp() }));
  });
  it('clients cannot create payments for other people', async () => {
    await assertFails(setDoc(pay('mallory', 'forged'), forged));
    await assertFails(setDoc(pay('mallory', 'job1_mallory'), { ...forged, status: 'held' }));
    // sanity: the same document written server-side is valid and readable by its payee
    await env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'payments/job1_mallory'), { ...forged, status: 'held', source: 'server' }),
    );
    await assertSucceeds(getDoc(pay('mallory', 'job1_mallory')));
  });
  it('the payload the old web client sent (createPayment) is denied, even for the payer', async () => {
    await assertFails(
      setDoc(pay('poster', 'job1_carol'), {
        jobId: 'job1', jobTitle: 'Nhập liệu', payerId: 'poster', payeeId: 'carol', amount: 100_000,
        platformFee: 5_000, netAmount: 95_000, status: 'held', method: 'platform_escrow', note: '',
        createdAt: serverTimestamp(), heldAt: serverTimestamp(), releasedAt: null,
      }),
    );
  });
  it('the payer cannot change status or amount', async () => {
    await assertSucceeds(getDoc(pay('poster'))); // sanity
    await assertFails(updateDoc(pay('poster'), { status: 'refunded' }));
    await assertFails(updateDoc(pay('poster'), { status: 'released' }));
    await assertFails(updateDoc(pay('poster'), { amount: 1 }));
  });
  it('neither side can mark a payment disputed directly (only the disputePayment callable)', async () => {
    await assertFails(updateDoc(pay('worker'), { status: 'disputed' }));
    await assertFails(updateDoc(pay('poster'), { status: 'disputed', disputeReason: 'Không làm đúng yêu cầu' }));
  });
  it('nobody deletes a payment', async () => {
    await assertSucceeds(getDoc(pay('poster'))); // sanity
    for (const uid of ['poster', 'worker', 'mallory']) await assertFails(deleteDoc(pay(uid)));
  });
  it('payer and payee can list their own payments (getPaymentsByUser, legacy fallback in getPaymentForJob)', async () => {
    const col = (uid: string) => collection(as(uid), 'payments');
    await assertSucceeds(getDocs(query(col('poster'), where('payerId', '==', 'poster'))));
    await assertSucceeds(getDocs(query(col('poster'), where('jobId', '==', 'job1'), where('payerId', '==', 'poster'))));
    await assertSucceeds(getDocs(query(col('worker'), where('jobId', '==', 'job1'), where('payeeId', '==', 'worker'))));
  });
  it('a jobId-only query is denied (rules are not filters), and a missing payment reads as denied', async () => {
    await assertFails(getDocs(query(collection(as('poster'), 'payments'), where('jobId', '==', 'job1'))));
    await assertFails(getDoc(pay('poster', 'job1_nobody')));
  });
});

describe('jobCompletions', () => {
  // Since slice 5 only the confirmCompletion callable writes completions (Admin SDK). Clients only get jobCompletions/{jobId}.
  const fresh = (jobId: string) => ({ jobId, workerConfirmed: false, posterConfirmed: false, completedAt: null, status: 'pending' });
  const server = (jobId: string) => ({ ...fresh(jobId), source: 'server', createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  const job = (status: string) => ({ title: 'x', postedBy: 'poster', applicants: ['worker'], assignedTo: ['worker'], status });
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'jobs/cjob'), job('in-progress'));
      await setDoc(doc(db, 'jobs/newjob'), job('in-progress'));
      await setDoc(doc(db, 'jobs/pdjob'), job('in-progress'));
      await setDoc(doc(db, 'jobs/wdjob'), job('in-progress'));
      await setDoc(doc(db, 'jobs/donejob'), job('completed'));
      await setDoc(doc(db, 'jobs/xjob'), job('cancelled'));
      await setDoc(doc(db, 'jobCompletions/cjob'), fresh('cjob'));
      await setDoc(doc(db, 'jobCompletions/pdjob'), { ...fresh('pdjob'), posterConfirmed: true });
      await setDoc(doc(db, 'jobCompletions/wdjob'), { ...fresh('wdjob'), workerConfirmed: true });
      await setDoc(doc(db, 'jobCompletions/xjob'), { ...fresh('xjob'), posterConfirmed: true });
    });
  });

  it('no client can create a completion, not even the assigned worker (the old createJobCompletion payload)', async () => {
    for (const uid of ['worker', 'poster', 'mallory']) {
      await assertFails(setDoc(doc(as(uid), 'jobCompletions/newjob'), fresh('newjob')));
      await assertFails(setDoc(doc(as(uid), 'jobCompletions/newjob'), server('newjob')));
    }
    await assertFails(setDoc(doc(as('worker'), 'jobCompletions/newjob'), { ...fresh('newjob'), workerConfirmed: true }));
    await assertSucceeds(getDoc(doc(as('worker'), 'jobCompletions/newjob'))); // sanity: the worker is a member of newjob
  });
  it('neither side can confirm its own flag (the old confirmCompletion first-confirmer writes)', async () => {
    await assertFails(updateDoc(doc(as('worker'), 'jobCompletions/cjob'), { workerConfirmed: true }));
    await assertFails(updateDoc(doc(as('poster'), 'jobCompletions/cjob'), { posterConfirmed: true }));
    await assertSucceeds(getDoc(doc(as('worker'), 'jobCompletions/cjob'))); // sanity
    await assertSucceeds(getDoc(doc(as('poster'), 'jobCompletions/cjob'))); // sanity
  });
  it('the old second-confirmer writes are denied (worker last and poster last)', async () => {
    await assertFails(
      updateDoc(doc(as('worker'), 'jobCompletions/pdjob'), { workerConfirmed: true, status: 'confirmed', completedAt: serverTimestamp() }),
    );
    await assertFails(
      updateDoc(doc(as('poster'), 'jobCompletions/wdjob'), { posterConfirmed: true, status: 'confirmed', completedAt: serverTimestamp() }),
    );
    await assertSucceeds(getDoc(doc(as('poster'), 'jobCompletions/wdjob'))); // sanity
  });
  it('outsiders cannot confirm or forge a completion', async () => {
    await assertFails(updateDoc(doc(as('mallory'), 'jobCompletions/cjob'), { posterConfirmed: true, status: 'confirmed' }));
    await assertFails(updateDoc(doc(as('mallory'), 'jobCompletions/c1'), { workerConfirmed: true }));
    await assertFails(setDoc(doc(as('mallory'), 'jobCompletions/random-id'), fresh('newjob')));
  });
  it('a server-written completion cannot be reopened, re-stamped or have source changed', async () => {
    await env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'jobCompletions/cjob'), { ...server('cjob'), workerConfirmed: true, posterConfirmed: true, status: 'confirmed' }),
    );
    const ref = doc(as('poster'), 'jobCompletions/cjob');
    await assertSucceeds(getDoc(ref)); // sanity
    await assertFails(updateDoc(ref, { status: 'pending' }));
    await assertFails(updateDoc(ref, { completedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { source: 'client' }));
    await assertFails(updateDoc(doc(as('worker'), 'jobCompletions/cjob'), { posterConfirmed: false }));
  });
  it('only the poster and the assigned worker can get a completion (getJobCompletion)', async () => {
    await assertFails(getDoc(doc(as('mallory'), 'jobCompletions/cjob')));
    await assertFails(getDoc(doc(anon(), 'jobCompletions/cjob')));
    await assertSucceeds(getDoc(doc(as('worker'), 'jobCompletions/cjob')));
    await assertSucceeds(getDoc(doc(as('poster'), 'jobCompletions/cjob')));
    // a member can check that no completion exists yet (getJobCompletion returns null)
    await assertSucceeds(getDoc(doc(as('worker'), 'jobCompletions/newjob')));
    await assertFails(getDoc(doc(as('mallory'), 'jobCompletions/newjob')));
  });
  it('listing completions is denied, even filtered by jobId', async () => {
    await assertFails(getDocs(collection(as('poster'), 'jobCompletions')));
    await assertFails(getDocs(query(collection(as('poster'), 'jobCompletions'), where('jobId', '==', 'cjob'))));
  });
  it('nobody can delete a completion', async () => {
    await assertFails(deleteDoc(doc(as('poster'), 'jobCompletions/cjob')));
    await assertFails(deleteDoc(doc(as('worker'), 'jobCompletions/cjob')));
  });
});

describe('workHistory', () => {
  // Since slice 5 only the confirmCompletion callable writes workHistory/{jobId}_{worker}.
  const entry = { user1: 'poster', user2: 'worker', jobId: 'cjob', jobTitle: 'x', category: 'it' };
  beforeEach(async () => {
    await env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'workHistory/cjob_worker'), { ...entry, completedAt: serverTimestamp(), source: 'server' }),
    );
  });
  it('no client can create work history (the old recordWorkHistory payload, any id)', async () => {
    for (const uid of ['poster', 'worker', 'mallory']) {
      await assertFails(setDoc(doc(as(uid), `workHistory/forged_${uid}`), { ...entry, completedAt: Timestamp.now() }));
      await assertFails(setDoc(doc(as(uid), 'workHistory/newjob_worker'), { ...entry, jobId: 'newjob', completedAt: serverTimestamp(), source: 'server' }));
    }
  });
  it('signed-in users read work history; signed-out cannot', async () => {
    await assertSucceeds(getDoc(doc(as('mallory'), 'workHistory/cjob_worker')));
    await assertSucceeds(getDocs(query(collection(as('poster'), 'workHistory'), where('user1', '==', 'poster'))));
    await assertFails(getDoc(doc(anon(), 'workHistory/cjob_worker')));
  });
  it('nobody updates or deletes work history', async () => {
    await assertFails(updateDoc(doc(as('poster'), 'workHistory/cjob_worker'), { jobTitle: 'sửa' }));
    await assertFails(deleteDoc(doc(as('worker'), 'workHistory/cjob_worker')));
  });
});

describe('notifications', () => {
  it('the owner can read their notification; others cannot', async () => {
    await assertSucceeds(getDoc(doc(as('alice'), 'notifications/n1')));
    await assertFails(getDoc(doc(as('bob'), 'notifications/n1')));
  });
  it('users cannot create notifications for other users', async () => {
    const payload = { userId: 'alice', type: 'new_application', message: 'spam', read: false };
    await assertFails(setDoc(doc(as('mallory'), 'notifications/spam'), payload));
    // sanity: the same document written server-side (Admin SDK bypasses rules) is valid and readable by its owner
    await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'notifications/spam'), { ...payload, source: 'server' }));
    await assertSucceeds(getDoc(doc(as('alice'), 'notifications/spam')));
  });
  it('clients cannot create notifications, not even for themselves (the server sends every notification)', async () => {
    await assertFails(setDoc(doc(as('bob'), 'notifications/client-made'), { userId: 'alice', message: 'hi', read: false }));
    await assertFails(setDoc(doc(as('alice'), 'notifications/self-made'), { userId: 'alice', message: 'hi', read: false }));
  });
  it('clients can never set source on create (reserved for server-written notifications)', async () => {
    await assertFails(setDoc(doc(as('mallory'), 'notifications/forged'), { userId: 'alice', message: 'x', read: false, source: 'server' }));
    await assertFails(setDoc(doc(as('alice'), 'notifications/forged-own'), { userId: 'alice', message: 'x', read: false, source: 'client' }));
  });
  it('the payload the old web client sent is denied', async () => {
    await assertFails(
      setDoc(doc(as('bob'), 'notifications/client-shaped'), {
        userId: 'alice',
        type: 'new_application',
        message: 'Có ứng viên mới',
        read: false,
        jobId: 'job1',
        jobTitle: 'Nhập liệu',
        fromName: 'Bob',
        createdAt: serverTimestamp(),
      }),
    );
  });
  it('clients cannot set source even to null', async () => {
    await assertFails(setDoc(doc(as('bob'), 'notifications/null-source'), { userId: 'alice', message: 'x', read: false, source: null }));
  });
  it('a client cannot squat a server id {type}_{id}, and cannot add source to a legacy squatted doc', async () => {
    await assertFails(setDoc(doc(as('mallory'), 'notifications/new_application_app8'), { userId: 'mallory', type: 'new_application', message: 'giả mạo', read: false }));
    await env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'notifications/new_application_app9'), { userId: 'mallory', type: 'new_application', message: 'giả mạo', read: false }),
    );
    const squat = doc(as('mallory'), 'notifications/new_application_app9');
    await assertSucceeds(getDoc(squat)); // sanity: the legacy doc is mallory's
    await assertFails(updateDoc(squat, { source: 'server' }));
    await assertFails(updateDoc(squat, { read: true, source: 'server' }));
    await assertFails(setDoc(squat, { userId: 'mallory', type: 'new_application', message: 'giả mạo', read: true, source: 'server' }));
  });
  it('the owner cannot add source through an update', async () => {
    await assertFails(updateDoc(doc(as('alice'), 'notifications/n1'), { read: true, source: 'server' }));
  });
  it('the owner can mark their notification read', async () => {
    await assertSucceeds(updateDoc(doc(as('alice'), 'notifications/n1'), { read: true }));
  });
  it('the owner cannot change message or userId, or un-read', async () => {
    await assertFails(updateDoc(doc(as('alice'), 'notifications/n1'), { message: 'edited' }));
    await assertFails(updateDoc(doc(as('alice'), 'notifications/n1'), { userId: 'bob' }));
    await assertFails(updateDoc(doc(as('alice'), 'notifications/n1'), { read: true, message: 'edited' }));
    await assertFails(updateDoc(doc(as('alice'), 'notifications/n1'), { read: false }));
  });
  it('deleting the read field is denied', async () => {
    await assertFails(updateDoc(doc(as('alice'), 'notifications/n1'), { read: deleteField() }));
  });
  it('another user cannot mark it read', async () => {
    await assertFails(updateDoc(doc(as('bob'), 'notifications/n1'), { read: true }));
  });

});

describe('ratings', () => {
  const rid = 'rjob_poster_worker';
  const base = {
    jobId: 'rjob',
    fromUserId: 'poster',
    toUserId: 'worker',
    score: 5,
    comment: 'tot',
    type: 'poster-to-worker',
  };
  const rate = (uid: string, id: string, over: Record<string, unknown> = {}) =>
    setDoc(doc(as(uid), `ratings/${id}`), { ...base, createdAt: serverTimestamp(), ...over });

  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'jobs/rjob'), {
        title: 'Xong',
        postedBy: 'poster',
        applicants: ['worker'],
        assignedTo: ['worker'],
        status: 'completed',
      });
      await setDoc(doc(db, 'workHistory/rjob_worker'), { jobId: 'rjob', userId: 'worker', source: 'server', serverVersion: 'completion-v1' });
      // completed under the old rules by the client: no server work history
      await setDoc(doc(db, 'jobs/legacyjob'), {
        title: 'Cu',
        postedBy: 'poster',
        applicants: ['worker'],
        assignedTo: ['worker'],
        status: 'completed',
      });
      await setDoc(doc(db, 'jobs/ipjob'), {
        title: 'Dang lam',
        postedBy: 'poster',
        applicants: ['worker'],
        assignedTo: ['worker'],
        status: 'in-progress',
      });
    });
  });

  it('poster rates worker with the correct id', async () => {
    await assertSucceeds(rate('poster', rid));
  });
  it('denies rating a completed job without server work history (completed by the client under old rules)', async () => {
    await assertFails(rate('poster', 'legacyjob_poster_worker', { jobId: 'legacyjob' }));
    await assertFails(
      rate('worker', 'legacyjob_worker_poster', { jobId: 'legacyjob', fromUserId: 'worker', toUserId: 'poster', type: 'worker-to-poster' }),
    );
    await env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'workHistory/legacyjob_worker'), { serverVersion: 'old' }));
    await assertFails(rate('poster', 'legacyjob_poster_worker', { jobId: 'legacyjob' })); // wrong version
    await env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'workHistory/legacyjob_worker'), { serverVersion: 'completion-v1' }));
    await assertSucceeds(rate('poster', 'legacyjob_poster_worker', { jobId: 'legacyjob' })); // sanity
  });
  it('worker rates poster', async () => {
    await assertSucceeds(
      rate('worker', 'rjob_worker_poster', { fromUserId: 'worker', toUserId: 'poster', type: 'worker-to-poster' }),
    );
  });
  it('denies a wrong document id', async () => {
    await assertFails(rate('poster', 'r1'));
  });
  it('denies forging the sender', async () => {
    await assertFails(rate('worker', rid));
  });
  it('denies an outsider rating the worker', async () => {
    await assertFails(rate('mallory', 'rjob_mallory_worker', { fromUserId: 'mallory' }));
  });
  it('denies scores outside 1..5 or non-integer', async () => {
    await assertFails(rate('poster', rid, { score: 6 }));
    await assertFails(rate('poster', rid, { score: 0 }));
    await assertFails(rate('poster', rid, { score: 4.5 }));
  });
  it('denies rating yourself', async () => {
    await assertFails(rate('poster', 'rjob_poster_poster', { toUserId: 'poster' }));
  });
  it('denies a second create on the same id', async () => {
    await assertSucceeds(rate('poster', rid));
    await assertFails(rate('poster', rid, { score: 1 }));
  });
  it('denies extra keys, long comments, wrong type, client createdAt', async () => {
    await assertFails(rate('poster', rid, { extra: 1 }));
    await assertFails(rate('poster', rid, { comment: 'x'.repeat(1001) }));
    await assertFails(rate('poster', rid, { comment: 5 }));
    await assertFails(rate('poster', rid, { type: 'worker-to-poster' }));
    await assertFails(rate('poster', rid, { createdAt: Timestamp.fromMillis(0) }));
  });
  it('denies worker-to-poster by a non-assignee', async () => {
    await assertFails(
      rate('mallory', 'rjob_mallory_poster', { fromUserId: 'mallory', toUserId: 'poster', type: 'worker-to-poster' }),
    );
  });
  it('denies poster-to-worker aimed at a non-assignee', async () => {
    await assertFails(rate('poster', 'rjob_poster_mallory', { toUserId: 'mallory' }));
  });
  it('denies worker-to-poster aimed at someone other than the poster', async () => {
    await assertFails(
      rate('worker', 'rjob_worker_mallory', { fromUserId: 'worker', toUserId: 'mallory', type: 'worker-to-poster' }),
    );
  });
  it('denies a rating on a nonexistent job', async () => {
    await assertFails(rate('poster', 'nojob_poster_worker', { jobId: 'nojob' }));
  });
  it('denies a rating without a comment key', async () => {
    const noComment: Record<string, unknown> = { ...base };
    delete noComment.comment;
    await assertFails(setDoc(doc(as('poster'), `ratings/${rid}`), { ...noComment, createdAt: serverTimestamp() }));
  });
  it('denies a poster rating on a completed job they did not post', async () => {
    await assertFails(rate('mallory', 'rjob_mallory_worker', { fromUserId: 'mallory' }));
  });
  it('a poster-fabricated completion cannot unlock rating', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'applications/job1_carol'), { jobId: 'job1', applicantId: 'carol', status: 'accepted' });
    });
    await assertSucceeds(
      updateDoc(doc(as('poster'), 'jobs/job1'), { assignedTo: ['carol'], status: 'in-progress' }),
    );
    await assertFails(updateDoc(doc(as('poster'), 'jobs/job1'), { status: 'completed' }));
    await assertFails(rate('poster', 'job1_poster_carol', { jobId: 'job1', toUserId: 'carol' }));
    // sanity: once the server completes the job (status + work history), the same rating is allowed
    await env.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), 'jobs/job1'), { status: 'completed' });
      await setDoc(doc(ctx.firestore(), 'workHistory/job1_carol'), { serverVersion: 'completion-v1' });
    });
    await assertSucceeds(rate('poster', 'job1_poster_carol', { jobId: 'job1', toUserId: 'carol' }));
  });
  it('denies rating before the job is completed', async () => {
    await assertFails(rate('poster', 'ipjob_poster_worker', { jobId: 'ipjob' }));
  });
});

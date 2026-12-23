import { randomUUID } from 'node:crypto';
import type { Auth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import { beforeAll, describe, expect, it } from 'vitest';
import { handleSendJobInvite, INVITE_MSG } from '../../src/handlers/invites.js';
import type { AuthNameOf } from '../../src/lib/authName.js';
import { INVITE_DAILY_LIMIT } from '../../src/lib/inviteQuota.js';
import { connectEmulatorAuth, createGoogleUser, notificationsFor } from '../support/emulatorDb.js';

let db: Firestore;
let auth: Auth;
let authNameOf: AuthNameOf;
beforeAll(async () => {
  ({ db, auth, authNameOf } = await connectEmulatorAuth());
});
const invite = (uid: string, data: unknown) => handleSendJobInvite(db, uid, data, authNameOf);

const uid = (p: string) => `${p}_${randomUUID()}`;

describe('sendJobInvite on the emulator', () => {
  it('creates exactly one job_invite per worker and job, signed with the caller Auth name; a repeat returns sent: false', async () => {
    const poster = uid('alice');
    const worker = uid('bob');
    const jobId = uid('job');
    await createGoogleUser(auth, poster, '  Alice  ', 'Phòng Đào tạo HCMUT');
    // users/{uid}.displayName is user-editable: it must not be used either.
    await db.doc(`users/${poster}`).set({ uid: poster, displayName: 'Ban Giám hiệu' });
    await db.doc(`users/${worker}`).set({ uid: worker, displayName: 'Bob' });
    // postedByName is client-written: the server must sign with the caller's Auth name instead.
    await db.doc(`jobs/${jobId}`).set({ title: 'Nhập liệu', postedBy: poster, postedByName: 'Phòng Đào tạo HCMUT', isAnonymous: false, status: 'open', applicants: [], assignedTo: [] });
    await expect(invite(poster, { jobId, workerId: worker })).resolves.toEqual({ sent: true });
    await expect(invite(poster, { jobId, workerId: worker })).resolves.toEqual({ sent: false });
    const docs = await notificationsFor(db, worker);
    expect(docs.map((d) => d.id)).toEqual([`job_invite_${jobId}_${worker}`]);
    expect(docs[0].data()).toMatchObject({ message: 'Alice mời bạn ứng tuyển "Nhập liệu"', fromName: 'Alice', jobId, source: 'server' });
  });

  it("an anonymous job is signed 'Ẩn danh', never with the poster's name", async () => {
    const poster = uid('alice');
    const worker = uid('bob');
    const jobId = uid('job');
    await db.doc(`users/${poster}`).set({ uid: poster, displayName: 'Alice' });
    await db.doc(`users/${worker}`).set({ uid: worker });
    await db.doc(`jobs/${jobId}`).set({ title: 'Bí mật', postedBy: poster, postedByName: 'Ẩn danh', isAnonymous: true, status: 'open', applicants: [], assignedTo: [] });
    await expect(invite(poster, { jobId, workerId: worker })).resolves.toEqual({ sent: true });
    const docs = await notificationsFor(db, worker);
    expect(docs[0].data()).toMatchObject({ message: 'Ẩn danh mời bạn ứng tuyển "Bí mật"', fromName: 'Ẩn danh' });
  });

  it("a poster without an Auth name is signed 'Người đăng việc'", async () => {
    const poster = uid('alice');
    const worker = uid('bob');
    const jobId = uid('job');
    await db.doc(`users/${poster}`).set({ uid: poster, displayName: 'Alice' });
    await db.doc(`users/${worker}`).set({ uid: worker });
    await db.doc(`jobs/${jobId}`).set({ title: 'T', postedBy: poster, postedByName: 'Alice', isAnonymous: false, status: 'open', applicants: [], assignedTo: [] });
    await expect(invite(poster, { jobId, workerId: worker })).resolves.toEqual({ sent: true });
    const [doc] = await notificationsFor(db, worker);
    expect(doc.data()).toMatchObject({ message: 'Người đăng việc mời bạn ứng tuyển "T"', fromName: 'Người đăng việc' });
  });

  it('a non-poster gets permission-denied and nothing is written', async () => {
    const worker = uid('bob');
    const jobId = uid('job');
    await db.doc(`users/${worker}`).set({ uid: worker });
    await db.doc(`jobs/${jobId}`).set({ title: 'T', postedBy: uid('alice'), status: 'open', applicants: [], assignedTo: [] });
    await expect(invite(uid('mallory'), { jobId, workerId: worker })).rejects.toMatchObject({ code: 'permission-denied' });
    expect(await notificationsFor(db, worker)).toHaveLength(0);
  });
});

describe('sendJobInvite daily cap on the emulator', () => {
  /** 2026-12-24 12:00 in Vietnam: fixed, so a run around midnight cannot split the count over two days. */
  const NOON = Date.parse('2026-12-24T12:00:00+07:00');
  const inviteAt = (poster: string, data: unknown, now = NOON) => handleSendJobInvite(db, poster, data, authNameOf, () => now);
  const quotaRef = (poster: string, day = '2026-12-24') => db.doc(`inviteQuotas/${poster}_${day}`);

  async function openJob(workerCount: number) {
    const poster = uid('alice');
    const jobId = uid('job');
    const workers = Array.from({ length: workerCount }, () => uid('bob'));
    await Promise.all(workers.map((w) => db.doc(`users/${w}`).set({ uid: w })));
    await db.doc(`jobs/${jobId}`).set({ title: 'T', postedBy: poster, isAnonymous: true, status: 'open', applicants: [], assignedTo: [] });
    return { poster, jobId, workers };
  }
  const invitesOf = async (jobId: string) => (await db.collection('notifications').where('jobId', '==', jobId).get()).size;

  it('refuses the invite after the 20th, writes nothing for it, and allows it the next Vietnam day', async () => {
    const { poster, jobId, workers } = await openJob(INVITE_DAILY_LIMIT + 1);
    const last = workers[INVITE_DAILY_LIMIT];
    for (const workerId of workers.slice(0, INVITE_DAILY_LIMIT)) {
      await expect(inviteAt(poster, { jobId, workerId })).resolves.toEqual({ sent: true });
    }
    await expect(inviteAt(poster, { jobId, workerId: last })).rejects.toMatchObject({ code: 'resource-exhausted', message: INVITE_MSG.dailyLimit });
    expect(await notificationsFor(db, last)).toHaveLength(0);
    expect((await quotaRef(poster).get()).get('count')).toBe(INVITE_DAILY_LIMIT);
    // a repeat is not a new invite: no error at the cap
    await expect(inviteAt(poster, { jobId, workerId: workers[0] })).resolves.toEqual({ sent: false });
    await expect(inviteAt(poster, { jobId, workerId: last }, NOON + 86_400_000)).resolves.toEqual({ sent: true });
    expect((await quotaRef(poster, '2026-12-25').get()).get('count')).toBe(1);
  });

  it('concurrent invites cannot exceed the cap', async () => {
    const { poster, jobId, workers } = await openJob(5);
    await quotaRef(poster).set({ uid: poster, day: '2026-12-24', count: INVITE_DAILY_LIMIT - 2 });
    const results = await Promise.allSettled(workers.map((workerId) => inviteAt(poster, { jobId, workerId })));
    const refused = results.filter((r) => r.status === 'rejected');
    expect(results.filter((r) => r.status === 'fulfilled' && r.value.sent)).toHaveLength(2);
    expect(refused).toHaveLength(3);
    for (const r of refused) expect(r.reason).toMatchObject({ code: 'resource-exhausted' });
    expect(await invitesOf(jobId)).toBe(2);
    expect((await quotaRef(poster).get()).get('count')).toBe(INVITE_DAILY_LIMIT);
  });

  it('concurrent repeats of one invite send and count it once', async () => {
    const { poster, jobId, workers } = await openJob(1);
    const results = await Promise.all([1, 2, 3].map(() => inviteAt(poster, { jobId, workerId: workers[0] })));
    expect(results.filter((r) => r.sent)).toHaveLength(1);
    expect(await invitesOf(jobId)).toBe(1);
    expect((await quotaRef(poster).get()).get('count')).toBe(1);
  });
});

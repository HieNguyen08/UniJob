import { Timestamp } from 'firebase-admin/firestore';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handleSendJobInvite, INVITE_MSG } from '../../../src/handlers/invites.js';
import { MSG_JOB_NOT_FOUND } from '../../../src/lib/auth.js';
import { INVITE_DAILY_LIMIT } from '../../../src/lib/inviteQuota.js';
import { fakeTxDb } from '../../support/fakeTxDb.js';

const seed = {
  'jobs/j1': { title: 'Nhập liệu', postedBy: 'alice', postedByName: 'Alice', isAnonymous: false, status: 'open' },
  'jobs/spoof': { title: 'Học bổng', postedBy: 'alice', postedByName: 'Phòng Đào tạo HCMUT', isAnonymous: false, status: 'open' },
  'jobs/anon': { title: 'Bí mật', postedBy: 'alice', postedByName: 'Ẩn danh', isAnonymous: true, status: 'open' },
  'jobs/anonSpoof': { title: 'Bí mật', postedBy: 'alice', postedByName: 'Phòng Đào tạo HCMUT', isAnonymous: true, status: 'open' },
  'jobs/legacyAnon': { title: 'Cũ', postedBy: 'alice', postedByName: 'Ẩn danh', status: 'open' },
  'jobs/carolJob': { title: 'T', postedBy: 'carol', postedByName: 'Carol', isAnonymous: false, status: 'open' },
  'jobs/daveJob': { title: 'T', postedBy: 'dave', postedByName: 'Dave', isAnonymous: false, status: 'open' },
  'jobs/eveJob': { title: 'T', postedBy: 'eve', postedByName: 'Eve', isAnonymous: false, status: 'open' },
  'jobs/busy': { title: 'T', postedBy: 'alice', postedByName: 'Alice', status: 'in-progress' },
  // users/{uid}.displayName is user-editable: the sender name must come from Firebase Auth instead.
  'users/alice': { displayName: 'Phòng Đào tạo HCMUT' },
  'users/bob': { displayName: 'Bob' },
  'users/carol': { displayName: 'Carol' },
};
let { db, docs } = fakeTxDb(seed);

/** Firebase Auth names (makeAuthNameOf already trims and maps unusable names to ''). */
const authNames: Record<string, string> = { alice: 'Alice', bob: 'Bob' };
const authNameOf = vi.fn(async (uid: string) => authNames[uid] ?? '');
/** 2026-12-24 12:00 in Vietnam. */
const NOON = Date.parse('2026-12-24T12:00:00+07:00');
const invite = (uid: string, data: unknown, now = NOON) => handleSendJobInvite(db, uid, data, authNameOf, () => now);

const TODAY = 'inviteQuotas/alice_2026-12-24';
const pathsIn = (collection: string) => Object.keys(docs).filter((p) => p.startsWith(`${collection}/`));

beforeEach(() => {
  vi.clearAllMocks();
  ({ db, docs } = fakeTxDb(seed));
});

describe('handleSendJobInvite', () => {
  it('notifies the worker with job_invite keyed by job and worker', async () => {
    await expect(invite('alice', { jobId: 'j1', workerId: 'bob' })).resolves.toEqual({ sent: true });
    expect(docs['notifications/job_invite_j1_bob']).toEqual({
      userId: 'bob',
      type: 'job_invite',
      message: 'Alice mời bạn ứng tuyển "Nhập liệu"',
      jobId: 'j1',
      jobTitle: 'Nhập liệu',
      fromName: 'Alice',
      read: false,
      source: 'server',
      createdAt: expect.any(Timestamp),
    });
  });
  it("ignores a spoofed job.postedByName and users/{uid}.displayName and signs with the caller's Auth name", async () => {
    await invite('alice', { jobId: 'spoof', workerId: 'bob' });
    expect(docs['notifications/job_invite_spoof_bob']).toMatchObject({ fromName: 'Alice', message: 'Alice mời bạn ứng tuyển "Học bổng"' });
  });
  it.each(['anon', 'anonSpoof', 'legacyAnon'])('signs anonymous job %s as "Ẩn danh"', async (jobId) => {
    await invite('alice', { jobId, workerId: 'bob' });
    expect(docs[`notifications/job_invite_${jobId}_bob`]).toMatchObject({
      fromName: 'Ẩn danh',
      message: expect.stringMatching(/^Ẩn danh mời bạn ứng tuyển "/),
    });
  });
  it('never looks up the Auth name for an anonymous job', async () => {
    await invite('alice', { jobId: 'anon', workerId: 'bob' });
    expect(authNameOf).not.toHaveBeenCalled();
  });
  it.each([
    ['carol', 'carolJob'],
    ['dave', 'daveJob'],
    ['eve', 'eveJob'],
  ])('falls back to "Người đăng việc" when %s has no Auth name', async (uid, jobId) => {
    await invite(uid, { jobId, workerId: 'bob' });
    expect(docs[`notifications/job_invite_${jobId}_bob`]).toMatchObject({ fromName: 'Người đăng việc' });
  });
  it('returns sent: false for a repeat invite', async () => {
    await invite('alice', { jobId: 'j1', workerId: 'bob' });
    await expect(invite('alice', { jobId: 'j1', workerId: 'bob' })).resolves.toEqual({ sent: false });
  });
  it.each([
    [null, 'invalid-argument', INVITE_MSG.invalid],
    ['x', 'invalid-argument', INVITE_MSG.invalid],
    [{ jobId: 'j1' }, 'invalid-argument', INVITE_MSG.invalid],
    [{ jobId: 'a/b', workerId: 'bob' }, 'invalid-argument', INVITE_MSG.invalid],
    [{ jobId: 'j1', workerId: 'alice' }, 'invalid-argument', INVITE_MSG.self],
    [{ jobId: 'missing', workerId: 'bob' }, 'not-found', MSG_JOB_NOT_FOUND],
    [{ jobId: 'busy', workerId: 'bob' }, 'failed-precondition', INVITE_MSG.notOpen],
    [{ jobId: 'j1', workerId: 'ghost' }, 'not-found', INVITE_MSG.workerNotFound],
  ])('rejects %j with %s', async (data, code, message) => {
    await expect(invite('alice', data)).rejects.toMatchObject({ code, message });
    expect(pathsIn('notifications')).toEqual([]);
    expect(pathsIn('inviteQuotas')).toEqual([]);
  });
  it('only the poster may invite', async () => {
    await expect(invite('mallory', { jobId: 'j1', workerId: 'bob' })).rejects.toMatchObject({
      code: 'permission-denied',
      message: INVITE_MSG.notPoster,
    });
  });
});

describe('handleSendJobInvite daily cap', () => {
  it('allows 20 new invites per poster per day', () => {
    expect(INVITE_DAILY_LIMIT).toBe(20);
  });
  it('counts a new invite on inviteQuotas/{uid}_{Vietnam day} with an expiry 7 days after that day ends', async () => {
    await invite('alice', { jobId: 'j1', workerId: 'bob' });
    expect(docs[TODAY]).toEqual({
      uid: 'alice',
      day: '2026-12-24',
      count: 1,
      expiresAt: Timestamp.fromMillis(Date.parse('2026-12-31T23:59:59.999+07:00')),
      updatedAt: expect.any(Timestamp),
    });
  });
  it('adds up across jobs and workers', async () => {
    await invite('alice', { jobId: 'j1', workerId: 'bob' });
    await invite('alice', { jobId: 'spoof', workerId: 'bob' });
    await invite('alice', { jobId: 'j1', workerId: 'carol' });
    expect(docs[TODAY].count).toBe(3);
  });
  it('a repeat invite does not count', async () => {
    await invite('alice', { jobId: 'j1', workerId: 'bob' });
    await invite('alice', { jobId: 'j1', workerId: 'bob' });
    expect(docs[TODAY].count).toBe(1);
  });
  it('sends the 20th invite and refuses the 21st with resource-exhausted, writing nothing', async () => {
    docs[TODAY] = { count: 19 };
    await expect(invite('alice', { jobId: 'j1', workerId: 'bob' })).resolves.toEqual({ sent: true });
    await expect(invite('alice', { jobId: 'spoof', workerId: 'bob' })).rejects.toMatchObject({
      code: 'resource-exhausted',
      message: 'Bạn đã gửi đủ 20 lời mời hôm nay. Vui lòng thử lại vào ngày mai.',
    });
    expect(docs[TODAY].count).toBe(20);
    expect(pathsIn('notifications')).toEqual(['notifications/job_invite_j1_bob']);
  });
  it('a repeat invite still returns sent: false at the cap', async () => {
    await invite('alice', { jobId: 'j1', workerId: 'bob' });
    docs[TODAY] = { count: 20 };
    await expect(invite('alice', { jobId: 'j1', workerId: 'bob' })).resolves.toEqual({ sent: false });
    expect(docs[TODAY].count).toBe(20);
  });
  it('a legacy client-written document at the invite id is replaced and counts as new', async () => {
    docs['notifications/job_invite_j1_bob'] = { userId: 'bob', message: 'giả mạo' };
    await expect(invite('alice', { jobId: 'j1', workerId: 'bob' })).resolves.toEqual({ sent: true });
    expect(docs['notifications/job_invite_j1_bob']).toMatchObject({ source: 'server', type: 'job_invite' });
    expect(docs[TODAY].count).toBe(1);
  });
  it('the cap is per poster', async () => {
    docs[TODAY] = { count: 20 };
    await expect(invite('carol', { jobId: 'carolJob', workerId: 'bob' })).resolves.toEqual({ sent: true });
  });
  it('the cap resets at midnight in Vietnam, not at midnight UTC', async () => {
    docs[TODAY] = { count: 20 };
    const lastMs = Date.parse('2026-12-24T23:59:59.999+07:00');
    await expect(invite('alice', { jobId: 'j1', workerId: 'bob' }, lastMs)).rejects.toMatchObject({ code: 'resource-exhausted' });
    await expect(invite('alice', { jobId: 'j1', workerId: 'bob' }, lastMs + 1)).resolves.toEqual({ sent: true });
    expect(docs['inviteQuotas/alice_2026-12-25'].count).toBe(1);
  });
});

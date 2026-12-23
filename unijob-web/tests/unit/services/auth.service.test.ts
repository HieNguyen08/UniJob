import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('firebase/auth', () => ({
  signInWithPopup: vi.fn(),
  signOut: vi.fn(),
  onAuthStateChanged: vi.fn(),
}));
const batch = vi.hoisted(() => ({ set: vi.fn(), update: vi.fn(), commit: vi.fn(async () => undefined) }));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db: unknown, col: string, id: string) => ({ _path: `${col}/${id}`, id })),
  getDoc: vi.fn(),
  writeBatch: vi.fn(() => batch),
  serverTimestamp: vi.fn(() => 'SERVER_TS'),
  deleteField: vi.fn(() => 'DELETE'),
}));
vi.mock('@/lib/firebase', () => ({ auth: {}, googleProvider: {}, db: {} }));

import { signInWithPopup, signOut } from 'firebase/auth';
import { getDoc, writeBatch } from 'firebase/firestore';
import { NOT_MEMBER_ERROR, getCurrentUserProfile, signInWithGoogle } from '@/services/auth.service';

const user = { uid: 'u1', email: 'u1@hcmut.edu.vn', displayName: 'U One', photoURL: 'p.png', emailVerified: true, isAnonymous: false };
/** getDoc answers from this map; a path that is not in it does not exist. */
const stored = (docs: Record<string, Record<string, unknown>>) =>
  vi.mocked(getDoc).mockImplementation((async (ref: { _path: string; id: string }) => ({ id: ref.id, exists: () => ref._path in docs, data: () => docs[ref._path] })) as never);
const written = (fn: { mock: { calls: unknown[][] } }, path: string) =>
  fn.mock.calls.find((c) => (c[0] as { _path: string })._path === path)?.[1] as Record<string, unknown>;
const NEW_PRIVATE = { email: 'u1@hcmut.edu.vn', phone: '', studentId: '', bookmarks: [], updatedAt: 'SERVER_TS' };
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(signInWithPopup).mockResolvedValue({ user } as never);
});

describe('signInWithGoogle', () => {
  it.each([
    ['a non-HCMUT account', { email: 'u1@gmail.com' }],
    ['a look-alike domain', { email: 'u1@hcmut.edu.vn.evil.com' }],
    ['an account without email', { email: null }],
    ['an unverified email', { emailVerified: false }],
    ['an anonymous account', { isAnonymous: true }],
  ])('signs %s out before any Firestore access', async (_label, over) => {
    vi.mocked(signInWithPopup).mockResolvedValue({ user: { ...user, ...over } } as never);
    await expect(signInWithGoogle()).rejects.toThrow(NOT_MEMBER_ERROR);
    expect(signOut).toHaveBeenCalledTimes(1);
    for (const fn of [getDoc, writeBatch]) expect(fn).not.toHaveBeenCalled();
  });
  it('still rejects with the membership error when signing out fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(signInWithPopup).mockResolvedValue({ user: { ...user, email: 'u1@gmail.com' } } as never);
    vi.mocked(signOut).mockRejectedValueOnce(new Error('offline'));
    await expect(signInWithGoogle()).rejects.toThrow(NOT_MEMBER_ERROR);
    expect(getDoc).not.toHaveBeenCalled();
    log.mockRestore();
  });
  it('creates the public and the private doc in one batch on the first sign-in, without a client-chosen name or photo', async () => {
    stored({});
    await signInWithGoogle();
    expect(written(batch.set, 'users/u1')).toEqual({
      uid: 'u1', faculty: '', department: '', bio: '', skills: [], ratingScore: 0, totalRatings: 0, activeJobCount: 0,
      maxJobLimit: 2, isAnonymous: false, createdAt: 'SERVER_TS', updatedAt: 'SERVER_TS',
    });
    expect(written(batch.set, 'userPrivate/u1')).toEqual(NEW_PRIVATE);
    expect(batch.commit).toHaveBeenCalledTimes(1);
  });
  it('leaves an existing profile alone', async () => {
    stored({ 'users/u1': { stub: false, displayName: 'x' } });
    await signInWithGoogle();
    expect(writeBatch).not.toHaveBeenCalled();
  });
  it('completes a server stub with profile fields only (no server-owned fields)', async () => {
    stored({ 'users/u1': { uid: 'u1', stub: true, ratingScore: 3, penaltyPoints: 10 } });
    await signInWithGoogle();
    expect(written(batch.update, 'users/u1')).toEqual({
      faculty: '', department: '', bio: '', skills: [], isAnonymous: false, maxJobLimit: 2, createdAt: 'SERVER_TS', updatedAt: 'SERVER_TS', stub: 'DELETE',
    });
    expect(batch.set).toHaveBeenCalledTimes(1);
    expect(written(batch.set, 'userPrivate/u1')).toEqual(NEW_PRIVATE);
    expect(batch.commit).toHaveBeenCalledTimes(1);
  });
  it('never overwrites a private doc that already exists', async () => {
    stored({ 'users/u1': { uid: 'u1', stub: true }, 'userPrivate/u1': { phone: '0901' } });
    await signInWithGoogle();
    expect(batch.set).not.toHaveBeenCalled();
    expect(batch.commit).toHaveBeenCalledTimes(1);
  });
});

describe('getCurrentUserProfile', () => {
  it('merges the private doc into the own profile', async () => {
    stored({ 'users/u1': { displayName: 'A' }, 'userPrivate/u1': { email: 'u1@hcmut.edu.vn', phone: '0901', studentId: '22', bookmarks: ['j'] } });
    await expect(getCurrentUserProfile('u1')).resolves.toMatchObject({ uid: 'u1', displayName: 'A', email: 'u1@hcmut.edu.vn', phone: '0901', studentId: '22', bookmarks: ['j'] });
  });
  it('falls back to a legacy users doc, and is null without one', async () => {
    stored({ 'users/u1': { displayName: 'A', phone: '0901' } });
    await expect(getCurrentUserProfile('u1')).resolves.toMatchObject({ phone: '0901', studentId: '' });
    stored({});
    await expect(getCurrentUserProfile('u1')).resolves.toBeNull();
  });
  it('reads users before userPrivate, so a migration in between cannot hide the values of both', async () => {
    let docs: Record<string, Record<string, unknown>> = { 'users/u1': { displayName: 'A', phone: '0901' } };
    vi.mocked(getDoc).mockImplementation((async (ref: { _path: string; id: string }) => {
      if (ref._path === 'users/u1') {
        // a slow read: the migration commits before the server answers it
        await Promise.resolve();
        docs = { 'users/u1': { displayName: 'A' }, 'userPrivate/u1': { phone: '0901' } };
      }
      const data = docs[ref._path];
      return { id: ref.id, exists: () => data !== undefined, data: () => data };
    }) as never);
    await expect(getCurrentUserProfile('u1')).resolves.toMatchObject({ phone: '0901' });
  });
  it('fails instead of showing empty private fields when the private doc cannot be read', async () => {
    vi.mocked(getDoc).mockImplementation((async (ref: { _path: string; id: string }) => {
      if (ref._path.startsWith('userPrivate/')) throw new Error('denied');
      return { id: ref.id, exists: () => true, data: () => ({}) };
    }) as never);
    await expect(getCurrentUserProfile('u1')).rejects.toThrow('denied');
  });
});

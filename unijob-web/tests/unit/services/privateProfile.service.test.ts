import { beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  docs: {} as Record<string, Record<string, unknown>>,
  tx: { get: vi.fn(), set: vi.fn(), update: vi.fn() },
}));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db: unknown, col: string, id: string) => ({ _path: `${col}/${id}` })),
  runTransaction: vi.fn((_db: unknown, fn: (tx: unknown) => unknown) => fn(h.tx)),
  serverTimestamp: vi.fn(() => 'SERVER_TS'),
}));
vi.mock('@/lib/firebase', () => ({ db: {}, auth: { currentUser: { uid: 'u1', email: 'u1@hcmut.edu.vn' } } }));

import { savePrivateProfile } from '@/services/privateProfile.service';

const PRIV = { _path: 'userPrivate/u1' };
beforeEach(() => {
  vi.clearAllMocks();
  h.docs = {};
  h.tx.get.mockImplementation(async (ref: { _path: string }) => ({ exists: () => ref._path in h.docs, data: () => h.docs[ref._path] }));
});

it('the first private write carries the legacy values over', async () => {
  h.docs['users/u1'] = { phone: '0901', studentId: '22', bookmarks: ['a'], email: 'old@hcmut.edu.vn' };
  await savePrivateProfile('u1', () => ({ phone: '0999' }));
  expect(h.tx.set).toHaveBeenCalledExactlyOnceWith(PRIV, { email: 'u1@hcmut.edu.vn', phone: '0999', studentId: '22', bookmarks: ['a'], updatedAt: 'SERVER_TS' });
  expect(h.tx.update).not.toHaveBeenCalled();
});

it('a complete private doc is used without the legacy doc', async () => {
  h.docs['userPrivate/u1'] = { email: 'u1@hcmut.edu.vn', phone: '1', studentId: '2', bookmarks: ['b'], updatedAt: 'old' };
  await savePrivateProfile('u1', (current) => ({ bookmarks: [...current.bookmarks, 'c'] }));
  expect(h.tx.get).toHaveBeenCalledTimes(1);
  expect(h.tx.set).toHaveBeenCalledExactlyOnceWith(PRIV, { email: 'u1@hcmut.edu.vn', phone: '1', studentId: '2', bookmarks: ['b', 'c'], updatedAt: 'SERVER_TS' });
});

it('writes public fields in the same transaction', async () => {
  h.docs['users/u1'] = {};
  await savePrivateProfile('u1', () => ({ phone: '1' }), { bio: 'hi' });
  expect(h.tx.update).toHaveBeenCalledExactlyOnceWith({ _path: 'users/u1' }, { bio: 'hi', updatedAt: 'SERVER_TS' });
});

it('fails and writes nothing without a profile', async () => {
  await expect(savePrivateProfile('u1', () => ({ phone: '1' }))).rejects.toThrow('Không tìm thấy hồ sơ');
  expect(h.tx.set).not.toHaveBeenCalled();
});

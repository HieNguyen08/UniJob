import type { Firestore } from 'firebase-admin/firestore';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handleUserWritten, needsIdentity } from '../../../src/handlers/users.js';

const REAL = { displayName: 'Nguyễn Văn An', photoURL: 'https://x.co/an.png' };
const update = vi.fn(async () => undefined);
const dbWith = (data: Record<string, unknown> | undefined) =>
  ({ collection: () => ({ doc: () => ({ get: async () => ({ exists: data !== undefined, data: () => data }), update }) }) }) as unknown as Firestore;
const identityOf = vi.fn(async (): Promise<typeof REAL | null> => REAL);
beforeEach(() => vi.clearAllMocks());

describe('needsIdentity', () => {
  it.each([
    ['created', undefined, { displayName: 'Mạo danh' }, true],
    ['stub completed', { stub: true, displayName: 'A' }, { displayName: 'A' }, true],
    ['no name', { bio: '' }, { bio: 'x' }, true],
    ['blank name', { displayName: ' ' }, { displayName: ' ' }, true],
    ['the trigger’s own write', {}, REAL, false],
    ['a profile edit', { ...REAL, bio: '' }, { ...REAL, bio: 'x' }, false],
    ['a stub that has its name', { ...REAL, stub: true }, { ...REAL, stub: true, penaltyPoints: 5 }, false],
    ['deleted', REAL, undefined, false],
  ])('%s', (_label, before, after, expected) => {
    expect(needsIdentity(before, after)).toBe(expected);
  });
});

describe('handleUserWritten', () => {
  it('replaces a client-chosen name and photo with the Auth ones', async () => {
    await expect(handleUserWritten(dbWith({ displayName: 'Phòng Đào tạo', photoURL: 'https://evil.co/l.png' }), 'u1', undefined, { displayName: 'Phòng Đào tạo' }, identityOf)).resolves.toBe('updated');
    expect(identityOf).toHaveBeenCalledWith('u1');
    expect(update).toHaveBeenCalledExactlyOnceWith(REAL);
  });
  it('writes nothing when the stored values already match (redelivery, no loop)', async () => {
    await expect(handleUserWritten(dbWith({ ...REAL }), 'u1', undefined, {}, identityOf)).resolves.toBe('unchanged');
    expect(update).not.toHaveBeenCalled();
  });
  it('treats a missing photo as empty', async () => {
    identityOf.mockResolvedValueOnce({ displayName: 'An', photoURL: '' });
    await expect(handleUserWritten(dbWith({ displayName: 'An' }), 'u1', undefined, {}, identityOf)).resolves.toBe('unchanged');
  });
  it('repairs a null photo and a null name: the rules compare with a string', async () => {
    identityOf.mockResolvedValueOnce({ displayName: 'An', photoURL: '' });
    await expect(handleUserWritten(dbWith({ displayName: null, photoURL: null }), 'u1', undefined, { displayName: null }, identityOf)).resolves.toBe('updated');
    expect(update).toHaveBeenCalledExactlyOnceWith({ displayName: 'An', photoURL: '' });
    identityOf.mockResolvedValueOnce({ displayName: 'An', photoURL: '' });
    await expect(handleUserWritten(dbWith({ displayName: 'An', photoURL: null }), 'u1', undefined, {}, identityOf)).resolves.toBe('updated');
  });
  it('does not call Auth for ordinary profile writes', async () => {
    await expect(handleUserWritten(dbWith({ ...REAL }), 'u1', REAL, { ...REAL, bio: 'x' }, identityOf)).resolves.toBe('skipped');
    expect(identityOf).not.toHaveBeenCalled();
  });
  it('writes nothing without a trusted identity or when the profile is gone', async () => {
    identityOf.mockResolvedValueOnce(null);
    await expect(handleUserWritten(dbWith({}), 'u1', undefined, {}, identityOf)).resolves.toBe('skipped');
    await expect(handleUserWritten(dbWith(undefined), 'u1', undefined, {}, identityOf)).resolves.toBe('skipped');
    expect(update).not.toHaveBeenCalled();
  });
  it('lets an Auth failure propagate so the event is retried', async () => {
    identityOf.mockRejectedValueOnce(new Error('unavailable'));
    await expect(handleUserWritten(dbWith({}), 'u1', undefined, {}, identityOf)).rejects.toThrow('unavailable');
  });
});

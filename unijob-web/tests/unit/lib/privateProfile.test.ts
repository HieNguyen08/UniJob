import { describe, expect, it } from 'vitest';
import { mergeOwnProfile, storablePrivate, withoutPrivate } from '@/lib/privateProfile';

const account = { email: 'a@hcmut.edu.vn', displayName: 'Từ Google', photoURL: 'g.png' };
const legacy = { displayName: 'An', photoURL: 'p.png', faculty: 'KHMT', email: 'old@hcmut.edu.vn', phone: '0901', studentId: '2212345', bookmarks: ['j1'] };

describe('mergeOwnProfile', () => {
  it('reads a not-yet-migrated profile from the legacy fields of users/{uid}', () => {
    expect(mergeOwnProfile('u1', legacy, undefined, account)).toMatchObject({
      uid: 'u1', displayName: 'An', photoURL: 'p.png', faculty: 'KHMT', email: 'a@hcmut.edu.vn', phone: '0901', studentId: '2212345', bookmarks: ['j1'],
    });
  });
  it('the private doc wins field by field, also when it was cleared', () => {
    expect(mergeOwnProfile('u1', legacy, { phone: '', bookmarks: [] }, account)).toMatchObject({ phone: '', bookmarks: [], studentId: '2212345' });
  });
  it('has empty values, not undefined, when neither doc has them', () => {
    expect(mergeOwnProfile('u1', { displayName: 'An' }, undefined, null)).toMatchObject({ email: '', phone: '', studentId: '', bookmarks: [] });
  });
  it('shows the account name only until the server has written the profile name', () => {
    expect(mergeOwnProfile('u1', {}, undefined, account)).toMatchObject({ displayName: 'Từ Google', photoURL: 'g.png' });
    expect(mergeOwnProfile('u1', { displayName: 'An' }, undefined, account).photoURL).toBeUndefined();
  });
});

describe('storablePrivate', () => {
  it('takes private values first, then legacy ones, and only known fields', () => {
    expect(storablePrivate({ phone: '0999', extra: 1 }, legacy)).toEqual({ phone: '0999', studentId: '2212345', bookmarks: ['j1'] });
  });
  it('leaves out values the rules would refuse, so they stay readable in users/{uid}', () => {
    expect(storablePrivate(undefined, { phone: '0'.repeat(31), studentId: 22, bookmarks: 'j1' })).toEqual({});
    expect(storablePrivate(undefined, { bookmarks: ['a', 5] })).toEqual({});
  });
});

it('withoutPrivate drops every private field of a legacy profile', () => {
  expect(withoutPrivate(legacy)).toEqual({ displayName: 'An', photoURL: 'p.png', faculty: 'KHMT' });
});

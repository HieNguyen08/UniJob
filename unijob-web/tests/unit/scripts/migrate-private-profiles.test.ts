import { describe, expect, it } from 'vitest';
import { planPrivateProfile, type ProfileInput } from '../../../scripts/migrate-private-profiles-plan.ts';

const account = {
  email: 'an@hcmut.edu.vn',
  emailVerified: true,
  providerData: [{ providerId: 'google.com', email: 'an@hcmut.edu.vn', displayName: 'Nguyễn Văn An', photoURL: 'https://x.co/an.png' }],
};
const PUBLIC = { uid: 'u1', displayName: 'Nguyễn Văn An', photoURL: 'https://x.co/an.png', bio: 'hi' };
const PRIVATE = { email: 'an@hcmut.edu.vn', phone: '0901', studentId: '2212345', bookmarks: ['j1'] };
const plan = (over: Partial<ProfileInput> = {}) => planPrivateProfile({ uid: 'u1', user: { ...PUBLIC, ...PRIVATE }, privateDoc: undefined, account, ...over });

/** What the script writes: set the private fields, then remove and set the public ones. */
function applied(input: ProfileInput) {
  const p = planPrivateProfile(input);
  const user = Object.fromEntries(Object.entries({ ...input.user, ...p.setPublic }).filter(([k]) => !p.removeFromUser.includes(k)));
  return { ...input, user, privateDoc: { ...input.privateDoc, ...p.setPrivate } };
}

describe('planPrivateProfile: private fields', () => {
  it('moves the four fields', () => {
    expect(plan()).toEqual({ uid: 'u1', setPrivate: PRIVATE, removeFromUser: ['email', 'phone', 'studentId', 'bookmarks'], setPublic: {}, notes: [], issues: [] });
  });
  it('never overwrites a private value, also when the owner cleared it', () => {
    const p = plan({ privateDoc: { email: 'an@hcmut.edu.vn', phone: '', bookmarks: ['new'] } });
    expect(p.setPrivate).toEqual({ studentId: '2212345' });
    expect(p.removeFromUser).toEqual(['email', 'phone', 'studentId', 'bookmarks']);
    expect(p.notes.join()).toMatch(/phone.*bookmarks/);
  });
  it('is idempotent', () => {
    const again = planPrivateProfile(applied({ uid: 'u1', user: { ...PUBLIC, ...PRIVATE, displayName: 'Giả' }, privateDoc: undefined, account }));
    expect(again).toMatchObject({ setPrivate: {}, removeFromUser: [], setPublic: {}, issues: [] });
  });
  it('stores the email of the Auth record, not a forged one (the owner could not write the doc otherwise)', () => {
    const p = plan({ user: { ...PUBLIC, email: 'hieu.truong@hcmut.edu.vn' } });
    expect(p.setPrivate).toEqual({ email: 'an@hcmut.edu.vn' });
    expect(p.notes.join()).toMatch(/email/);
  });
  it('adds the email when it creates a private doc for a profile without one', () => {
    expect(plan({ user: { ...PUBLIC, phone: '0901' } }).setPrivate).toEqual({ email: 'an@hcmut.edu.vn', phone: '0901' });
  });
  it.each([['phone', '0'.repeat(31)], ['studentId', 2212345], ['bookmarks', 'j1'], ['bookmarks', [1]]])(
    'keeps an unusable %s in users and reports it', (field, value) => {
      const p = plan({ user: { ...PUBLIC, ...PRIVATE, [field]: value } });
      expect(p.setPrivate).not.toHaveProperty(field);
      expect(p.removeFromUser).not.toContain(field);
      expect(p.issues.join()).toContain(field);
    });
  it('removes null values: there is nothing to store', () => {
    expect(plan({ user: { ...PUBLIC, phone: null } })).toMatchObject({ setPrivate: {}, removeFromUser: ['phone'], issues: [] });
  });
  it('plans nothing for a clean profile', () => {
    expect(plan({ user: PUBLIC })).toEqual({ uid: 'u1', setPrivate: {}, removeFromUser: [], setPublic: {}, notes: [], issues: [] });
  });
});

describe('planPrivateProfile: name and photo', () => {
  it('replaces a forged name and photo with the Google ones', () => {
    expect(plan({ user: { ...PUBLIC, displayName: 'Phòng Đào tạo HCMUT', photoURL: 'https://evil.co/l.png' } }).setPublic)
      .toEqual({ displayName: 'Nguyễn Văn An', photoURL: 'https://x.co/an.png' });
  });
  it('fills an empty name of a stub', () => {
    expect(plan({ user: { uid: 'u1', stub: true, photoURL: PUBLIC.photoURL } }).setPublic).toEqual({ displayName: 'Nguyễn Văn An' });
  });
  it('repairs a null photo (the rules compare with an empty string) and leaves a missing one', () => {
    const noPhoto = { ...account, providerData: [{ ...account.providerData[0], photoURL: null }] };
    expect(plan({ account: noPhoto, user: { ...PUBLIC, photoURL: null } }).setPublic).toEqual({ photoURL: '' });
    expect(plan({ account: noPhoto, user: { uid: 'u1', displayName: PUBLIC.displayName } }).setPublic).toEqual({});
  });
  it('repairs a null name', () => {
    expect(plan({ user: { ...PUBLIC, displayName: null } }).setPublic).toEqual({ displayName: 'Nguyễn Văn An' });
  });
  it.each([['no Auth account', null], ['an unverified account', { ...account, emailVerified: false }]])(
    '%s: private fields still move, the name is left for manual review', (_label, acc) => {
      const p = plan({ account: acc });
      expect(p.removeFromUser).toHaveLength(4);
      expect(p.setPrivate.email).toBe('an@hcmut.edu.vn');
      expect(p.setPublic).toEqual({});
      expect(p.issues.join()).toMatch(/name/);
    });
});

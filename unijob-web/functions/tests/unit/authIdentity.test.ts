import { describe, expect, it } from 'vitest';
import { identityFromUserRecord } from '../../src/lib/authIdentity.js';

const email = 'an.nguyen@hcmut.edu.vn';
const PHOTO = 'https://lh3.googleusercontent.com/a/an';
const google = (over: Record<string, unknown> = {}) => ({ providerId: 'google.com', email, displayName: 'Nguyễn Văn An', photoURL: PHOTO, ...over });
const record = (provider: Record<string, unknown> | null, over: Record<string, unknown> = {}) =>
  ({ email, emailVerified: true, displayName: 'Phòng Đào tạo', photoURL: 'https://evil.co/logo.png', providerData: provider ? [provider] : [], ...over }) as never;

describe('identityFromUserRecord', () => {
  it('takes the name and photo from the Google provider entry, never the client-writable top-level ones', () => {
    expect(identityFromUserRecord(record(google()))).toEqual({ displayName: 'Nguyễn Văn An', photoURL: PHOTO });
  });
  it('without a matching Google entry: the email local part and no photo', () => {
    expect(identityFromUserRecord(record(null))).toEqual({ displayName: 'an.nguyen', photoURL: '' });
    expect(identityFromUserRecord(record(google({ email: 'pdt@gmail.com' })))).toEqual({ displayName: 'an.nguyen', photoURL: '' });
  });
  it('drops a +tag from the email fallback: its owner chooses that text', () => {
    expect(identityFromUserRecord(record(null, { email: 'an.nguyen+Phong.Dao.Tao@hcmut.edu.vn' }))?.displayName).toBe('an.nguyen');
    expect(identityFromUserRecord(record(null, { email: '+tag@hcmut.edu.vn' }))).toBeNull();
  });
  it.each([['http', 'http://x.co/a.png'], ['too long', `https://x.co/${'a'.repeat(2048)}`], ['missing', undefined], ['non-string', 5]])(
    'drops a photo the applications rule would refuse: %s', (_label, photoURL) => {
      expect(identityFromUserRecord(record(google({ photoURL })))).toEqual({ displayName: 'Nguyễn Văn An', photoURL: '' });
    });
  it('cuts a name to the 100 characters the applications rule accepts', () => {
    expect(identityFromUserRecord(record(google({ displayName: 'a'.repeat(120) })))?.displayName).toBe('a'.repeat(100));
  });
  it('is null for an account that is not a verified HCMUT one', () => {
    expect(identityFromUserRecord(record(google(), { emailVerified: false }))).toBeNull();
    expect(identityFromUserRecord(record(google({ email: 'a@gmail.com' }), { email: 'a@gmail.com' }))).toBeNull();
  });
});

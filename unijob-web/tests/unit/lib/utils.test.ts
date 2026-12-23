import { describe, expect, it } from 'vitest';
import { isValidSchoolEmail } from '@/lib/utils';

describe('isValidSchoolEmail', () => {
  it.each(['a@hcmut.edu.vn', 'An.Nguyen_K22@HCMUT.edu.VN', 'a+tag@hcmut.edu.vn'])('accepts %s', (email) => {
    expect(isValidSchoolEmail(email)).toBe(true);
  });
  it.each([
    'a@gmail.com', 'a@hcmut.edu.vn.evil.com', 'a@evil@hcmut.edu.vn', 'a@sub.hcmut.edu.vn', 'a@evilhcmut.edu.vn',
    'a@hcmutxedu.vn', '@hcmut.edu.vn', 'hcmut.edu.vn', '', 'a b@hcmut.edu.vn', 'a@hcmut.edu.vn\n', null, undefined,
  ])('rejects %j', (email) => {
    expect(isValidSchoolEmail(email)).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { NOT_MEMBER_ERROR, loginErrorMessage } from '@/lib/loginError';

describe('loginErrorMessage', () => {
  it.each(['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled'])('%s is the user backing out: no error', (code) => {
    expect(loginErrorMessage({ code })).toBeNull();
  });

  it('explains a blocked popup and a lost connection', () => {
    expect(loginErrorMessage({ code: 'auth/popup-blocked' })).toMatch(/chặn cửa sổ/);
    expect(loginErrorMessage({ code: 'auth/network-request-failed' })).toMatch(/kết nối mạng/);
  });

  it('never shows the raw SDK message', () => {
    const err = Object.assign(new Error('Firebase: Error (auth/internal-error).'), { code: 'auth/internal-error' });
    expect(loginErrorMessage(err)).toBe('Đăng nhập thất bại, vui lòng thử lại');
    expect(loginErrorMessage(null)).toBe('Đăng nhập thất bại, vui lòng thử lại');
  });

  it('tells an account outside the school domain why it was refused', () => {
    expect(loginErrorMessage(new Error(NOT_MEMBER_ERROR))).toBe(NOT_MEMBER_ERROR);
  });
});

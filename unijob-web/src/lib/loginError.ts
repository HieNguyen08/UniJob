const BACKED_OUT = new Set(['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled']);
export const LOGIN_FALLBACK_ERROR = 'Đăng nhập thất bại, vui lòng thử lại';

/** Toast text for a failed Google sign-in, or null when the user simply closed the popup. */
export function loginErrorMessage(err: unknown): string | null {
  const code = (err as { code?: unknown } | null)?.code;
  if (typeof code === 'string' && BACKED_OUT.has(code)) return null;
  if (code === 'auth/popup-blocked') {
    return 'Trình duyệt đã chặn cửa sổ đăng nhập. Hãy cho phép cửa sổ bật lên rồi thử lại.';
  }
  if (code === 'auth/network-request-failed') return 'Không có kết nối mạng, vui lòng thử lại';
  return LOGIN_FALLBACK_ERROR;
}

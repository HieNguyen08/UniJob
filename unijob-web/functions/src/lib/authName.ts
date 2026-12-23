import type { Auth } from 'firebase-admin/auth';
import { logger } from 'firebase-functions';
import { identityFromUserRecord, nameFromUserRecord, type AuthIdentity } from './authIdentity.js';

/** Sender name of `uid` for a server-signed notification, or '' when none can be trusted. Never throws. */
export type AuthNameOf = (uid: string) => Promise<string>;

/** Name and photo of `uid` for users/{uid}, or null when none can be trusted. Throws when Auth cannot be read. */
export type AuthIdentityOf = (uid: string) => Promise<AuthIdentity | null>;

/** Auth failures return '' so the caller falls back to a generic label instead of dropping the notification. */
export function makeAuthNameOf(auth: Pick<Auth, 'getUser'>): AuthNameOf {
  return async (uid) => {
    try {
      return nameFromUserRecord(await auth.getUser(uid));
    } catch (err) {
      logger.warn('authNameOf: user not readable, using the fallback label', { uid, code: (err as { code?: unknown }).code });
      return '';
    }
  };
}

/** Unlike authNameOf, a temporary Auth failure throws: the caller is a retried trigger and must not store a fallback. */
export function makeAuthIdentityOf(auth: Pick<Auth, 'getUser'>): AuthIdentityOf {
  return async (uid) => {
    try {
      return identityFromUserRecord(await auth.getUser(uid));
    } catch (err) {
      if ((err as { code?: unknown }).code === 'auth/user-not-found') return null;
      throw err;
    }
  };
}

// No runtime imports on purpose: scripts/migrate-private-profiles.mjs loads this file with plain Node.

/** The fields of a firebase-admin `UserRecord` used here. */
export interface AuthRecord {
  email?: string;
  emailVerified: boolean;
  providerData?: { providerId: string; email?: string | null; displayName?: string | null; photoURL?: string | null }[];
}

/** Public identity of a member, stored in users/{uid}. */
export interface AuthIdentity {
  displayName: string;
  /** '' when the account has no usable Google photo. */
  photoURL: string;
}

/** Same limits as applications.create in firestore.rules: a longer value would make every application fail. */
const MAX_NAME = 100;
const MAX_PHOTO_URL = 2048;

const HCMUT_EMAIL = /^([^@\s]+)@hcmut\.edu\.vn$/i;

const isHcmut = (email: unknown): email is string => typeof email === 'string' && HCMUT_EMAIL.test(email);

/** The Google provider entry, only when it carries the account's own verified HCMUT email. */
function hcmutGoogle(user: AuthRecord) {
  if (user.emailVerified !== true || !isHcmut(user.email)) return undefined;
  const google = user.providerData?.find((p) => p.providerId === 'google.com');
  return isHcmut(google?.email) && google.email.toLowerCase() === user.email.toLowerCase() ? google : undefined;
}

/**
 * Names shown to other users must not be user-chosen. Not trusted: any name in a client-written Firestore field,
 * the top-level Auth displayName and token.name (the client can change them with updateProfile), and the Google
 * name of a personal account (anyone can name a Google account anything).
 * Used, in order, only for a verified @hcmut.edu.vn account:
 * 1. the Google provider's displayName, when that provider entry carries the same HCMUT email
 *    (the name comes from the university's Google Workspace directory);
 * 2. the local part of the verified HCMUT email, without a "+tag" (its owner chooses that text);
 * else '' (the caller uses its fallback label).
 */
export function nameFromUserRecord(user: AuthRecord): string {
  if (user.emailVerified !== true || !isHcmut(user.email)) return '';
  const name: unknown = hcmutGoogle(user)?.displayName;
  return (typeof name === 'string' && name.trim()) || (HCMUT_EMAIL.exec(user.email)?.[1].split('+')[0] ?? '');
}

/** Name and photo for users/{uid}, or null when the account is not a verified HCMUT one. */
export function identityFromUserRecord(user: AuthRecord): AuthIdentity | null {
  const displayName = nameFromUserRecord(user).slice(0, MAX_NAME);
  if (!displayName) return null;
  const photo: unknown = hcmutGoogle(user)?.photoURL;
  const usable = typeof photo === 'string' && photo.startsWith('https://') && photo.length <= MAX_PHOTO_URL;
  return { displayName, photoURL: usable ? photo : '' };
}

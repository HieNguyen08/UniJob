import type { DocumentData, Firestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import type { AuthIdentityOf } from '../lib/authName.js';

const hasName = (d: DocumentData): boolean => typeof d.displayName === 'string' && d.displayName.trim() !== '';

/**
 * Whether this users/{uid} write needs the name and photo from Auth: a new profile, a stub completed by the first
 * sign-in, or a profile still without a name. Our own write satisfies none of them, so the trigger does not loop.
 */
export function needsIdentity(before: DocumentData | undefined, after: DocumentData | undefined): boolean {
  if (!after) return false;
  return !before || (before.stub === true && after.stub !== true) || !hasName(after);
}

/**
 * Sets displayName and photoURL of users/{uid} from the Auth record; clients cannot write them. Idempotent: compares
 * with the stored doc, not the event, and writes only what differs.
 */
export async function handleUserWritten(
  db: Firestore,
  uid: string,
  before: DocumentData | undefined,
  after: DocumentData | undefined,
  identityOf: AuthIdentityOf,
): Promise<'updated' | 'unchanged' | 'skipped'> {
  if (!needsIdentity(before, after)) return 'skipped';
  const identity = await identityOf(uid);
  if (!identity) {
    logger.warn('onUserWritten: no verified HCMUT Auth account, profile name left as is', { uid });
    return 'skipped';
  }
  const ref = db.collection('users').doc(uid);
  const stored = (await ref.get()).data();
  if (!stored) return 'skipped';
  // a missing photo counts as '' in the rules, a stored null does not
  const photo: unknown = stored.photoURL === undefined ? '' : stored.photoURL;
  if (stored.displayName === identity.displayName && photo === identity.photoURL) return 'unchanged';
  await ref.update({ ...identity });
  return 'updated';
}

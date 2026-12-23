// Pure planning for scripts/migrate-private-profiles.mjs. Both imports are free of runtime imports, so plain Node can load them.
import { identityFromUserRecord, type AuthIdentity, type AuthRecord } from '../functions/src/lib/authIdentity.ts';
import { PRIVATE_FIELDS, privateValueOk } from '../src/lib/privateProfile.ts';

export interface ProfileInput {
  uid: string;
  /** users/{uid} */
  user: Record<string, unknown>;
  /** userPrivate/{uid}, undefined when it does not exist. */
  privateDoc: Record<string, unknown> | undefined;
  /** The Auth record of uid, null when there is none. */
  account: AuthRecord | null;
}

export interface ProfilePlan {
  uid: string;
  /** Fields to merge into userPrivate/{uid}. */
  setPrivate: Record<string, unknown>;
  /** Private fields to delete from users/{uid}: each one is in userPrivate afterwards, or was null. */
  removeFromUser: string[];
  /** Name and photo to correct in users/{uid}. */
  setPublic: Partial<AuthIdentity>;
  notes: string[];
  /** Left untouched: needs a manual review. */
  issues: string[];
}

const isSet = (value: unknown): boolean => value !== undefined && value !== null;

export function planPrivateProfile({ uid, user, privateDoc, account }: ProfileInput): ProfilePlan {
  const plan: ProfilePlan = { uid, setPrivate: {}, removeFromUser: [], setPublic: {}, notes: [], issues: [] };
  // The rules require the token email, so a forged legacy email would lock the owner out of the private doc.
  const email = account?.email || (typeof user.email === 'string' ? user.email : '');
  const kept: string[] = [];

  for (const field of PRIVATE_FIELDS) {
    if (!(field in user)) continue;
    const legacy = user[field];
    if (isSet(privateDoc?.[field])) {
      if (JSON.stringify(privateDoc?.[field]) !== JSON.stringify(legacy)) kept.push(field);
    } else if (isSet(legacy)) {
      if (field === 'email' ? !email : !privateValueOk(field, legacy)) {
        plan.issues.push(`${field} has an unusable value, left in users`);
        continue;
      }
      plan.setPrivate[field] = field === 'email' ? email : legacy;
      if (field === 'email' && legacy !== email) plan.notes.push('stored email differs from the Auth record, the Auth email is used');
    }
    plan.removeFromUser.push(field);
  }
  if (kept.length > 0) plan.notes.push(`userPrivate already has a different ${kept.join(', ')}, kept`);
  if (Object.keys(plan.setPrivate).length > 0 && !isSet(privateDoc?.email) && email) plan.setPrivate.email = email;

  const identity = account && identityFromUserRecord(account);
  if (!identity) {
    plan.issues.push('no verified HCMUT account, name and photo not checked');
    return plan;
  }
  if (user.displayName !== identity.displayName) plan.setPublic.displayName = identity.displayName;
  // a missing photo counts as '' in the rules, a stored null does not
  if ((user.photoURL === undefined ? '' : user.photoURL) !== identity.photoURL) plan.setPublic.photoURL = identity.photoURL;
  return plan;
}

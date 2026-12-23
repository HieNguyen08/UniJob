// No runtime imports on purpose: scripts/migrate-private-profiles.mjs loads this file with plain Node.
import type { PrivateProfile, User } from '@/types/user';

type Data = Record<string, unknown>;
type StorableField = Exclude<keyof PrivateProfile, 'email'>;

/** Fields that live in userPrivate/{uid}. Profiles not migrated yet still have them in users/{uid}. */
export const PRIVATE_FIELDS = ['email', 'phone', 'studentId', 'bookmarks'] as const satisfies readonly (keyof PrivateProfile)[];
const STORABLE_FIELDS = ['phone', 'studentId', 'bookmarks'] as const satisfies readonly StorableField[];

/** Same limits as match /userPrivate in firestore.rules. */
export const MAX_PHONE = 30;
export const MAX_STUDENT_ID = 30;
export const MAX_BOOKMARKS = 1000;

/** Whether the userPrivate rules accept this value (they cannot check the type of each bookmark). */
export function privateValueOk(field: StorableField, value: unknown): boolean {
  if (field === 'bookmarks') {
    return Array.isArray(value) && value.length <= MAX_BOOKMARKS && value.every((id) => typeof id === 'string');
  }
  return typeof value === 'string' && value.length <= (field === 'phone' ? MAX_PHONE : MAX_STUDENT_ID);
}

const pick = (field: string, privateDoc: Data | undefined, legacy: Data | undefined): unknown =>
  privateDoc?.[field] ?? legacy?.[field];

/**
 * Stored phone, studentId and bookmarks: the private doc wins, then the legacy users/{uid} value. A legacy value the
 * rules would refuse is left out, so it stays readable in users/{uid} until the migration reports it.
 */
export function storablePrivate(privateDoc: Data | undefined, legacy: Data | undefined): Partial<Omit<PrivateProfile, 'email'>> {
  return Object.fromEntries(
    STORABLE_FIELDS.map((f) => [f, pick(f, privateDoc, legacy)] as const).filter(([f, value]) => privateValueOk(f, value))
  );
}

export function withoutPrivate(data: Data): Data {
  return Object.fromEntries(Object.entries(data).filter(([key]) => !(PRIVATE_FIELDS as readonly string[]).includes(key)));
}

/**
 * The owner's full profile. `account` is the signed-in Auth user: its email is the truth, and its name stands in, for
 * the owner's eyes only, until the server has written users/{uid}.displayName.
 */
export function mergeOwnProfile(
  uid: string,
  publicDoc: Data,
  privateDoc: Data | undefined,
  account: { email: string | null; displayName: string | null; photoURL: string | null } | null
): User {
  const value = (field: string, empty: unknown) => pick(field, privateDoc, publicDoc) ?? empty;
  return {
    ...publicDoc,
    ...(publicDoc.displayName ? {} : { displayName: account?.displayName ?? '', photoURL: publicDoc.photoURL || (account?.photoURL ?? '') }),
    uid,
    email: account?.email || value('email', ''),
    phone: value('phone', ''),
    studentId: value('studentId', ''),
    bookmarks: value('bookmarks', []),
  } as User;
}

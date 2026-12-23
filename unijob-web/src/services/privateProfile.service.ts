import { doc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';
import { mergeOwnProfile, storablePrivate } from '@/lib/privateProfile';
import type { PrivateProfile, ProfileEditInput } from '@/types';

type PrivateEdit = Partial<Omit<PrivateProfile, 'email'>>;

/**
 * Change the signed-in user's userPrivate/{uid}, plus optional public profile fields, in one transaction. The first
 * write of a profile that is not migrated yet carries its legacy values over, so nothing is lost.
 */
export async function savePrivateProfile(
  uid: string,
  change: (current: PrivateProfile) => PrivateEdit,
  publicFields?: ProfileEditInput
): Promise<void> {
  const userRef = doc(db, 'users', uid);
  const privateRef = doc(db, 'userPrivate', uid);
  await runTransaction(db, async (tx) => {
    const stored = (await tx.get(privateRef)).data();
    let legacy: Record<string, unknown> = {};
    if (Object.keys(storablePrivate(stored, undefined)).length < 3) {
      const userSnap = await tx.get(userRef);
      if (!userSnap.exists()) throw new Error('Không tìm thấy hồ sơ người dùng');
      legacy = userSnap.data();
    }
    if (publicFields) tx.update(userRef, { ...publicFields, updatedAt: serverTimestamp() });
    tx.set(privateRef, {
      ...storablePrivate(stored, legacy),
      ...change(mergeOwnProfile(uid, legacy, stored, null)),
      email: auth.currentUser?.email ?? '', // the rules require the token email
      updatedAt: serverTimestamp(),
    });
  });
}

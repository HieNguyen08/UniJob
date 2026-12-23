import { doc, getDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { withoutPrivate } from '@/lib/privateProfile';
import { savePrivateProfile } from '@/services/privateProfile.service';
import type { PublicUser, ProfileEditInput } from '@/types';

/**
 * Public profile of any user. Private fields (email, phone, student id, bookmarks) are never returned, even from a
 * profile that is not migrated yet; the owner's full profile comes from getCurrentUserProfile (auth.service).
 */
export async function getUserById(userId: string): Promise<PublicUser | null> {
  const userRef = doc(db, 'users', userId);
  const userSnap = await getDoc(userRef);
  if (userSnap.exists()) {
    return { uid: userSnap.id, ...withoutPrivate(userSnap.data()) } as PublicUser;
  }
  return null;
}

/**
 * Update the own profile. Chỉ các trường hồ sơ; tên và ảnh (từ tài khoản Google), uy tín và bộ đếm job do server ghi
 * (rules chặn). Số điện thoại và MSSV lưu ở userPrivate.
 */
export async function updateUserProfile(userId: string, data: ProfileEditInput): Promise<void> {
  const { phone, studentId, ...publicFields } = data;
  if (phone !== undefined || studentId !== undefined) {
    const edit = { ...(phone !== undefined && { phone }), ...(studentId !== undefined && { studentId }) };
    await savePrivateProfile(userId, () => edit, publicFields);
    return;
  }
  await updateDoc(doc(db, 'users', userId), {
    ...publicFields,
    updatedAt: serverTimestamp(),
  });
}

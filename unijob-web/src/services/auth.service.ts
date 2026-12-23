import {
  signInWithPopup,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  type User as FirebaseUser,
} from 'firebase/auth';
import { doc, getDoc, writeBatch, deleteField, serverTimestamp } from 'firebase/firestore';
import { auth, googleProvider, db } from '@/lib/firebase';
import { NOT_MEMBER_ERROR } from '@/lib/loginError';
import { mergeOwnProfile } from '@/lib/privateProfile';
import { isValidSchoolEmail } from '@/lib/utils';
import type { User } from '@/types';

export { NOT_MEMBER_ERROR };

/**
 * Sign out and throw NOT_MEMBER_ERROR unless the account is a verified HCMUT member. Call it before any
 * Firestore access: the rules deny every read and write of other accounts.
 */
export async function requireHcmutMember(user: FirebaseUser): Promise<void> {
  if (user.emailVerified && !user.isAnonymous && isValidSchoolEmail(user.email)) return;
  try {
    await signOut();
  } catch (error) {
    console.error('Error signing out a non-HCMUT account:', error);
  }
  throw new Error(NOT_MEMBER_ERROR);
}

/**
 * Sign in with Google (restricted to school email)
 */
export async function signInWithGoogle(): Promise<FirebaseUser> {
  const result = await signInWithPopup(auth, googleProvider);
  const user = result.user;
  await requireHcmutMember(user);

  // First sign-in: create the profile, or complete the stub (uid + server fields) the server created before it.
  // No name or photo here: the server sets them from the Google account (onUserWritten), the rules refuse them.
  const userRef = doc(db, 'users', user.uid);
  const userSnap = await getDoc(userRef);
  if (userSnap.exists() && userSnap.data().stub !== true) return user;

  const profile = {
    faculty: '',
    department: '',
    bio: '',
    skills: [],
    isAnonymous: false,
    maxJobLimit: 2, // Default for new users
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  const batch = writeBatch(db);
  if (userSnap.exists()) {
    batch.update(userRef, { ...profile, stub: deleteField() });
  } else {
    batch.set(userRef, {
      ...profile,
      uid: user.uid,
      ratingScore: 0,
      totalRatings: 0,
      activeJobCount: 0,
    });
  }
  const privateRef = doc(db, 'userPrivate', user.uid);
  if (!(await getDoc(privateRef)).exists()) {
    batch.set(privateRef, { email: user.email, phone: '', studentId: '', bookmarks: [], updatedAt: serverTimestamp() });
  }
  await batch.commit();

  return user;
}

/**
 * Sign out
 */
export async function signOut(): Promise<void> {
  return firebaseSignOut(auth);
}

/**
 * Listen to auth state changes
 */
export function onAuthChanged(callback: (user: FirebaseUser | null) => void) {
  return onAuthStateChanged(auth, callback);
}

/**
 * The signed-in user's own profile: public doc merged with the private one. A read failure is thrown, never shown as
 * empty fields (saving the profile form would then erase them).
 */
export async function getCurrentUserProfile(uid: string): Promise<User | null> {
  // One after the other, users first: the migration moves the values from users to userPrivate, so reading both at
  // once could miss them in both.
  const userSnap = await getDoc(doc(db, 'users', uid));
  if (!userSnap.exists()) return null;
  const privateSnap = await getDoc(doc(db, 'userPrivate', uid));
  const account = auth.currentUser?.uid === uid ? auth.currentUser : null;
  return mergeOwnProfile(uid, userSnap.data(), privateSnap.data(), account);
}

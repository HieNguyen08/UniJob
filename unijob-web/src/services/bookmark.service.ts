import { getCurrentUserProfile } from '@/services/auth.service';
import { savePrivateProfile } from '@/services/privateProfile.service';

/** Bookmarks are private: only the owner can read or change them. Returns the new state. */
export async function toggleBookmark(userId: string, jobId: string): Promise<boolean> {
  let isBookmarked = false;
  await savePrivateProfile(userId, ({ bookmarks }) => {
    isBookmarked = !bookmarks.includes(jobId);
    return { bookmarks: isBookmarked ? [...bookmarks, jobId] : bookmarks.filter((id) => id !== jobId) };
  });
  return isBookmarked;
}

export async function getBookmarkedJobIds(userId: string): Promise<string[]> {
  return (await getCurrentUserProfile(userId))?.bookmarks ?? [];
}

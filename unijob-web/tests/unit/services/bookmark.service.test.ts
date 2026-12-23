import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('@/services/auth.service', () => ({ getCurrentUserProfile: vi.fn() }));
vi.mock('@/services/privateProfile.service', () => ({ savePrivateProfile: vi.fn() }));

import { getCurrentUserProfile } from '@/services/auth.service';
import { getBookmarkedJobIds, toggleBookmark } from '@/services/bookmark.service';
import { savePrivateProfile } from '@/services/privateProfile.service';

let saved: unknown;
const current = (bookmarks: string[]) =>
  vi.mocked(savePrivateProfile).mockImplementation(async (_uid, change) => { saved = change({ bookmarks } as never); });
beforeEach(() => vi.clearAllMocks());

it('fails instead of reporting "removed" when the profile does not exist', async () => {
  vi.mocked(savePrivateProfile).mockRejectedValue(new Error('Không tìm thấy hồ sơ người dùng'));
  await expect(toggleBookmark('u', 'j')).rejects.toThrow();
});

it('adds, removes and lists bookmarks', async () => {
  current(['a']);
  await expect(toggleBookmark('u', 'j')).resolves.toBe(true);
  expect(saved).toEqual({ bookmarks: ['a', 'j'] });
  await expect(toggleBookmark('u', 'a')).resolves.toBe(false);
  expect(saved).toEqual({ bookmarks: [] });
  vi.mocked(getCurrentUserProfile).mockResolvedValueOnce({ bookmarks: ['a'] } as never);
  await expect(getBookmarkedJobIds('u')).resolves.toEqual(['a']);
  vi.mocked(getCurrentUserProfile).mockResolvedValueOnce(null);
  await expect(getBookmarkedJobIds('u')).resolves.toEqual([]);
});

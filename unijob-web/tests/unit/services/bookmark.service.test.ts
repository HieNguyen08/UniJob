import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('firebase/firestore', () => ({
  doc: vi.fn(() => ({})),
  getDoc: vi.fn(),
  updateDoc: vi.fn(),
  arrayUnion: vi.fn((id: string) => ({ add: id })),
  arrayRemove: vi.fn((id: string) => ({ remove: id })),
}));
vi.mock('@/lib/firebase', () => ({ db: {} }));

import { getDoc, updateDoc } from 'firebase/firestore';
import { getBookmarkedJobIds, toggleBookmark } from '@/services/bookmark.service';

const user = (data?: Record<string, unknown>) => vi.mocked(getDoc).mockResolvedValue({ exists: () => !!data, data: () => data } as never);
beforeEach(() => vi.clearAllMocks());

it('fails instead of reporting "removed" when the profile does not exist', async () => {
  user();
  await expect(toggleBookmark('u', 'j')).rejects.toThrow();
  expect(updateDoc).not.toHaveBeenCalled();
});

it('adds, removes and lists bookmarks', async () => {
  user({ bookmarks: ['a'] });
  await expect(toggleBookmark('u', 'j')).resolves.toBe(true);
  expect(updateDoc).toHaveBeenLastCalledWith({}, { bookmarks: { add: 'j' } });
  await expect(toggleBookmark('u', 'a')).resolves.toBe(false);
  expect(updateDoc).toHaveBeenLastCalledWith({}, { bookmarks: { remove: 'a' } });
  await expect(getBookmarkedJobIds('u')).resolves.toEqual(['a']);
  user();
  await expect(getBookmarkedJobIds('u')).resolves.toEqual([]);
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(() => ({})),
  doc: vi.fn((_db: unknown, col: string, id: string) => ({ _path: `${col}/${id}`, id })),
  setDoc: vi.fn(),
  getDocs: vi.fn(),
  getDoc: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  serverTimestamp: vi.fn(() => 'SERVER_TS'),
}));
vi.mock('@/lib/firebase', () => ({ db: {} }));

import { getDoc, setDoc } from 'firebase/firestore';
import { getRatingState, rateJob } from '@/services/rating.service';
import type { RatingTarget } from '@/lib/rating';

const target: RatingTarget = {
  jobId: 'j1', workerId: 'w', fromUserId: 'w', toUserId: 'p', type: 'worker-to-poster',
};
const server = { source: 'server', serverVersion: 'completion-v1' };
const stored = (docs: Record<string, Record<string, unknown>>) =>
  vi.mocked(getDoc).mockImplementation((async (ref: { _path: string; id: string }) => ({
    id: ref.id, exists: () => ref._path in docs, data: () => docs[ref._path],
  })) as never);
const denied = Object.assign(new Error('denied'), { code: 'permission-denied' });

beforeEach(() => {
  vi.resetAllMocks();
});
// resetAllMocks restores the doc() implementation given to vi.fn above

describe('getRatingState', () => {
  it('is open when the server recorded the work and this user has not rated', async () => {
    stored({ 'workHistory/j1_w': server });
    await expect(getRatingState(target)).resolves.toEqual({ status: 'open' });
  });
  it('returns the rating this user already submitted', async () => {
    stored({ 'workHistory/j1_w': server, 'ratings/j1_w_p': { score: 4, comment: 'ổn' } });
    await expect(getRatingState(target)).resolves.toEqual({ status: 'rated', rating: { score: 4, comment: 'ổn' } });
  });
  it.each([
    ['no work history', {}],
    ['another version', { 'workHistory/j1_w': { serverVersion: 'old' } }],
  ])('is unavailable with %s, because the rules deny the rating', async (_name, docs) => {
    stored(docs);
    await expect(getRatingState(target)).resolves.toEqual({ status: 'unavailable' });
  });
  it('passes on a read failure', async () => {
    vi.mocked(getDoc).mockRejectedValue(new Error('offline'));
    await expect(getRatingState(target)).rejects.toThrow('offline');
  });
});

describe('rateJob', () => {
  it('writes the trimmed rating and returns it', async () => {
    await expect(rateJob(target, 5, '  tốt ')).resolves.toEqual({
      rating: { score: 5, comment: 'tốt' }, alreadyRated: false,
    });
    expect(vi.mocked(setDoc).mock.calls).toEqual([[
      expect.objectContaining({ _path: 'ratings/j1_w_p' }),
      { jobId: 'j1', fromUserId: 'w', toUserId: 'p', score: 5, comment: 'tốt', type: 'worker-to-poster', createdAt: 'SERVER_TS' },
    ]]);
  });
  it('shows the stored rating when it was already sent from another tab', async () => {
    vi.mocked(setDoc).mockRejectedValue(denied);
    stored({ 'ratings/j1_w_p': { score: 2, comment: 'cũ' } });
    await expect(rateJob(target, 5, '')).resolves.toEqual({
      rating: { score: 2, comment: 'cũ' }, alreadyRated: true,
    });
  });
  it('rethrows the denial when there is no stored rating', async () => {
    vi.mocked(setDoc).mockRejectedValue(denied);
    stored({});
    await expect(rateJob(target, 5, '')).rejects.toBe(denied);
  });
  it('rethrows the original denial when the check itself fails', async () => {
    vi.mocked(setDoc).mockRejectedValue(denied);
    vi.mocked(getDoc).mockRejectedValue(new Error('offline'));
    await expect(rateJob(target, 5, '')).rejects.toBe(denied);
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('firebase/firestore', () => ({
  collection: vi.fn((_db: unknown, name: string) => ({ _col: name })),
  getDocs: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  orderBy: vi.fn(),
  or: vi.fn(),
  Timestamp: class {},
}));
vi.mock('@/lib/firebase', () => ({ db: {} }));
vi.mock('@/services/user.service', () => ({ getUserById: vi.fn() }));

import { getDocs, orderBy, where } from 'firebase/firestore';
import { getUserById } from '@/services/user.service';
import { getCompletedWork, getSmartMatchedWorkers, getWorkHistory, haveWorkedTogether } from '@/services/workHistory.service';

const d = (id: string, data: Record<string, unknown>) => ({ id, data: () => data });
const snap = (docs: ReturnType<typeof d>[]) => ({ docs, empty: docs.length === 0 });
const server = (id: string, user2 = 'w1') => d(id, { user1: 'p', user2, jobId: 'j', jobTitle: 'T', category: 'c', source: 'server', serverVersion: 'completion-v1' });
const sourceOnly = (id: string) => d(id, { user1: 'p', user2: 'w3', jobId: 'j', source: 'server' });
const legacy = (id: string, user2 = 'w2') => d(id, { user1: 'p', user2, jobId: 'j', jobTitle: 'T', category: 'c' });

beforeEach(() => vi.clearAllMocks());

describe('workHistory reads ignore docs without source server', () => {
  it('getWorkHistory', async () => {
    vi.mocked(getDocs).mockResolvedValue(snap([server('a'), legacy('b'), sourceOnly('c')]) as never);
    const res = await getWorkHistory('p');
    expect(res.map((e) => e.id)).toEqual(['a']);
  });

  it('haveWorkedTogether is false with only legacy docs and true with a server doc', async () => {
    vi.mocked(getDocs).mockResolvedValueOnce(snap([legacy('b')]) as never).mockResolvedValueOnce(snap([]) as never);
    await expect(haveWorkedTogether('p', 'w2')).resolves.toBe(false);
    vi.mocked(getDocs).mockResolvedValueOnce(snap([]) as never).mockResolvedValueOnce(snap([server('a')]) as never);
    await expect(haveWorkedTogether('p', 'w1')).resolves.toBe(true);
  });

  it('getSmartMatchedWorkers only counts server docs', async () => {
    vi.mocked(getDocs)
      .mockResolvedValueOnce(snap([server('a'), legacy('b'), sourceOnly('c')]) as never) // workHistory
      .mockResolvedValueOnce(snap([]) as never); // completed jobs
    vi.mocked(getUserById).mockResolvedValue({ displayName: 'W', photoURL: '', faculty: 'f', ratingScore: 5, totalRatings: 3 } as never);
    const res = await getSmartMatchedWorkers('p');
    expect(res.map((w) => w.uid)).toEqual(['w1']);
    expect(getUserById).not.toHaveBeenCalledWith('w2');
    expect(getUserById).not.toHaveBeenCalledWith('w3');
  });
});

describe('getCompletedWork', () => {
  const ts = (ms: number) => ({ toDate: () => new Date(ms), toMillis: () => ms });
  it('returns only completed jobs with a server record of this worker, newest first, titled by the record', async () => {
    vi.mocked(getDocs).mockReset();
    vi.mocked(getDocs)
      .mockResolvedValueOnce(snap([
        d('old', { status: 'completed', postedBy: 'p', assignedTo: ['w1'], title: 'edited later' }),
        d('new', { status: 'completed', postedBy: 'p', assignedTo: ['w1'] }),
        d('unrecorded', { status: 'completed', postedBy: 'p', assignedTo: ['w1'] }),
        d('asPoster', { status: 'completed', postedBy: 'p', assignedTo: ['w1'] }),
        d('running', { status: 'in-progress', postedBy: 'p', assignedTo: ['w1'] }),
      ]) as never)
      .mockResolvedValueOnce(snap([
        d('old_w1', { ...server('x').data(), jobId: 'old', completedAt: ts(10) }),
        d('new_w1', { ...server('x').data(), jobId: 'new', completedAt: ts(50) }),
        d('asPoster_w9', { ...server('x', 'w9').data(), jobId: 'asPoster', completedAt: ts(60) }),
        legacy('unrecorded'),
      ]) as never);
    const res = await getCompletedWork('w1');
    expect(res.map((j) => j.id)).toEqual(['new', 'old']);
    expect(res[0].completedAt).toEqual(new Date(50));
    expect(res[1].title).toBe('T');
    expect(where).toHaveBeenCalledWith('assignedTo', 'array-contains', 'w1');
  });
});

describe('getSmartMatchedWorkers', () => {
  it('sorts jobs itself: status + postedBy + orderBy(createdAt) has no deployed index', async () => {
    vi.mocked(getDocs).mockReset();
    const at = (ms: number) => ({ toMillis: () => ms });
    vi.mocked(getDocs)
      .mockResolvedValueOnce(snap([]) as never)
      .mockResolvedValueOnce(snap([
        d('j1', { title: 'old', assignedTo: ['w'], createdAt: at(1) }),
        d('j2', { title: 'new', assignedTo: ['w'], createdAt: at(2) }),
      ]) as never);
    vi.mocked(getUserById).mockResolvedValue({ displayName: 'W', ratingScore: 5, totalRatings: 3 } as never);
    const [worker] = await getSmartMatchedWorkers('p');
    expect(orderBy).not.toHaveBeenCalled();
    expect(worker.pastWork.map((w) => w.jobTitle)).toEqual(['new', 'old']);
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/job.service', () => ({ getJobs: vi.fn() }));

import { getJobs } from '@/services/job.service';
import { useJobStore } from '@/store/jobStore';

const job = (id: string) => ({ id, title: id, description: '' });

beforeEach(() => {
  vi.mocked(getJobs).mockReset();
});

describe('jobStore', () => {
  it('a slow response for old filters does not replace the newer result', async () => {
    let finishOld!: (v: never) => void;
    vi.mocked(getJobs)
      .mockReturnValueOnce(new Promise((r) => { finishOld = r; }))
      .mockResolvedValueOnce([job('new')] as never);
    useJobStore.getState().setFilters({ faculty: 'A' });
    useJobStore.getState().setFilters({ faculty: 'B' });
    await vi.waitFor(() => expect(useJobStore.getState().jobs.map((j) => j.id)).toEqual(['new']));
    finishOld([job('old')] as never);
    await new Promise((r) => setTimeout(r));
    expect(useJobStore.getState().jobs.map((j) => j.id)).toEqual(['new']);
    expect(useJobStore.getState().isLoading).toBe(false);
  });

  it("'urgent' lists urgent jobs first and keeps newest-first inside each group", async () => {
    const jobs = [['a', false], ['b', true], ['c', false], ['d', true]].map(([id, isUrgent]) => ({ ...job(id as string), isUrgent }));
    vi.mocked(getJobs).mockResolvedValue(jobs as never);
    useJobStore.getState().setFilters({ sortBy: 'urgent' });
    await vi.waitFor(() => expect(useJobStore.getState().jobs.map((j) => j.id)).toEqual(['b', 'd', 'a', 'c']));
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

const batchOps = vi.hoisted(() => ({
  set: vi.fn(),
  update: vi.fn(),
  commit: vi.fn(),
}));

vi.mock('firebase/firestore', () => ({
  collection: vi.fn((_db: unknown, name: string) => ({ _col: name })),
  doc: vi.fn((_db: unknown, col: string, id: string) => ({ _path: `${col}/${id}` })),
  addDoc: vi.fn(),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  deleteDoc: vi.fn(),
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  orderBy: vi.fn(),
  limit: vi.fn(),
  startAfter: vi.fn(),
  onSnapshot: vi.fn(),
  serverTimestamp: vi.fn(() => 'SERVER_TS'),
  writeBatch: vi.fn(() => batchOps),
  arrayUnion: vi.fn((...v: unknown[]) => ({ _union: v })),
}));
vi.mock('@/lib/firebase', () => ({ db: {} }));
vi.mock('@/services/payment.service', () => {
  throw new Error('job.service must not import payment.service (the server creates the escrow)');
});

import { addDoc, getDoc, onSnapshot, setDoc, updateDoc } from 'firebase/firestore';
import {
  acceptApplication,
  applicationsErrorMessage,
  applyForJob,
  createJob,
  hasAppliedToJob,
  subscribeToJobApplications,
  updateApplicationStatus,
} from '@/services/job.service';
import { PROFILE_NAME_ERROR } from '@/lib/deadline';

const snap = (exists: boolean, data: Record<string, unknown> = {}) => ({ exists: () => exists, data: () => data });
const callFor = (fn: { mock: { calls: unknown[][] } }, path: string) =>
  fn.mock.calls.find((c) => (c[0] as { _path: string })._path === path);

beforeEach(() => {
  vi.clearAllMocks();
  batchOps.commit.mockResolvedValue(undefined);
});

describe('createJob', () => {
  // the page sends the identity from its cached profile, which may be stale
  const input = { title: 'T', postedBy: 'u1', isAnonymous: false, postedByName: 'Tên cũ', postedByPhoto: 'old.png' } as never;
  const profile = (data: Record<string, unknown> | null) =>
    vi.mocked(getDoc).mockResolvedValue(snap(data !== null, data ?? {}) as never);
  const written = () => vi.mocked(addDoc).mock.calls[0][1] as Record<string, unknown>;
  beforeEach(() => {
    vi.mocked(addDoc).mockResolvedValue({ id: 'new' } as never);
  });

  it('writes the name and photo of the current profile (the rules compare with it)', async () => {
    profile({ displayName: 'Tên mới', photoURL: 'new.png' });
    expect(await createJob(input)).toBe('new');
    expect((vi.mocked(getDoc).mock.calls[0][0] as unknown as { _path: string })._path).toBe('users/u1');
    expect(written()).toEqual({
      title: 'T', postedBy: 'u1', isAnonymous: false, postedByName: 'Tên mới', postedByPhoto: 'new.png',
      status: 'open', applicants: [], assignedTo: [], createdAt: 'SERVER_TS', updatedAt: 'SERVER_TS',
    });
  });
  it('writes an empty photo when the profile has no photoURL', async () => {
    profile({ displayName: 'Tên mới' });
    await createJob(input);
    expect(written().postedByPhoto).toBe('');
  });
  it('writes the anonymous identity without reading the profile', async () => {
    await createJob({ ...(input as object), isAnonymous: true } as never);
    expect(written()).toMatchObject({ isAnonymous: true, postedByName: 'Ẩn danh', postedByPhoto: '' });
    expect(getDoc).not.toHaveBeenCalled();
  });
  it.each([['a missing profile', null], ['a profile without a name', { uid: 'u1', stub: true }]])('explains %s and writes nothing', async (_label, data) => {
    profile(data);
    await expect(createJob(input)).rejects.toThrow(PROFILE_NAME_ERROR);
    expect(addDoc).not.toHaveBeenCalled();
  });
});

describe('applyForJob', () => {
  beforeEach(() => {
    vi.mocked(getDoc).mockImplementation((async (ref: { _path: string }) =>
      ref._path === 'applications/j1_u1' ? snap(false) : snap(true, { displayName: 'Tên mới', photoURL: 'new.png' })) as never);
  });

  it('batches the application set and the applicants arrayUnion, then commits', async () => {
    const id = await applyForJob('j1', 'u1', 'msg');
    expect(id).toBe('j1_u1');
    // the name and photo stored in the profile now (the rules compare with it)
    expect(callFor(batchOps.set, 'applications/j1_u1')?.[1]).toEqual({
      jobId: 'j1', applicantId: 'u1', applicantName: 'Tên mới', applicantPhoto: 'new.png', message: 'msg', status: 'pending',
      createdAt: 'SERVER_TS', updatedAt: 'SERVER_TS',
    });
    expect(callFor(batchOps.update, 'jobs/j1')?.[1]).toEqual({
      applicants: { _union: ['u1'] },
      updatedAt: 'SERVER_TS',
    });
    expect(batchOps.commit).toHaveBeenCalledTimes(1);
    expect(setDoc).not.toHaveBeenCalled();
    expect(updateDoc).not.toHaveBeenCalled();
    expect(addDoc).not.toHaveBeenCalled(); // no client notification (server trigger sends new_application)
    // the already-applied check and the own profile; no job read for a notification
    expect(vi.mocked(getDoc).mock.calls.map((c) => (c[0] as unknown as { _path: string })._path)).toEqual(['applications/j1_u1', 'users/u1']);
  });

  it('a profile without a name or photo can still apply (empty strings, as the rules expect)', async () => {
    vi.mocked(getDoc).mockImplementation((async (ref: { _path: string }) => snap(ref._path === 'users/u1', { uid: 'u1' })) as never);
    await applyForJob('j1', 'u1', 'msg');
    expect(callFor(batchOps.set, 'applications/j1_u1')?.[1]).toMatchObject({ applicantName: '', applicantPhoto: '' });
  });

  it('throws and writes nothing when the application already exists', async () => {
    vi.mocked(getDoc).mockResolvedValue(snap(true) as never);
    await expect(applyForJob('j1', 'u1', 'm')).rejects.toThrow('Bạn đã ứng tuyển công việc này rồi');
    expect(batchOps.set).not.toHaveBeenCalled();
    expect(batchOps.commit).not.toHaveBeenCalled();
  });

  it('surfaces a commit failure', async () => {
    batchOps.commit.mockRejectedValue(new Error('denied'));
    await expect(applyForJob('j1', 'u1', 'm')).rejects.toThrow('denied');
    expect(batchOps.commit).toHaveBeenCalledTimes(1);
  });

  describe('when the commit is denied', () => {
    const denied = () => Object.assign(new Error('denied'), { code: 'permission-denied' });
    /** The profile returned by each successive read; the last one repeats. */
    const profiles = (...reads: Record<string, unknown>[]) => {
      let n = 0;
      vi.mocked(getDoc).mockImplementation((async (ref: { _path: string }) =>
        ref._path === 'users/u1' ? snap(true, reads[Math.min(n++, reads.length - 1)]) : snap(false)) as never);
    };
    it.each([['name', { displayName: 'An' }], ['photo', { photoURL: 'https://x.co/a.png' }]])('retries once with a profile %s written meanwhile', async (_label, now) => {
      profiles({}, now);
      batchOps.commit.mockRejectedValueOnce(denied());
      await expect(applyForJob('j1', 'u1', 'm')).resolves.toBe('j1_u1');
      expect(batchOps.commit).toHaveBeenCalledTimes(2);
      expect(batchOps.set.mock.calls.map((c) => [c[1].applicantName, c[1].applicantPhoto])).toEqual([
        ['', ''], ['displayName' in now ? 'An' : '', 'photoURL' in now ? 'https://x.co/a.png' : ''],
      ]);
    });
    it('does not retry when the profile is unchanged', async () => {
      profiles({ displayName: 'An' });
      const error = denied();
      batchOps.commit.mockRejectedValue(error);
      await expect(applyForJob('j1', 'u1', 'm')).rejects.toBe(error);
      expect(batchOps.commit).toHaveBeenCalledTimes(1);
    });
    it('retries only once', async () => {
      profiles({}, { displayName: 'A' }, { displayName: 'B' });
      batchOps.commit.mockRejectedValue(denied());
      await expect(applyForJob('j1', 'u1', 'm')).rejects.toThrow('denied');
      expect(batchOps.commit).toHaveBeenCalledTimes(2);
    });
    it('does not re-read the profile for another failure', async () => {
      profiles({}, { displayName: 'An' });
      batchOps.commit.mockRejectedValue(Object.assign(new Error('offline'), { code: 'unavailable' }));
      await expect(applyForJob('j1', 'u1', 'm')).rejects.toThrow('offline');
      expect(batchOps.commit).toHaveBeenCalledTimes(1);
    });
    it('reports the denial when the second profile read fails', async () => {
      let n = 0;
      vi.mocked(getDoc).mockImplementation((async (ref: { _path: string }) => {
        if (ref._path !== 'users/u1') return snap(false);
        if (n++ > 0) throw new Error('offline');
        return snap(true, {});
      }) as never);
      batchOps.commit.mockRejectedValue(denied());
      await expect(applyForJob('j1', 'u1', 'm')).rejects.toThrow('denied');
    });
  });
});

describe('hasAppliedToJob', () => {
  it('is true when the application exists', async () => {
    vi.mocked(getDoc).mockResolvedValue(snap(true) as never);
    expect(await hasAppliedToJob('j1', 'u1')).toBe(true);
    expect(getDoc).toHaveBeenCalledWith({ _path: 'applications/j1_u1' });
  });
  it('is false when it does not', async () => {
    vi.mocked(getDoc).mockResolvedValue(snap(false) as never);
    expect(await hasAppliedToJob('j1', 'u1')).toBe(false);
  });
});

describe('acceptApplication', () => {
  beforeEach(() => {
    vi.mocked(getDoc).mockImplementation((async (ref: { _path: string }) =>
      ref._path === 'applications/j1_u1'
        ? snap(true, { jobId: 'j1', applicantId: 'u1' })
        : snap(true, { title: 'T', postedBy: 'p', paymentType: 'fixed', payment: 5 })) as never);
  });

  it('commits one batch with the application and the job update', async () => {
    await acceptApplication('j1', 'j1_u1', 'u1');
    expect(callFor(batchOps.update, 'applications/j1_u1')?.[1]).toEqual({ status: 'accepted', updatedAt: 'SERVER_TS' });
    expect(callFor(batchOps.update, 'jobs/j1')?.[1]).toEqual({
      assignedTo: ['u1'],
      status: 'in-progress',
      updatedAt: 'SERVER_TS',
    });
    expect(batchOps.commit).toHaveBeenCalledTimes(1);
    expect(updateDoc).not.toHaveBeenCalled();
    expect(getDoc).not.toHaveBeenCalled(); // no job/application reads for a client escrow
    expect(addDoc).not.toHaveBeenCalled();
  });

  it('surfaces a commit failure and runs no side effects', async () => {
    batchOps.commit.mockRejectedValue(new Error('denied'));
    await expect(acceptApplication('j1', 'j1_u1', 'u1')).rejects.toThrow('denied');
    expect(getDoc).not.toHaveBeenCalled();
  });

  describe('with other pending applications', () => {
    beforeEach(() => {
      vi.mocked(getDoc).mockImplementation((async (ref: { _path: string }) => {
        const m = /^applications\/j1_(u\d)$/.exec(ref._path);
        return m
          ? snap(true, { jobId: 'j1', applicantId: m[1] })
          : snap(true, { title: 'T', postedBy: 'p', paymentType: 'fixed', payment: 5 });
      }) as never);
    });

    it('rejects the other pending applications in the same batch', async () => {
      await acceptApplication('j1', 'j1_u1', 'u1', ['j1_u2', 'j1_u3']);
      expect(callFor(batchOps.update, 'applications/j1_u1')?.[1]).toEqual({ status: 'accepted', updatedAt: 'SERVER_TS' });
      expect(callFor(batchOps.update, 'jobs/j1')?.[1]).toEqual({
        assignedTo: ['u1'],
        status: 'in-progress',
        updatedAt: 'SERVER_TS',
      });
      for (const id of ['applications/j1_u2', 'applications/j1_u3']) {
        expect(callFor(batchOps.update, id)?.[1]).toEqual({ status: 'rejected', updatedAt: 'SERVER_TS' });
      }
      expect(batchOps.update).toHaveBeenCalledTimes(4);
      expect(batchOps.commit).toHaveBeenCalledTimes(1);
      expect(updateDoc).not.toHaveBeenCalled();
    });

    it('runs nothing after the commit (the server holds the escrow when the job moves to in-progress)', async () => {
      await acceptApplication('j1', 'j1_u1', 'u1', ['j1_u2', 'j1_u3']);
      expect(batchOps.commit).toHaveBeenCalledTimes(1);
      expect(getDoc).not.toHaveBeenCalled();
      expect(updateDoc).not.toHaveBeenCalled();
      expect(addDoc).not.toHaveBeenCalled();
    });

    it('runs no side effects when the commit fails', async () => {
      batchOps.commit.mockRejectedValue(new Error('denied'));
      await expect(acceptApplication('j1', 'j1_u1', 'u1', ['j1_u2'])).rejects.toThrow('denied');
      expect(getDoc).not.toHaveBeenCalled();
    });

    it('does not reject the accepted application itself', async () => {
      await acceptApplication('j1', 'j1_u1', 'u1', ['j1_u1', 'j1_u2']);
      expect(batchOps.update.mock.calls.filter((c) => (c[0] as { _path: string })._path === 'applications/j1_u1')).toHaveLength(1);
      expect(batchOps.update).toHaveBeenCalledTimes(3);
    });

    it('throws before writing when there are more than 450 other applications', async () => {
      const many = Array.from({ length: 451 }, (_v, i) => `j1_x${i}`);
      await expect(acceptApplication('j1', 'j1_u1', 'u1', many)).rejects.toThrow(/450/);
      expect(batchOps.update).not.toHaveBeenCalled();
      expect(batchOps.commit).not.toHaveBeenCalled();
      await acceptApplication('j1', 'j1_u1', 'u1', many.slice(0, 450));
      expect(batchOps.update).toHaveBeenCalledTimes(452);
    });
  });
});

describe('updateApplicationStatus', () => {
  it.each(['accepted', 'rejected'] as const)('%s only updates the application (no reads, no payment write)', async (status) => {
    await updateApplicationStatus('j1_u1', status);
    expect(callFor(vi.mocked(updateDoc), 'applications/j1_u1')?.[1]).toEqual({ status, updatedAt: 'SERVER_TS' });
    expect(updateDoc).toHaveBeenCalledTimes(1);
    expect(getDoc).not.toHaveBeenCalled();
    expect(addDoc).not.toHaveBeenCalled();
  });
});

describe('subscribeToJobApplications', () => {
  it('passes applications on and returns the unsubscribe function', () => {
    const unsub = vi.fn();
    vi.mocked(onSnapshot).mockReturnValue(unsub as never);
    const onUpdate = vi.fn();
    expect(subscribeToJobApplications('j1', onUpdate, vi.fn())).toBe(unsub);
    const next = vi.mocked(onSnapshot).mock.calls[0][1] as unknown as (s: unknown) => void;
    next({ docs: [{ id: 'j1_u', data: () => ({ status: 'pending' }) }] });
    expect(onUpdate).toHaveBeenCalledWith([{ id: 'j1_u', status: 'pending' }]);
  });
  it('reports a listener failure', () => {
    const onError = vi.fn();
    subscribeToJobApplications('j1', vi.fn(), onError);
    const fail = vi.mocked(onSnapshot).mock.calls[0][2] as unknown as (e: Error) => void;
    const err = new Error('boom');
    fail(err);
    expect(onError).toHaveBeenCalledWith(err);
  });
});

describe('applicationsErrorMessage', () => {
  it('says when access is denied, and otherwise asks to check the network', () => {
    expect(applicationsErrorMessage({ code: 'permission-denied' })).toContain('không có quyền');
    expect(applicationsErrorMessage(new Error('raw'))).toBe('Không tải được danh sách ứng viên. Kiểm tra kết nối mạng rồi thử lại.');
    expect(applicationsErrorMessage(null)).toContain('Không tải được');
  });
});

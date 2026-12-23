import { logger } from 'firebase-functions';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleJobDeleted } from '../../../src/handlers/attachments.js';
import { fakeDb } from '../../support/fakeDb.js';

/** In-memory bucket with the `deleteFiles({ prefix, force })` behaviour of @google-cloud/storage. */
function fakeBucket(names: string[], failures: Record<string, unknown> = {}) {
  const files = new Set(names);
  const deleteFiles = vi.fn(async ({ prefix }: { prefix: string; force: boolean }) => {
    const errors: unknown[] = [];
    for (const name of [...files].filter((n) => n.startsWith(prefix))) {
      if (name in failures) errors.push(failures[name]);
      else files.delete(name);
    }
    if (errors.length > 0) throw errors; // the SDK rejects with an array when force is set
  });
  return { files, deleteFiles };
}
const noJobs = fakeDb();

beforeEach(() => {
  vi.spyOn(logger, 'warn').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('handleJobDeleted', () => {
  it("deletes the deleted job's attachments and nothing else", async () => {
    const keep = ['jobs/ab/attachments/1_x.pdf', 'jobs/a/other/x.pdf', 'jobs/a/attachments2/x.pdf', 'users/a/attachments/x.pdf'];
    const bucket = fakeBucket(['jobs/a/attachments/1_x.pdf', 'jobs/a/attachments/2_y.png', ...keep]);
    await expect(handleJobDeleted(noJobs, bucket, 'a')).resolves.toBe('deleted');
    expect([...bucket.files]).toEqual(keep);
    expect(bucket.deleteFiles).toHaveBeenCalledWith({ prefix: 'jobs/a/attachments/', force: true });
  });
  it('is a no-op when run again', async () => {
    const bucket = fakeBucket(['jobs/a/attachments/1_x.pdf']);
    await handleJobDeleted(noJobs, bucket, 'a');
    await expect(handleJobDeleted(noJobs, bucket, 'a')).resolves.toBe('deleted');
  });
  it.each(['', '.', '..', 'a/b', '/', undefined, null, 42])('never touches the bucket for job id %j', async (jobId) => {
    const bucket = fakeBucket(['jobs/a/attachments/1_x.pdf']);
    await expect(handleJobDeleted(noJobs, bucket, jobId)).resolves.toBe('skipped');
    expect(bucket.deleteFiles).not.toHaveBeenCalled();
  });
  it('keeps the files when a job exists again at that id (late redelivery)', async () => {
    const bucket = fakeBucket(['jobs/a/attachments/1_x.pdf']);
    await expect(handleJobDeleted(fakeDb({ 'jobs/a': { title: 'T' } }), bucket, 'a')).resolves.toBe('skipped');
    expect(bucket.deleteFiles).not.toHaveBeenCalled();
  });
  it('ignores files another delivery already deleted (404)', async () => {
    const gone = Object.assign(new Error('No such object'), { code: 404 });
    const bucket = fakeBucket(['jobs/a/attachments/1_x.pdf'], { 'jobs/a/attachments/1_x.pdf': gone });
    await expect(handleJobDeleted(noJobs, bucket, 'a')).resolves.toBe('deleted');
  });
  it('deletes what it can, then throws an Error so the trigger is retried', async () => {
    const down = Object.assign(new Error('backend error'), { code: 503 });
    const bucket = fakeBucket(['jobs/a/attachments/1_x.pdf', 'jobs/a/attachments/2_y.pdf'], { 'jobs/a/attachments/1_x.pdf': down });
    const err = await handleJobDeleted(noJobs, bucket, 'a').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toMatch(/1 attachment.*backend error/);
    expect([...bucket.files]).toEqual(['jobs/a/attachments/1_x.pdf']);
  });
  it('rethrows a listing failure', async () => {
    const bucket = { deleteFiles: vi.fn().mockRejectedValue(new Error('list failed')) };
    await expect(handleJobDeleted(noJobs, bucket, 'a')).rejects.toThrow('list failed');
  });
});

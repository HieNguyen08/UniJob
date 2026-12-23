import type { Firestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { attachmentsPrefix } from '../lib/attachments.js';
import { readJob } from '../lib/jobs.js';

/** The one Storage bucket method used here (`Bucket` of @google-cloud/storage satisfies it). */
export interface AttachmentBucket {
  deleteFiles(query: { prefix: string; force: boolean }): Promise<unknown>;
}

const NOT_FOUND = 404;

/**
 * Deletes every file under jobs/{jobId}/attachments/ after the job document was deleted. Idempotent: a rerun
 * finds nothing left. Skipped when a job exists at that id again, so a late redelivery cannot delete the
 * attachments of a re-created job.
 */
export async function handleJobDeleted(db: Firestore, bucket: AttachmentBucket, jobId: unknown): Promise<'deleted' | 'skipped'> {
  const prefix = attachmentsPrefix(jobId);
  if (!prefix) {
    logger.warn('onJobDeleted: unusable job id, skipped', { jobId });
    return 'skipped';
  }
  if (await readJob(db, jobId)) {
    logger.warn('onJobDeleted: job exists again, attachments kept', { jobId });
    return 'skipped';
  }
  try {
    // force: one failing file does not stop the others; all failures are then thrown as an array.
    await bucket.deleteFiles({ prefix, force: true });
  } catch (err) {
    if (!Array.isArray(err)) throw err;
    const failures = err.filter((e: { code?: unknown } | undefined) => e?.code !== NOT_FOUND);
    if (failures.length > 0) {
      const first: unknown = failures[0];
      throw new Error(`onJobDeleted: ${failures.length} attachment(s) of job ${String(jobId)} not deleted: ${first instanceof Error ? first.message : String(first)}`, { cause: first });
    }
  }
  return 'deleted';
}

import { logger } from 'firebase-functions';
import { onDocumentDeleted } from 'firebase-functions/v2/firestore';
import { db, defaultBucket } from '../admin.js';
import { DATABASE_ID, REGION } from '../config.js';
import { handleJobDeleted } from '../handlers/attachments.js';
import { eventTooOld } from '../lib/events.js';

/**
 * Deletes a deleted job's attachments from Storage. Retried: skips return, unexpected errors throw and Cloud
 * Functions retries. Events older than 24 hours are logged and dropped.
 */
export const onJobDeleted = onDocumentDeleted(
  { document: 'jobs/{jobId}', database: DATABASE_ID, region: REGION, retry: true },
  async (event) => {
    const { jobId } = event.params;
    if (eventTooOld(event.time)) {
      logger.error('onJobDeleted: event too old, dropped', { jobId, time: event.time });
      return;
    }
    await handleJobDeleted(db, defaultBucket(), jobId);
  },
);

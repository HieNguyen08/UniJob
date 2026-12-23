import { logger } from 'firebase-functions';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { authIdentityOf, db } from '../admin.js';
import { DATABASE_ID, REGION } from '../config.js';
import { handleUserWritten } from '../handlers/users.js';
import { eventTooOld } from '../lib/events.js';

/**
 * Binds a profile's name and photo to the Auth record. Retried: skips return, unexpected errors throw and Cloud
 * Functions retries. Events older than 24 hours are logged and dropped.
 */
export const onUserWritten = onDocumentWritten(
  { document: 'users/{userId}', database: DATABASE_ID, region: REGION, retry: true },
  async (event) => {
    const { userId } = event.params;
    if (eventTooOld(event.time)) {
      logger.error('onUserWritten: event too old, dropped', { userId, time: event.time });
      return;
    }
    await handleUserWritten(db, userId, event.data?.before.data(), event.data?.after.data(), authIdentityOf);
  },
);

import { FieldValue, type DocumentReference, type DocumentSnapshot, type Firestore } from 'firebase-admin/firestore';
import type { NotificationType } from './types.js';

export interface NotificationExtras {
  jobId?: string;
  jobTitle?: string;
  fromName?: string;
}

export interface NotificationInput {
  userId: string;
  type: NotificationType;
  message: string;
  extras?: NotificationExtras;
  /**
   * Id of the thing that caused the notification (e.g. the application id). The document id is
   * `${type}_${sourceId}`, so the same event always maps to the same document and different
   * notification types never collide.
   */
  sourceId: string;
}

const EXTRA_KEYS = ['jobId', 'jobTitle', 'fromName'] as const;
const GRPC_ALREADY_EXISTS = 6;
const MAX_ID_BYTES = 1500;

/** Firestore document-id rules; a '/' would silently write into a subcollection path. */
function assertValidId(id: string, label: string): void {
  const invalid =
    !id ||
    id.includes('/') ||
    id === '.' ||
    id === '..' ||
    /^__.*__$/.test(id) ||
    Buffer.byteLength(id, 'utf8') > MAX_ID_BYTES;
  if (invalid) throw new Error(`writeNotification: invalid ${label} ${JSON.stringify(id.slice(0, 80))}`);
}

export function assertValidSourceId(sourceId: string): void {
  assertValidId(sourceId, 'sourceId');
}

/**
 * Validates the input and returns the document reference and data writeNotification would write, for
 * handlers that create the notification inside their own transaction.
 */
export function prepareNotification(
  db: Firestore,
  input: NotificationInput,
): { ref: DocumentReference; data: Record<string, unknown> } {
  assertValidSourceId(input.sourceId);
  if (!input.userId) throw new Error('writeNotification: userId is required');
  const id = `${input.type}_${input.sourceId}`;
  assertValidId(id, 'notification id');
  const extras: Record<string, string> = {};
  for (const key of EXTRA_KEYS) {
    const value = input.extras?.[key];
    if (typeof value === 'string') extras[key] = value;
  }
  return {
    ref: db.collection('notifications').doc(id),
    data: {
      ...extras,
      userId: input.userId,
      type: input.type,
      message: input.message,
      read: false,
      source: 'server',
      createdAt: FieldValue.serverTimestamp(),
    },
  };
}

/** True when the server already delivered this notification (a legacy client document does not count). */
export function alreadyDelivered(existing: DocumentSnapshot): boolean {
  return existing.exists && existing.get('source') === 'server';
}

/**
 * Creates notifications/{type}_{sourceId} marked `source: 'server'`. Returns false (no write) if the
 * server already delivered that event, so retried or duplicated triggers are no-ops.
 *
 * Before slice 3 clients could create notifications/{anyId}, so a legacy document may exist at this
 * id without `source: 'server'`: it is replaced, not treated as a duplicate. Clients can no longer
 * create notifications, and the rules forbid them from setting `source`.
 */
export async function writeNotification(db: Firestore, input: NotificationInput): Promise<boolean> {
  const { ref, data } = prepareNotification(db, input);
  try {
    await ref.create(data);
    return true;
  } catch (err) {
    if ((err as { code?: unknown }).code !== GRPC_ALREADY_EXISTS) throw err;
  }
  return db.runTransaction(async (tx) => {
    if (alreadyDelivered(await tx.get(ref))) return false;
    tx.set(ref, data);
    return true;
  });
}

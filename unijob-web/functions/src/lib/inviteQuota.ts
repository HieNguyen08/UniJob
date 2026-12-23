import { Timestamp } from 'firebase-admin/firestore';
import { vnDateKey, vnDayEndMillis } from './deadline.js';

/** New invites one poster may send per Vietnam calendar day, across all of their jobs. */
export const INVITE_DAILY_LIMIT = 20;
/** Server-only collection: no match in firestore.rules, so clients can neither read nor write it. */
export const INVITE_QUOTAS = 'inviteQuotas';
/** Counters are useless once their day is over; kept a week for support, then the TTL policy deletes them. */
const RETENTION_MS = 7 * 86_400_000;

/** The counter document of one poster for the Vietnam day `now` (epoch millis) falls on. */
export function inviteQuotaFor(uid: string, now: number): { id: string; fields: { uid: string; day: string; expiresAt: Timestamp } } {
  const day = vnDateKey(now);
  const expiresAt = Timestamp.fromMillis(vnDayEndMillis(Timestamp.fromMillis(now)) + RETENTION_MS);
  return { id: `${uid}_${day}`, fields: { uid, day, expiresAt } };
}

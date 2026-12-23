import type { Notification } from '@/types/notification';

/** Page a notification opens. "Please check and confirm" goes to the only page that can confirm. */
export function notificationPath(n: Pick<Notification, 'type' | 'jobId'>): string | null {
  if (!n.jobId) return null;
  return n.type === 'completion_requested' ? `/my-jobs/acceptance?jobId=${n.jobId}` : `/jobs/${n.jobId}`;
}

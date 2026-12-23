import type { JobCompletion, JobStatus } from '@/types';

export type WorkStatus = 'in-progress' | 'pending' | 'completed' | 'finding' | 'cancelled';
type Confirmations = Pick<JobCompletion, 'workerConfirmed' | 'posterConfirmed'>;

/** Status shown for a job; 'pending' = the worker has reported and the poster has not confirmed yet. */
export function workStatus(jobStatus: JobStatus, completion: Confirmations | null): WorkStatus {
  if (jobStatus === 'cancelled' || jobStatus === 'completed') return jobStatus;
  if (jobStatus !== 'in-progress') return 'finding';
  return completion?.workerConfirmed && !completion.posterConfirmed ? 'pending' : 'in-progress';
}

export function postedSubtitle(workerName: string | null, createdAt: { toDate: () => Date } | null | undefined): string {
  if (workerName) return `Người làm: ${workerName}`;
  if (!createdAt) return 'Chưa có người làm';
  const d = createdAt.toDate();
  return `Đăng ngày ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

const ACCEPTANCE_LABEL: Record<WorkStatus, string> = {
  pending: 'Chờ bạn xác nhận',
  'in-progress': 'Chờ người làm báo hoàn thành',
  completed: 'Đã hoàn thành',
  cancelled: 'Đã hủy',
  finding: 'Chưa có người làm',
};

/** What the acceptance page shows; the server only accepts a confirmation while the job is in progress. */
export function acceptanceState(jobStatus: JobStatus, completion: Confirmations | null) {
  const status = workStatus(jobStatus, completion);
  return {
    label: ACCEPTANCE_LABEL[status],
    showConfirm: status === 'pending' || status === 'in-progress',
    canConfirm: status === 'pending',
  };
}

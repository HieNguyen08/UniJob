import type { Job, JobStatus } from '@/types';
import type { User } from '@/types/user';

/** Average of the ratings received. ratingScore also subtracts cancel penalties, so it is only the fallback for old profiles. */
export function averageRating(user: Pick<User, 'ratingScore' | 'ratingAverage'>): number {
  return user.ratingAverage ?? user.ratingScore ?? 0;
}

const JOB_STATUS_LABEL: Record<JobStatus, string> = {
  open: 'Mở',
  'in-progress': 'Đang thực hiện',
  completed: 'Hoàn thành',
  cancelled: 'Đã hủy',
};

export function jobStatusLabel(status: JobStatus): string {
  return JOB_STATUS_LABEL[status];
}

/** Activity list of a profile, newest first. Anonymous posts are listed only on the poster's own profile. */
export function profileJobs(posted: Job[], worked: Job[], isOwnProfile: boolean): Job[] {
  return [...posted.filter((j) => isOwnProfile || !j.isAnonymous), ...worked].sort(
    (a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0)
  );
}

import { isValidSchoolEmail } from '@/lib/utils';
import type { Job, JobStatus } from '@/types';
import type { User } from '@/types/user';

/** Average of the ratings received. ratingScore also subtracts cancel penalties, so it is only the fallback for old profiles. */
export function averageRating(user: Pick<User, 'ratingScore' | 'ratingAverage'>): number {
  return user.ratingAverage ?? user.ratingScore ?? 0;
}

/** Google's `hd` parameter is only a hint, so an account outside the school domain can have a profile. */
export function isVerifiedStudent(email: string | undefined): boolean {
  return !!email && isValidSchoolEmail(email);
}

/** Same limit as the applications rule: a longer name would make every application fail. */
const MAX_DISPLAY_NAME = 100;

export function displayNameError(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return 'Họ và tên không được để trống';
  return trimmed.length > MAX_DISPLAY_NAME ? `Họ và tên tối đa ${MAX_DISPLAY_NAME} ký tự` : null;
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

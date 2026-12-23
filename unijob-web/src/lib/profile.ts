import { MAX_PHONE, MAX_STUDENT_ID, privateValueOk } from '@/lib/privateProfile';
import type { Job, JobStatus, ProfileEditInput } from '@/types';
import type { User } from '@/types/user';

/** Average of the ratings received. ratingScore also subtracts cancel penalties, so it is only the fallback for old profiles. */
export function averageRating(user: Pick<User, 'ratingScore' | 'ratingAverage'>): number {
  return user.ratingAverage ?? user.ratingScore ?? 0;
}

/** Initial values of the profile form. */
export function profileForm(user: User | null) {
  return {
    faculty: user?.faculty || '',
    department: user?.department || '',
    studentId: user?.studentId || '',
    phone: user?.phone || '',
    bio: user?.bio || '',
    skills: user?.skills?.join(', ') || '',
  };
}

const PRIVATE_EDIT_ERROR = {
  phone: `Số điện thoại tối đa ${MAX_PHONE} ký tự`,
  studentId: `MSSV tối đa ${MAX_STUDENT_ID} ký tự`,
};

/**
 * What to save from the profile form. Phone and student id are sent only when the user changed them: an old value the
 * rules refuse (too long, not a string) must not block saving the other fields.
 */
export function profileEdit(form: ReturnType<typeof profileForm>, user: User): { data: ProfileEditInput } | { error: string } {
  const before = profileForm(user);
  const data: ProfileEditInput = {
    faculty: form.faculty,
    department: form.department,
    bio: form.bio,
    skills: form.skills.split(',').map((s) => s.trim()).filter(Boolean),
  };
  for (const field of ['phone', 'studentId'] as const) {
    if (form[field] === before[field]) continue;
    if (!privateValueOk(field, form[field])) return { error: PRIVATE_EDIT_ERROR[field] };
    data[field] = form[field];
  }
  return { data };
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

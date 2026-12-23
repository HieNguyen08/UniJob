import type { Job, Rating, RatingType } from '@/types';

/** firestore.rules: comment.size() <= 1000. */
export const MAX_RATING_COMMENT = 1000;
export const RATING_NO_SCORE_ERROR = 'Chọn số sao (từ 1 đến 5) trước khi gửi.';
export const RATING_SCORES = [1, 2, 3, 4, 5] as const;
const SCORE_TEXT = ['Rất tệ', 'Chưa tốt', 'Bình thường', 'Tốt', 'Tuyệt vời'];

export type SubmittedScore = Pick<Rating, 'score' | 'comment'>;

export interface RatingTarget {
  jobId: string;
  /** assignedTo[0]: the rules look up the server work history under this worker. */
  workerId: string;
  fromUserId: string;
  toUserId: string;
  type: RatingType;
}

/** Whom this user may rate for the job (same conditions as the `ratings` create rule), or null. */
export function ratingTarget(
  job: Pick<Job, 'id' | 'status' | 'postedBy' | 'assignedTo'>,
  uid: string | undefined
): RatingTarget | null {
  const workerId = job.assignedTo?.[0];
  if (!uid || job.status !== 'completed' || !workerId) return null;
  const isPoster = uid === job.postedBy;
  if (!isPoster && !job.assignedTo.includes(uid)) return null;
  const toUserId = isPoster ? workerId : job.postedBy;
  if (toUserId === uid) return null;
  return { jobId: job.id, workerId, fromUserId: uid, toUserId, type: isPoster ? 'poster-to-worker' : 'worker-to-poster' };
}

export function starLabel(score: number): string {
  return `${score} sao, ${SCORE_TEXT[score - 1]}`;
}

export function ratingInputError(score: number, comment: string): string | null {
  if (!Number.isInteger(score) || score < 1 || score > 5) return RATING_NO_SCORE_ERROR;
  if (comment.length > MAX_RATING_COMMENT) return `Nhận xét dài tối đa ${MAX_RATING_COMMENT} ký tự.`;
  return null;
}

export function ratingErrorMessage(err: unknown): string {
  switch ((err as { code?: unknown } | null)?.code) {
    case 'permission-denied':
      return 'Đánh giá bị từ chối. Chỉ người đăng và người làm của công việc đã hoàn thành mới đánh giá được, mỗi người một lần.';
    case 'unavailable':
      return 'Chưa gửi được đánh giá vì mất kết nối. Kiểm tra kết nối mạng rồi thử lại.';
    case 'unauthenticated':
      return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để đánh giá.';
    default:
      return 'Chưa gửi được đánh giá, vui lòng thử lại.';
  }
}

import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { Star } from 'lucide-react';
import toast from 'react-hot-toast';
import {
  MAX_RATING_COMMENT,
  RATING_SCORES,
  ratingErrorMessage,
  ratingInputError,
  ratingTarget,
  starLabel,
  type RatingTarget,
  type SubmittedScore,
} from '@/lib/rating';
import { getRatingState, rateJob, type RatingState } from '@/services/rating.service';
import type { Job } from '@/types';

const starClass = (filled: boolean) =>
  `h-7 w-7 ${filled ? 'fill-yellow-400 text-yellow-400' : 'text-gray-300'}`;

export function SubmittedRating({ rating }: { rating: SubmittedScore }) {
  return (
    <div>
      <p className="mb-2 text-sm text-[var(--color-muted-foreground)]">Bạn đã gửi đánh giá này:</p>
      <div role="img" aria-label={starLabel(rating.score)} className="flex gap-1">
        {RATING_SCORES.map((n) => (
          <Star key={n} aria-hidden="true" className={starClass(n <= rating.score)} />
        ))}
      </div>
      <p className="mt-3 whitespace-pre-wrap break-words text-sm">{rating.comment || 'Không có nhận xét'}</p>
    </div>
  );
}

export function RatingForm({
  submitting,
  error,
  onEdit,
  onSubmit,
}: {
  submitting: boolean;
  error: string | null;
  /** Any field changed: the shown error no longer applies. */
  onEdit?: () => void;
  onSubmit: (score: number, comment: string) => void;
}) {
  const id = useId();
  const [score, setScore] = useState(0);
  const [comment, setComment] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!submitting) onSubmit(score, comment);
  };

  return (
    <form onSubmit={handleSubmit} onChange={onEdit} noValidate>
      <fieldset disabled={submitting}>
        <legend className="mb-2 text-sm font-medium">Số sao</legend>
        <div className="flex flex-wrap items-center gap-1">
          {RATING_SCORES.map((n) => (
            <label
              key={n}
              title={starLabel(n)}
              className="relative cursor-pointer rounded-lg p-1 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--color-primary)]"
            >
              <input
                type="radio"
                name={`${id}-score`}
                value={n}
                checked={score === n}
                onChange={() => setScore(n)}
                aria-label={starLabel(n)}
                className="sr-only"
              />
              <Star aria-hidden="true" className={starClass(n <= score)} />
            </label>
          ))}
          {score > 0 && (
            <span aria-hidden="true" className="ml-2 text-sm text-[var(--color-muted-foreground)]">
              {starLabel(score)}
            </span>
          )}
        </div>
      </fieldset>

      <label htmlFor={`${id}-comment`} className="mb-1 mt-4 block text-sm font-medium">
        Nhận xét (không bắt buộc)
      </label>
      <textarea
        id={`${id}-comment`}
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        maxLength={MAX_RATING_COMMENT}
        rows={3}
        disabled={submitting}
        aria-describedby={`${id}-hint`}
        className="w-full rounded-xl border border-[var(--color-border)] p-3 text-sm outline-none focus:border-[var(--color-primary)] disabled:opacity-50"
      />
      <p id={`${id}-hint`} className="mt-1 text-xs text-[var(--color-muted-foreground)]">
        {comment.length}/{MAX_RATING_COMMENT} ký tự. Đánh giá không sửa được sau khi gửi.
      </p>

      {error && (
        <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>
      )}

      <button
        type="submit"
        disabled={submitting}
        className="mt-4 rounded-xl bg-[var(--color-primary)] px-5 py-2.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
      >
        {submitting ? 'Đang gửi...' : 'Gửi đánh giá'}
      </button>
    </form>
  );
}

function RatingPanel({ target }: { target: RatingTarget }) {
  const [state, setState] = useState<RatingState | { status: 'loading' | 'error' }>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getRatingState(target)
      .then((loaded) => {
        if (!cancelled) setState(loaded);
      })
      .catch((err) => {
        console.error('Error loading rating:', err);
        if (!cancelled) setState({ status: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, [target, attempt]);

  const handleSubmit = async (score: number, comment: string) => {
    const invalid = ratingInputError(score, comment);
    setError(invalid);
    if (invalid) return;
    setSubmitting(true);
    try {
      const { rating, alreadyRated } = await rateJob(target, score, comment);
      setState({ status: 'rated', rating });
      if (alreadyRated) toast.error('Bạn đã đánh giá công việc này trước đó.');
      else toast.success('Đã gửi đánh giá!');
    } catch (err) {
      console.error('Error submitting rating:', err);
      setError(ratingErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  switch (state.status) {
    case 'loading':
      return <p role="status" className="text-sm text-[var(--color-muted-foreground)]">Đang tải đánh giá...</p>;
    case 'error':
      return (
        <div role="alert" className="text-sm">
          <p>Không tải được trạng thái đánh giá. Kiểm tra kết nối mạng rồi thử lại.</p>
          <button
            type="button"
            onClick={() => {
              setState({ status: 'loading' });
              setAttempt((n) => n + 1);
            }}
            className="mt-2 text-[var(--color-primary)] hover:underline"
          >
            Thử lại
          </button>
        </div>
      );
    case 'unavailable':
      return (
        <p className="text-sm text-[var(--color-muted-foreground)]">
          Không thể đánh giá vì công việc này chưa có xác nhận hoàn thành từ hệ thống.
        </p>
      );
    case 'rated':
      return <SubmittedRating rating={state.rating} />;
    case 'open':
      return <RatingForm submitting={submitting} error={error} onEdit={() => setError(null)} onSubmit={handleSubmit} />;
  }
}

/** Rating card for the poster or the worker of a completed job; renders nothing for anyone else. */
export default function JobRating({ job, uid, workerName }: { job: Job; uid?: string; workerName?: string }) {
  const headingId = useId();
  const target = useMemo(() => ratingTarget(job, uid), [job, uid]);
  if (!target) return null;

  const role = target.type === 'poster-to-worker' ? 'người làm' : 'người đăng';
  const name = target.type === 'poster-to-worker' ? workerName : job.isAnonymous ? undefined : job.postedByName;

  return (
    <section
      aria-labelledby={headingId}
      className="rounded-2xl border border-[var(--color-border)] bg-white p-6"
    >
      <h2 id={headingId} className="mb-3 text-base font-semibold">
        Đánh giá {role}{name ? `: ${name}` : ''}
      </h2>
      <RatingPanel key={`${target.jobId}_${target.fromUserId}`} target={target} />
    </section>
  );
}

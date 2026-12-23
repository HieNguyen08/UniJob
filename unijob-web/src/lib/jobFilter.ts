import type { Job } from '@/types';

export type JobMode = 'online' | 'offline' | '';

/** Online/offline filter. The create form stores the mode in `location`; 'onsite' (at school) counts as offline. */
export function matchesMode(job: Pick<Job, 'location'>, mode: JobMode): boolean {
  if (!mode) return true;
  if (mode === 'online') return job.location === 'online';
  return job.location === 'offline' || job.location === 'onsite';
}

/** Poster rating for a card: a user nobody has rated (0 or missing) is new, not badly rated. */
export function ratingLabel(score: number | null | undefined): string {
  return score && score > 0 ? score.toFixed(1) : 'Mới';
}

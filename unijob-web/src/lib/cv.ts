import { JOB_CATEGORIES } from '@/lib/constants';
import type { Job, Rating } from '@/types';

/** "2 giờ/ngày", "3 ngày", "1 tuần": a rate or a calendar span, not a number of hours worked. */
const NOT_A_TOTAL = /ngày|tuần|tháng|buổi|mỗi|học kỳ/;
const HOURS = /(\d+(?:[.,]\d+)?)(?:\s*(?:-|–|đến)\s*\d+(?:[.,]\d+)?)?\s*(?:giờ|tiếng|h)(?!\p{L})(\d{1,2})?/u;
const MINUTES = /(\d+)\s*(?:phút|p)(?!\p{L})/u;

/** Hours stated in the free-text job duration (a range counts its lower end), or null when it states none. */
export function durationHours(duration: string | undefined): number | null {
  const text = (duration ?? '').trim().toLowerCase();
  if (NOT_A_TOTAL.test(text)) return null;
  const hours = HOURS.exec(text);
  const minutes = MINUTES.exec(text);
  if (!hours && !minutes) return null;
  return Number((hours?.[1] ?? '0').replace(',', '.')) + (Number(hours?.[2] ?? 0) + Number(minutes?.[1] ?? 0)) / 60;
}

/** Sum of the stated hours: "12", "12+" when some jobs state none, "N/A" when no job does. */
export function totalHoursLabel(jobs: Pick<Job, 'duration'>[]): string {
  if (jobs.length === 0) return '0';
  const known = jobs.map((j) => durationHours(j.duration)).filter((h) => h !== null);
  if (known.length === 0) return 'N/A';
  const total = Math.round(known.reduce((sum, h) => sum + h, 0) * 10) / 10;
  return `${total}${known.length < jobs.length ? '+' : ''}`;
}

export function categoryLabel(category: string): string {
  return JOB_CATEGORIES.find((c) => c.value === category)?.label ?? 'Khác';
}

/** Ratings received as a worker; ratings workers gave this user as a poster do not belong on a CV. */
export function ratingsFromHirers<T extends Pick<Rating, 'type'>>(ratings: T[]): T[] {
  return ratings.filter((r) => r.type === 'poster-to-worker');
}

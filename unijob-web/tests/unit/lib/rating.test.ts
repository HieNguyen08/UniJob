import { describe, expect, it } from 'vitest';
import {
  MAX_RATING_COMMENT,
  RATING_NO_SCORE_ERROR,
  ratingErrorMessage,
  ratingInputError,
  ratingTarget,
  starLabel,
} from '@/lib/rating';

const job = { id: 'j1', status: 'completed', postedBy: 'poster', assignedTo: ['worker'] } as const;
const asJob = (over: Record<string, unknown> = {}) => ({ ...job, ...over }) as never;

describe('ratingTarget', () => {
  it('lets the poster rate the assigned worker', () => {
    expect(ratingTarget(asJob(), 'poster')).toEqual({
      jobId: 'j1', workerId: 'worker', fromUserId: 'poster', toUserId: 'worker', type: 'poster-to-worker',
    });
  });
  it('lets the assigned worker rate the poster', () => {
    expect(ratingTarget(asJob(), 'worker')).toEqual({
      jobId: 'j1', workerId: 'worker', fromUserId: 'worker', toUserId: 'poster', type: 'worker-to-poster',
    });
  });
  it.each(['open', 'in-progress', 'cancelled'])('has no target while the job is %s', (status) => {
    expect(ratingTarget(asJob({ status }), 'poster')).toBeNull();
  });
  it('has no target for an outsider, a signed-out user or a job without a worker', () => {
    expect(ratingTarget(asJob(), 'mallory')).toBeNull();
    expect(ratingTarget(asJob(), undefined)).toBeNull();
    expect(ratingTarget(asJob({ assignedTo: [] }), 'poster')).toBeNull();
    expect(ratingTarget(asJob({ assignedTo: undefined }), 'poster')).toBeNull();
  });
  it('never lets someone rate themselves', () => {
    expect(ratingTarget(asJob({ assignedTo: ['poster'] }), 'poster')).toBeNull();
  });
});

describe('ratingInputError', () => {
  it.each([0, 6, 4.5, NaN])('asks for a star when the score is %s', (score) => {
    expect(ratingInputError(score, '')).toBe(RATING_NO_SCORE_ERROR);
  });
  it('accepts 1 to 5 stars with an empty or a full-length comment', () => {
    expect(ratingInputError(1, '')).toBeNull();
    expect(ratingInputError(5, 'ố'.repeat(MAX_RATING_COMMENT))).toBeNull();
  });
  it('rejects a comment over the rules limit of 1000 characters', () => {
    expect(ratingInputError(5, 'x'.repeat(1001))).toContain('1000');
  });
});

describe('starLabel', () => {
  it('names the number of stars and what it means', () => {
    expect([1, 2, 3, 4, 5].map(starLabel)).toEqual([
      '1 sao, Rất tệ', '2 sao, Chưa tốt', '3 sao, Bình thường', '4 sao, Tốt', '5 sao, Tuyệt vời',
    ]);
  });
});

describe('ratingErrorMessage', () => {
  it.each([
    ['permission-denied', 'từ chối'],
    ['unavailable', 'kết nối mạng'],
    ['unauthenticated', 'đăng nhập'],
    ['internal', 'thử lại'],
  ])('explains %s', (code, text) => {
    expect(ratingErrorMessage(Object.assign(new Error('raw english'), { code }))).toContain(text);
  });
  it('never shows a raw message', () => {
    expect(ratingErrorMessage(new Error('raw english'))).not.toContain('raw');
    expect(ratingErrorMessage(null)).toContain('thử lại');
  });
});

import { describe, expect, it } from 'vitest';
import { averageRating, displayNameError, isVerifiedStudent, jobStatusLabel, profileJobs } from '@/lib/profile';
import type { Job } from '@/types';

describe('averageRating', () => {
  it('is the rating average without cancel penalties', () => {
    expect(averageRating({ ratingAverage: 5, ratingScore: 3 })).toBe(5);
  });
  it('falls back to the score on profiles without an average', () => {
    expect(averageRating({ ratingScore: 4.2 })).toBe(4.2);
    expect(averageRating({} as never)).toBe(0);
  });
});

describe('isVerifiedStudent', () => {
  it('needs a school email', () => {
    expect(isVerifiedStudent('a@hcmut.edu.vn')).toBe(true);
    expect(isVerifiedStudent('a@gmail.com')).toBe(false);
    expect(isVerifiedStudent(undefined)).toBe(false);
  });
});

describe('displayNameError', () => {
  it('rejects a blank name and one the application rules would refuse', () => {
    expect(displayNameError('   ')).toMatch(/không được để trống/);
    expect(displayNameError('a'.repeat(101))).toMatch(/100/);
    expect(displayNameError('Nguyễn Văn A')).toBeNull();
  });
});

it('jobStatusLabel does not call a cancelled job open', () => {
  expect(jobStatusLabel('cancelled')).toBe('Đã hủy');
  expect(jobStatusLabel('open')).toBe('Mở');
  expect(jobStatusLabel('in-progress')).toBe('Đang thực hiện');
  expect(jobStatusLabel('completed')).toBe('Hoàn thành');
});

describe('profileJobs', () => {
  const at = (s: number) => ({ toMillis: () => s });
  const job = (id: string, s: number, isAnonymous = false) => ({ id, isAnonymous, createdAt: at(s) }) as unknown as Job;
  it('merges posted and worked jobs, newest first', () => {
    expect(profileJobs([job('p', 1)], [job('w', 2)], true).map((j) => j.id)).toEqual(['w', 'p']);
  });
  it('hides anonymous posts from other people but not from the poster', () => {
    const posted = [job('anon', 2, true), job('p', 1)];
    expect(profileJobs(posted, [], false).map((j) => j.id)).toEqual(['p']);
    expect(profileJobs(posted, [], true).map((j) => j.id)).toEqual(['anon', 'p']);
  });
});

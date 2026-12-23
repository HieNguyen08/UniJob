import { describe, expect, it } from 'vitest';
import { averageRating, jobStatusLabel, profileEdit, profileForm, profileJobs } from '@/lib/profile';
import type { Job, User } from '@/types';

describe('averageRating', () => {
  it('is the rating average without cancel penalties', () => {
    expect(averageRating({ ratingAverage: 5, ratingScore: 3 })).toBe(5);
  });
  it('falls back to the score on profiles without an average', () => {
    expect(averageRating({ ratingScore: 4.2 })).toBe(4.2);
    expect(averageRating({} as never)).toBe(0);
  });
});

describe('profileEdit', () => {
  const user = { faculty: 'CSE', department: '', bio: '', skills: ['React'], phone: '0901', studentId: '22' } as unknown as User;
  it('sends phone and student id only when the user changed them', () => {
    const form = { ...profileForm(user), bio: 'hi', skills: ' React, , Figma ' };
    expect(profileEdit(form, user)).toEqual({ data: { faculty: 'CSE', department: '', bio: 'hi', skills: ['React', 'Figma'] } });
    expect(profileEdit({ ...form, phone: '' }, user)).toMatchObject({ data: { phone: '' } });
    expect(profileEdit({ ...form, studentId: '23' }, user)).toMatchObject({ data: { studentId: '23' } });
  });
  it.each([['phone', '0'.repeat(31)], ['phone', 901234567], ['studentId', '2'.repeat(31)], ['studentId', 2212345]])(
    'an unusable legacy %s does not block saving the bio', (field, value) => {
      const legacy = { ...user, [field]: value } as unknown as User;
      const edit = profileEdit({ ...profileForm(legacy), bio: 'hi' }, legacy);
      expect(edit).toMatchObject({ data: { bio: 'hi' } });
      expect(edit).not.toHaveProperty(['data', field]);
    });
  it('names the field that is too long', () => {
    expect(profileEdit({ ...profileForm(user), phone: '0'.repeat(31) }, user)).toEqual({ error: 'Số điện thoại tối đa 30 ký tự' });
    expect(profileEdit({ ...profileForm(user), studentId: '2'.repeat(31) }, user)).toEqual({ error: 'MSSV tối đa 30 ký tự' });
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

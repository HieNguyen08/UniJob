import { describe, expect, it } from 'vitest';
import { acceptanceState, postedSubtitle, workStatus } from '@/lib/workStatus';

const reported = { workerConfirmed: true, posterConfirmed: false };

describe('workStatus', () => {
  it('is pending once the worker has reported and the poster has not confirmed', () => {
    expect(workStatus('in-progress', reported)).toBe('pending');
  });
  it('is in-progress while the worker has not reported', () => {
    expect(workStatus('in-progress', null)).toBe('in-progress');
    expect(workStatus('in-progress', { workerConfirmed: false, posterConfirmed: false })).toBe('in-progress');
  });
  it('follows the job status otherwise, whatever the completion says', () => {
    expect(workStatus('open', null)).toBe('finding');
    expect(workStatus('completed', reported)).toBe('completed');
    expect(workStatus('cancelled', reported)).toBe('cancelled');
  });
});

describe('postedSubtitle', () => {
  const createdAt = { toDate: () => new Date(2026, 8, 5, 10) };
  it('names the worker, else gives the real posting date', () => {
    expect(postedSubtitle('An', createdAt)).toBe('Người làm: An');
    expect(postedSubtitle(null, createdAt)).toBe('Đăng ngày 05/09/2026');
  });
  it('claims no date when there is none', () => {
    expect(postedSubtitle(null, null)).toBe('Chưa có người làm');
  });
});

describe('acceptanceState', () => {
  it('can only be confirmed while in progress with the worker report in', () => {
    expect(acceptanceState('in-progress', reported)).toMatchObject({ canConfirm: true, showConfirm: true, label: 'Chờ bạn xác nhận' });
    expect(acceptanceState('in-progress', null)).toMatchObject({ canConfirm: false, showConfirm: true, label: 'Chờ người làm báo hoàn thành' });
  });
  it.each([
    ['cancelled', 'Đã hủy'],
    ['completed', 'Đã hoàn thành'],
    ['open', 'Chưa có người làm'],
  ] as const)('a %s job asks for no confirmation', (status, label) => {
    expect(acceptanceState(status, null)).toMatchObject({ canConfirm: false, showConfirm: false, label });
  });
});

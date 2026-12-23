import { describe, expect, it } from 'vitest';
import { categoryLabel, durationHours, ratingsFromHirers, totalHoursLabel } from '@/lib/cv';

describe('durationHours', () => {
  it.each([
    ['2 giờ', 2], ['1,5 giờ', 1.5], ['3h', 3], ['1h30', 1.5], ['1 giờ 30 phút', 1.5], ['30 phút', 0.5], ['2-3 giờ', 2], ['4 tiếng', 4],
  ])('%s', (text, hours) => {
    expect(durationHours(text)).toBeCloseTo(hours);
  });
  it.each(['', '1 tuần', '3 ngày', '2 giờ/ngày', '10 giờ mỗi tuần', 'linh hoạt', '5', '2 học kỳ'])('%j has no known total', (text) => {
    expect(durationHours(text)).toBeNull();
  });
  it('tolerates a missing value on old jobs', () => {
    expect(durationHours(undefined)).toBeNull();
  });
});

describe('totalHoursLabel', () => {
  it('adds the stated hours', () => {
    expect(totalHoursLabel([{ duration: '2 giờ' }, { duration: '30 phút' }])).toBe('2.5');
  });
  it('marks a partial total and never invents hours', () => {
    expect(totalHoursLabel([{ duration: '2 giờ' }, { duration: '1 tuần' }])).toBe('2+');
    expect(totalHoursLabel([{ duration: '' }])).toBe('N/A');
    expect(totalHoursLabel([])).toBe('0');
  });
});

it('categoryLabel shows the Vietnamese name, not the stored key', () => {
  expect(categoryLabel('data-entry')).toBe('Nhập liệu');
  expect(categoryLabel('unknown')).toBe('Khác');
});

it('ratingsFromHirers drops ratings the user got as a poster', () => {
  const hirer = { type: 'poster-to-worker' as const };
  expect(ratingsFromHirers([hirer, { type: 'worker-to-poster' as const }])).toEqual([hirer]);
});

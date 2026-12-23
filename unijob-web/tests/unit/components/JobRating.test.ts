import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase', () => ({ db: {} }));
vi.mock('@/services/rating.service', () => ({ getRatingState: vi.fn(), rateJob: vi.fn() }));

import { RatingForm, SubmittedRating } from '@/components/job/JobRating';

const form = (over: Record<string, unknown> = {}) =>
  renderToStaticMarkup(
    createElement(RatingForm, { submitting: false, error: null, onSubmit: () => {}, ...over }),
  );

describe('RatingForm', () => {
  it('offers five named radio buttons in one group (native keyboard support)', () => {
    const html = form();
    const radios = html.match(/<input[^>]*type="radio"[^>]*>/g) ?? [];
    expect(radios).toHaveLength(5);
    expect(new Set(radios.map((r) => /name="([^"]+)"/.exec(r)?.[1])).size).toBe(1);
    expect(radios.map((r) => /aria-label="([^"]+)"/.exec(r)?.[1])).toEqual([
      '1 sao, Rất tệ', '2 sao, Chưa tốt', '3 sao, Bình thường', '4 sao, Tốt', '5 sao, Tuyệt vời',
    ]);
    expect(html).toContain('<legend');
  });
  it('limits the comment to the 1000 characters the rules accept', () => {
    expect(form()).toMatch(/<textarea[^>]*maxLength="1000"/i);
  });
  it('disables every control while submitting', () => {
    expect(form()).not.toMatch(/<fieldset[^>]*disabled/);
    const html = form({ submitting: true });
    expect(html).toMatch(/<fieldset[^>]*disabled=""/);
    expect(html).toMatch(/<textarea[^>]*disabled=""/);
    expect(html).toMatch(/<button[^>]*disabled=""/);
    expect(html).toContain('Đang gửi...');
  });
  it('announces an error', () => {
    expect(form({ error: 'Mất mạng' })).toMatch(/role="alert"[^>]*>Mất mạng/);
  });
});

describe('SubmittedRating', () => {
  const show = (comment: string) =>
    renderToStaticMarkup(createElement(SubmittedRating, { rating: { score: 4, comment } }));
  it('shows the stars and comment read-only', () => {
    const html = show('Làm tốt');
    expect(html).toContain('aria-label="4 sao, Tốt"');
    expect(html).toContain('Làm tốt');
    expect(html).not.toMatch(/<(input|textarea|button)/);
  });
  it('says when there is no comment', () => {
    expect(show('')).toContain('Không có nhận xét');
  });
});

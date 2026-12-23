import { describe, expect, it } from 'vitest';
import { matchesMode, ratingLabel } from '@/lib/jobFilter';

describe('matchesMode', () => {
  it('reads location, and counts onsite as offline', () => {
    expect(matchesMode({ location: 'online' }, 'online')).toBe(true);
    expect(matchesMode({ location: 'online' }, 'offline')).toBe(false);
    expect(matchesMode({ location: 'offline' }, 'offline')).toBe(true);
    expect(matchesMode({ location: 'onsite' }, 'offline')).toBe(true);
    expect(matchesMode({ location: 'onsite' }, 'online')).toBe(false);
  });
  it('an unset filter keeps every job; a set one drops jobs without a location', () => {
    expect(matchesMode({}, '')).toBe(true);
    expect(matchesMode({}, 'online')).toBe(false);
    expect(matchesMode({}, 'offline')).toBe(false);
  });
});

describe('ratingLabel', () => {
  it('never invents a score for an unrated poster', () => {
    expect(ratingLabel(undefined)).toBe('Mới');
    expect(ratingLabel(0)).toBe('Mới');
    expect(ratingLabel(4.26)).toBe('4.3');
  });
});

import { describe, expect, it } from 'vitest';
import { computeGamification } from '@/services/gamification.service';
import type { Job } from '@/types';
import type { User } from '@/types/user';

const user = { uid: 'u', skills: [], ratingScore: 0 } as unknown as User;
const job = (postedBy: string, assignedTo: string[]) => ({ status: 'completed', postedBy, assignedTo, isUrgent: false }) as unknown as Job;

describe('computeGamification', () => {
  it('counts a completed job for the worker', () => {
    const g = computeGamification(user, [job('p', ['u'])], []);
    expect(g.xp).toBe(100);
    expect(g.badges.map((b) => b.id)).toEqual(['first_job']);
  });
  it('gives the poster only the posting reward for a job someone else completed', () => {
    const g = computeGamification(user, [job('u', ['w'])], []);
    expect(g.xp).toBe(30);
    expect(g.badges.map((b) => b.id)).toEqual(['first_post']);
  });
});

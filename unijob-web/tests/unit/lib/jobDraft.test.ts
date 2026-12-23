import { beforeEach, describe, expect, it } from 'vitest';
import { clearJobDraft, loadJobDraft, saveJobDraft } from '@/lib/jobDraft';

const DEFAULTS = { title: '', payment: 0, isUrgent: false };
let data: Map<string, string>;
const storage = {
  getItem: (k: string) => data.get(k) ?? null,
  setItem: (k: string, v: string) => void data.set(k, v),
  removeItem: (k: string) => void data.delete(k),
};

beforeEach(() => {
  data = new Map();
});

describe('job draft', () => {
  it('round-trips per user and can be cleared', () => {
    saveJobDraft('u1', { title: 'Gia sư', payment: 5, isUrgent: true }, storage);
    expect(loadJobDraft('u1', DEFAULTS, storage)).toEqual({ title: 'Gia sư', payment: 5, isUrgent: true });
    expect(loadJobDraft('u2', DEFAULTS, storage)).toBeNull();
    clearJobDraft('u1', storage);
    expect(loadJobDraft('u1', DEFAULTS, storage)).toBeNull();
  });
  it('ignores unknown keys and values of the wrong type', () => {
    saveJobDraft('u1', { title: 'A', payment: '5', extra: 1 }, storage);
    expect(loadJobDraft('u1', DEFAULTS, storage)).toEqual({ title: 'A', payment: 0, isUrgent: false });
  });
  it('treats corrupt data as no draft', () => {
    for (const raw of ['{oops', '[]', '"x"']) {
      data.set('unijob:job-draft:u1', raw);
      expect(loadJobDraft('u1', DEFAULTS, storage)).toBeNull();
    }
  });
});

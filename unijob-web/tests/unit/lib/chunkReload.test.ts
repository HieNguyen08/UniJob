import { describe, expect, it } from 'vitest';
import { shouldReloadForChunk } from '@/lib/chunkReload';

describe('shouldReloadForChunk', () => {
  it('reloads once, then only after the cooldown', () => {
    const data = new Map<string, string>();
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
    const t = 1_800_000_000_000;
    expect(shouldReloadForChunk(storage, t)).toBe(true);
    expect(shouldReloadForChunk(storage, t + 59_999)).toBe(false);
    expect(shouldReloadForChunk(storage, t + 60_000)).toBe(true);
  });
  it('never reloads when storage is unavailable', () => {
    const blocked = () => { throw new Error('denied'); };
    expect(shouldReloadForChunk({ getItem: blocked, setItem: blocked })).toBe(false);
  });
});

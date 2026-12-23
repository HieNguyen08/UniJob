import { describe, expect, it, vi } from 'vitest';
import { bookmarkSession } from '@/lib/bookmarkSession';

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}

describe('bookmarkSession', () => {
  it('shows the initial state', async () => {
    const show = vi.fn();
    await bookmarkSession(show).load(Promise.resolve(true));
    expect(show.mock.calls).toEqual([[true]]);
  });
  it.each([['during', true], ['after', false]])('ignores an initial read that ends %s a toggle', async (_label, during) => {
    const show = vi.fn();
    const s = bookmarkSession(show);
    const read = deferred<boolean>();
    const write = deferred<boolean>();
    const load = s.load(read.promise);
    const toggle = s.toggle(write.promise);
    if (during) { read.resolve(false); await load; write.resolve(true); await toggle; }
    else { write.resolve(true); await toggle; read.resolve(false); await load; }
    expect(show.mock.calls).toEqual([[true]]);
  });
  it('shows the initial state after all when the toggle failed', async () => {
    const show = vi.fn();
    const s = bookmarkSession(show);
    const write = deferred<boolean>();
    const toggle = s.toggle(write.promise);
    await s.load(Promise.resolve(true));
    write.reject(new Error('denied'));
    await expect(toggle).rejects.toThrow('denied');
    expect(show.mock.calls).toEqual([[true]]);
  });
  it('a failed toggle after a successful one keeps the newer state', async () => {
    const show = vi.fn();
    const s = bookmarkSession(show);
    await s.load(Promise.resolve(false));
    await s.toggle(Promise.resolve(true));
    await expect(s.toggle(Promise.reject(new Error('x')))).rejects.toThrow('x');
    expect(show.mock.lastCall).toEqual([true]);
  });
  it('closing (logout, other job) resets the state and drops late results', async () => {
    const show = vi.fn();
    const s = bookmarkSession(show);
    const read = deferred<boolean>();
    const load = s.load(read.promise);
    s.close();
    read.resolve(true);
    await load;
    await s.toggle(Promise.resolve(true));
    expect(show.mock.calls).toEqual([[false]]);
  });
});

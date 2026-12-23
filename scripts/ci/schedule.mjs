import { freemem } from 'node:os';

const GB = 1024 ** 3;

/**
 * How many gates may run at once. Each gate (tsc, vitest, vite build) peaks at roughly 1.5 GB, so the
 * limit follows free memory: a loaded laptop falls back to one gate at a time instead of swapping.
 * UJ_CI_JOBS overrides it.
 */
export function jobLimit({ free = freemem(), override = process.env.UJ_CI_JOBS } = {}) {
  const forced = Number.parseInt(override ?? '', 10);
  if (Number.isInteger(forced) && forced > 0) return Math.min(forced, 8);
  return Math.max(1, Math.min(4, Math.floor(free / (1.5 * GB))));
}

/**
 * Runs `tasks` ({ name, run, after?: string[], lock?: string }) with at most `limit` at once.
 * `after` waits for those tasks to finish (whatever their result); tasks sharing a `lock` never overlap
 * (the Firebase emulators use fixed ports). Results come back in declaration order.
 */
export async function runTasks(tasks, limit) {
  const names = new Set(tasks.map((t) => t.name));
  for (const t of tasks) {
    for (const dep of t.after ?? []) if (!names.has(dep)) throw new Error(`gate ${t.name} waits for unknown gate ${dep}`);
  }
  const results = new Map();
  const running = new Map();
  const locks = new Set();
  const waiting = [...tasks];
  while (waiting.length || running.size) {
    for (let i = 0; i < waiting.length && running.size < limit; ) {
      const t = waiting[i];
      const ready = (t.after ?? []).every((d) => results.has(d)) && !(t.lock && locks.has(t.lock));
      if (!ready) {
        i++;
        continue;
      }
      waiting.splice(i, 1);
      if (t.lock) locks.add(t.lock);
      running.set(t.name, Promise.resolve().then(t.run).then((r) => {
        results.set(t.name, r);
        running.delete(t.name);
        if (t.lock) locks.delete(t.lock);
      }));
    }
    if (!running.size) throw new Error(`gates wait for each other: ${waiting.map((t) => t.name).join(', ')}`);
    await Promise.race(running.values());
  }
  return tasks.map((t) => results.get(t.name));
}

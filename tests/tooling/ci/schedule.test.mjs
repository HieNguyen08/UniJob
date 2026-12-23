import assert from 'node:assert/strict';
import { test } from 'node:test';
import { jobLimit, runTasks } from '../../../scripts/ci/schedule.mjs';

const GB = 1024 ** 3;
const tick = () => new Promise((r) => setTimeout(r, 5));

function probe() {
  const state = { active: new Set(), max: 0, order: [], overlaps: [] };
  const task = (name, over = {}) => ({
    name,
    run: async () => {
      state.overlaps.push([name, ...state.active]);
      state.active.add(name);
      state.max = Math.max(state.max, state.active.size);
      await tick();
      state.active.delete(name);
      state.order.push(name);
      return name;
    },
    ...over,
  });
  return { state, task };
}

test('jobLimit follows free memory, never below 1 or above 4; UJ_CI_JOBS wins', () => {
  assert.equal(jobLimit({ free: 0.5 * GB, override: '' }), 1);
  assert.equal(jobLimit({ free: 3.1 * GB, override: '' }), 2);
  assert.equal(jobLimit({ free: 64 * GB, override: '' }), 4);
  assert.equal(jobLimit({ free: 0.5 * GB, override: '3' }), 3);
  assert.equal(jobLimit({ free: 0.5 * GB, override: 'abc' }), 1);
});

test('runs up to the limit at once and returns results in declaration order', async () => {
  const { state, task } = probe();
  const res = await runTasks([task('a'), task('b'), task('c')], 2);
  assert.deepEqual(res, ['a', 'b', 'c']);
  assert.equal(state.max, 2);
});

test('after: a gate waits for its dependencies', async () => {
  const { state, task } = probe();
  await runTasks([task('late', { after: ['early'] }), task('early')], 4);
  assert.deepEqual(state.order, ['early', 'late']);
});

test('lock: gates sharing a lock never overlap', async () => {
  const { state, task } = probe();
  await runTasks([task('x', { lock: 'emulator' }), task('y', { lock: 'emulator' }), task('z')], 4);
  assert.ok(state.overlaps.every((o) => !(o.includes('x') && o.includes('y'))));
  assert.equal(state.max, 2);
});

test('unknown dependencies and cycles are errors, not hangs', async () => {
  const { task } = probe();
  await assert.rejects(runTasks([task('a', { after: ['nope'] })], 2), /unknown gate/);
  await assert.rejects(runTasks([task('a', { after: ['b'] }), task('b', { after: ['a'] })], 2), /wait for each other/);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mount, move, published } from '../src/journal.mjs';
import { pack } from '../src/archive.mjs';
import { analyze, workOrderDocument, workOrderCsv, DEFAULT_ENVELOPE } from '../src/workorder.mjs';

const first = (layout = 'conflict') => move(mount(layout), 'test-A');
const low = () => move(move(move(first(), 'cached-A'), 'cached-B'), 'fence');
const findPlan = (analysis, path) =>
  analysis.plans.find(plan => plan.path.join('>') === path.join('>'));

test('workorder / default envelope lists the same twenty-one real sequences with replay steps', () => {
  const analysis = analyze(first(), DEFAULT_ENVELOPE);
  assert.equal(analysis.count, 21);
  assert.equal(analysis.anchor.canonicalConflictFirst, true);
  assert.ok(analysis.anchor.seal);
  for(const plan of analysis.plans){
    assert.equal(plan.steps.length, plan.path.length);
    assert.ok(plan.reachesPublished);
    assert.equal(plan.pathBytes, plan.steps.reduce((s, step) => s + step.trafficCells, 0));
  }
});

test('workorder / Pareto front groups the two cost points and their equivalent orderings', () => {
  const analysis = analyze(first());
  const frontCosts = analysis.front.map(point => [point.actions, point.bytes]).sort();
  assert.deepEqual(frontCosts, [[2, 8], [3, 2]]);
  const fast = analysis.front.find(p => p.actions === 2 && p.bytes === 8);
  assert.equal(fast.orderings.length, 2);
  assert.deepEqual(fast.orderings.map(o => o.path).sort(), [
    ['direct-A', 'direct-B'],
    ['direct-B', 'direct-A'],
  ]);
  const lowPoint = analysis.front.find(p => p.actions === 3 && p.bytes === 2);
  assert.deepEqual(lowPoint.orderings.map(o => o.path), [['cached-A', 'cached-B', 'fence']]);
});

test('workorder / tight two-action three-cell envelope has no solution at the real first anchor', () => {
  const analysis = analyze(first(), { maxActions: 2, maxBytes: 3 });
  assert.equal(analysis.tight.feasible, false);
  assert.equal(analysis.tight.count, 0);
  assert.equal(analysis.count, 0);
});

test('workorder / minimum-traffic route sends A new 5 on eviction and only B 7 at fence', () => {
  const analysis = analyze(first());
  const plan = findPlan(analysis, ['cached-A', 'cached-B', 'fence']);
  assert.ok(plan);
  assert.deepEqual(plan.steps.map(s => s.trafficCells), [0, 1, 1]);
  const eviction = plan.steps[1].traffic[0];
  assert.deepEqual([eviction.tile, eviction.address, eviction.offset, eviction.value, eviction.reason],
    ['A', 0, 0, 5, 'eviction']);
  const fence = plan.steps[2].traffic[0];
  assert.deepEqual([fence.tile, fence.address, fence.offset, fence.value, fence.reason],
    ['B', 2, 2, 7, 'fence']);
  assert.equal(published(low()), true);
  assert.deepEqual(low().memory.ram.A, [5, 0, 0, 0]);
  assert.deepEqual(low().memory.ram.B, [0, 0, 7, 0]);
});

test('workorder / both direct orderings really send four cells per commit and total eight', () => {
  const analysis = analyze(first());
  for(const path of [['direct-A', 'direct-B'], ['direct-B', 'direct-A']]){
    const plan = findPlan(analysis, path);
    assert.ok(plan, path.join('>'));
    assert.deepEqual(plan.steps.map(s => s.trafficCells), [4, 4]);
    assert.equal(plan.totalBytes, 8);
  }
  const fast = move(move(first(), 'direct-A'), 'direct-B');
  assert.equal(published(fast), true);
  assert.deepEqual(fast.memory.ram, low().memory.ram);
});

test('workorder / envelope recomputes from current pending bits and consumed cells mid-route', () => {
  const half = move(first(), 'cached-A'); // same-tag merge: A now holds 5 dirty, zero bus sent
  const analysis = analyze(half, { maxActions: 3, maxBytes: 2 });
  assert.equal(analysis.consumed.actions, 1);
  assert.equal(analysis.consumed.bytes, 0);
  assert.equal(analysis.count, 1);
  assert.deepEqual(analysis.plans[0].path, ['cached-B', 'fence']);
  assert.equal(analysis.plans[0].remainingActions, 2);
  assert.equal(analysis.plans[0].totalBytes, 2);
  // The tighter continuation budget that ignores the remaining fence is empty.
  assert.equal(analyze(half, { maxActions: 2, maxBytes: 2 }).count, 0);
});

test('workorder / exported document and CSV are sealed, inspectable and deterministic', () => {
  const state = first();
  const doc = workOrderDocument(state);
  const json = JSON.stringify(doc);
  assert.ok(json.length > 1000);
  assert.equal(doc.kind, 'tile-relay/work-order/1');
  assert.equal(doc.generatedFrom.checksum, pack(state).checksum);
  assert.equal(doc.sequences.length, 21);
  assert.ok(doc.front.length >= 2);
  const csv = workOrderCsv(analyze(state));
  const lines = csv.trim().split('\n');
  assert.equal(lines[0], 'seq,actions,write_cells,step,action,label,traffic_cells,bus_data,cpu_A,cpu_B,ram_A,ram_B');
  assert.ok(lines.some(line => line.includes('fence') && line.includes('B:2:2:7:fence')));
});

// Frame-output work-order analysis.
//
// The enumeration itself is the tested physical planner in ./orders.mjs; this
// module only replays every returned path to attach the REAL per-step bus
// rows (traffic cells, CPU/RAM snapshots, slot snapshots) and groups the
// Pareto-non-dominated cost points with their equivalent orderings.
import { plans } from './orders.mjs';
import { move, published } from './journal.mjs';
import { pack } from './archive.mjs';
import { ACTION_LABELS } from './labels.mjs';

export const DEFAULT_ENVELOPE = Object.freeze({ maxActions: 4, maxBytes: 8 });
export const TIGHT_ENVELOPE = Object.freeze({ maxActions: 2, maxBytes: 3 });

export function actionLabel(action){ return ACTION_LABELS[action] ?? action; }

// Replay one planned path from the current real state and collect the actual
// ledger row each button press would produce.
function replayPath(state, path){
  let current = state;
  const steps = [];
  for(const action of path){
    current = move(current, action);
    const row = current.log.at(-1);
    steps.push({
      action,
      label: actionLabel(action),
      traffic: structuredClone(row.traffic),
      trafficCells: row.traffic.length,
      cpu: [...row.cpu],
      ram: [...row.ram],
      slots: structuredClone(row.slots),
    });
  }
  return { steps, final: current, finalPack: pack(current) };
}

function paretoPoints(points){
  // A cost point (actions, bytes) is dominated when another point uses no
  // more of either cost and strictly less of at least one.
  return points.filter(point => !points.some(other =>
    other.actions <= point.actions &&
    other.bytes <= point.bytes &&
    (other.actions < point.actions || other.bytes < point.bytes)));
}

export function analyze(state, envelope = DEFAULT_ENVELOPE){
  const maxActions = Number.isInteger(envelope?.maxActions) ? envelope.maxActions : DEFAULT_ENVELOPE.maxActions;
  const maxBytes = Number.isInteger(envelope?.maxBytes) ? envelope.maxBytes : DEFAULT_ENVELOPE.maxBytes;
  if(maxActions < 1 || maxBytes < 0) throw new RangeError('Envelope must allow at least one action.');

  const raw = plans(state, maxActions, maxBytes);
  const usedRows = state.log.slice(1);
  const consumed = {
    // log[0] is the fixed real first paint (test-A on the canonical anchor);
    // every later row is append work already really performed.
    actions: usedRows.length,
    bytes: usedRows.reduce((sum,row) => sum + row.traffic.length, 0),
  };

  const list = raw.map((found,index) => {
    const replay = replayPath(state, found.path);
    return {
      id: index,
      path: [...found.path],
      labels: found.path.map(actionLabel),
      remainingActions: found.actions,
      totalBytes: found.bytes, // consumed append cells + cells of this path
      pathBytes: replay.steps.reduce((sum,step) => sum + step.trafficCells, 0),
      steps: replay.steps,
      reachesPublished: published(replay.final),
    };
  });

  const costMap = new Map();
  for(const plan of list){
    const key = `${plan.remainingActions}x${plan.totalBytes}`;
    if(!costMap.has(key)) costMap.set(key, { actions: plan.remainingActions, bytes: plan.totalBytes, paths: [] });
    costMap.get(key).paths.push(plan.path);
  }
  const costPoints = [...costMap.values()].map(point => ({
    ...point,
    orderings: point.paths.map(path => ({ path, labels: path.map(actionLabel) })),
  }));
  const front = paretoPoints(costPoints.map(({actions,bytes,paths}) => ({actions,bytes,paths})))
    .map(point => costPoints.find(c => c.actions === point.actions && c.bytes === point.bytes));

  const tightCount = plans(state, TIGHT_ENVELOPE.maxActions, TIGHT_ENVELOPE.maxBytes).length;

  return {
    envelope: { maxActions, maxBytes },
    anchor: {
      layout: state.memory.layout,
      logRows: state.log.length,
      firstAction: state.log[0]?.action ?? null,
      seal: state.log.length ? pack(state).checksum : null,
      canonicalConflictFirst: state.memory.layout === 'conflict' && state.log.length === 1 && state.log[0].action === 'test-A',
    },
    consumed,
    count: list.length,
    plans: list,
    costPoints,
    front,
    tight: { ...TIGHT_ENVELOPE, count: tightCount, feasible: tightCount > 0 },
  };
}

// Serializable work-order document for the archived inspection trail.
export function workOrderDocument(state, envelope = DEFAULT_ENVELOPE){
  const analysis = analyze(state, envelope);
  return {
    kind: 'tile-relay/work-order/1',
    version: 'Tile Relay/1',
    generatedFrom: pack(state),
    envelope: analysis.envelope,
    consumed: analysis.consumed,
    count: analysis.count,
    front: analysis.front.map(point => ({ actions: point.actions, bytes: point.bytes, orderings: point.orderings })),
    tight: analysis.tight,
    sequences: analysis.plans.map(plan => ({
      path: plan.path,
      labels: plan.labels,
      remainingActions: plan.remainingActions,
      totalBytes: plan.totalBytes,
      pathBytes: plan.pathBytes,
      steps: plan.steps,
    })),
  };
}

export function workOrderCsv(analysis){
  const header = ['seq','actions','write_cells','step','action','label','traffic_cells','bus_data','cpu_A','cpu_B','ram_A','ram_B'];
  const rows = [header];
  for(const plan of analysis.plans){
    plan.steps.forEach((step,i) => {
      rows.push([
        plan.id,
        plan.remainingActions,
        plan.totalBytes,
        i + 1,
        step.action,
        step.label,
        step.trafficCells,
        step.traffic.map(e => `${e.tile}:${e.address}:${e.offset}:${e.value}:${e.reason}`).join('|'),
        ...step.cpu,
        ...step.ram,
      ]);
    });
  }
  return rows.map(row => row.map(value => {
    const text = String(value ?? '');
    return /[",\n]/.test(text) ? `"${text.replaceAll('"','""')}"` : text;
  }).join(',')).join('\n') + '\n';
}

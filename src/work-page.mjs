// 390px work-order continuation page.  It opens a NORMAL Tile Relay archive
// (the real save produced after the main page's first append action) and
// completes the remaining physical actions through real buttons only.
import { csv, pack, reopen } from './archive.mjs';
import { actions, mount, move, published } from './journal.mjs';
import { address } from './stock.mjs';
import { draw } from './view.mjs';
import { analyze } from './workorder.mjs';
import { ACTION_LABELS, PAINT_LABELS } from './labels.mjs';

const at = id => document.getElementById(id);
const labels = ACTION_LABELS;
const paintLabels = PAINT_LABELS;
let state = null;

function download(name, data, type){
  const link = document.createElement('a');
  link.download = name;
  link.href = type ? URL.createObjectURL(new Blob([data], { type })) : data;
  link.click();
  if(type) setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
function busText(row){
  return row.traffic.map(e => `${e.reason} ${e.tile}[${e.offset}]=${e.value}`).join(' · ') || '—';
}
function setStatus(message, isError = false){
  const node = at('status');
  node.textContent = message;
  node.style.color = isError ? '#8c2f18' : '#245c34';
}
function renderPlanLive(){
  const host = at('wo-live');
  host.replaceChildren();
  if(!state) return;
  const analysis = analyze(state, { maxActions: 4, maxBytes: 8 });
  const box = document.createElement('div');
  box.className = 'wo-front';
  box.style.gridTemplateColumns = '1fr';
  const summary = document.createElement('p');
  summary.className = 'hint';
  summary.textContent = `从现时真态重算：已耗追加 ${analysis.consumed.actions} 笔 / ${analysis.consumed.bytes} 格；4 笔 / 8 格上限内尚有 ${analysis.count} 条完成序列；紧单 2/3 ${analysis.tight.feasible ? '有解' : '无解'}。`;
  box.append(summary);
  for(const point of analysis.front){
    const card = document.createElement('div');
    card.className = 'wo-front-card';
    const h = document.createElement('h4');
    h.textContent = `非压过成本点 ${point.actions} 笔 / ${point.bytes} 格（${point.orderings.length} 种等价先后）`;
    card.append(h);
    for(const ordering of point.orderings){
      const line = document.createElement('div');
      line.className = 'wo-ordering';
      const seq = document.createElement('span');
      seq.className = 'wo-seq-text';
      seq.textContent = ordering.labels.join(' → ');
      line.append(seq);
      card.append(line);
    }
    box.append(card);
  }
  host.append(box);
}
function render(){
  const open = Boolean(state);
  at('action').disabled = !open || actions(state).length === 0;
  at('run').disabled = !open || actions(state).length === 0;
  at('save').disabled = !open;
  at('csv').disabled = !open;
  at('quick-actions').replaceChildren();
  at('log').replaceChildren();
  if(!state){
    at('seal-info').textContent = '尚未开档：请选择普通 Save bench 导出的 tile-bench.json，或点上方按钮在本页置真首档。';
    at('ready').textContent = '';
    draw(at('cpu-view'), { memory: mount('conflict').memory }, 'cpu');
    draw(at('ram-view'), { memory: mount('conflict').memory }, 'ram');
    at('cache').textContent = '';
    at('state').textContent = 'No archive loaded.';
    return;
  }
  const seal = pack(state).checksum;
  at('seal-info').textContent = `封记 ${seal} · 布局 ${state.memory.layout} · 真账 ${state.log.length} 行（含真首刷）`;
  const ready = published(state);
  at('ready').innerHTML = ready
    ? '<span class="ready-badge">RAM 已真达 A=5 / B=7 · 可以交屏</span>'
    : '<span class="not-ready-badge">RAM 尚未达标 · 不得交屏</span>';
  const available = actions(state);
  const prior = at('action').value;
  at('action').replaceChildren(...available.map(action => new Option(paintLabels[action] ?? action, action)));
  if(available.includes(prior)) at('action').value = prior;
  // Every currently legal physical action also gets its own real button.
  for(const action of available){
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'wo-first-btn';
    button.textContent = labels[action] ?? action;
    button.addEventListener('click', () => execute(action));
    at('quick-actions').append(button);
  }
  const tally = state.log.reduce((sum,row) => sum + row.traffic.length, 0);
  at('state').textContent = `${state.log.length} operations · ${tally} write data units${ready ? ' · Public frame ready' : ''}`;
  at('cache').textContent = `A address ${address(state.memory.layout,'A')} · B address ${address(state.memory.layout,'B')} · ` +
    state.memory.slots.map((line,i) => `slot ${i} ${line ? `${line.tag} (${line.dirty.length ? `dirty ${line.dirty.join(', ')}` : 'clean'})` : 'empty'}`).join(' · ');
  for(const row of state.log){
    const tr = document.createElement('tr');
    for(const text of [paintLabels[row.action] ?? row.action, row.cpu.join(' / '), row.ram.join(' / '), String(row.traffic.length), busText(row)]){
      tr.append(Object.assign(document.createElement('td'), { textContent: text }));
    }
    at('log').append(tr);
  }
  draw(at('cpu-view'), state, 'cpu');
  draw(at('ram-view'), state, 'ram');
  renderPlanLive();
}
function execute(action){
  try{
    state = move(state, action);
    render();
    const row = state.log.at(-1);
    setStatus(`已真实执行「${labels[action] ?? action}」：本笔送出 ${row.traffic.length} 个数据格。${published(state) ? ' RAM 已达标，可 Save 完成档并送屏。' : ' 继续按工单追加。'}`);
  }catch(error){ setStatus(error.message, true); }
}
at('run').addEventListener('click', () => execute(at('action').value));
at('anchor').addEventListener('click', () => {
  try{
    state = move(mount('conflict'), 'test-A');
    render();
    setStatus('本页真做 Conflict 真首档：A 缓存刷格0=2（槽0 脏位 [0]），B 未刷。');
  }catch(error){ setStatus(error.message, true); }
});
at('open').addEventListener('change', async event => {
  try{
    const file = event.target.files[0];
    if(!file) return;
    const loaded = reopen(JSON.parse(await file.text()));
    state = loaded;
    render();
    setStatus(`已开普通存档：${state.log.length} 行真账，封记 ${pack(state).checksum.slice(0,8)}…，物理回放一致。`);
  }catch(error){ setStatus(error.message, true); }
  event.target.value = '';
});
at('save').addEventListener('click', () => {
  if(!state) return;
  download('tile-bench.json', JSON.stringify(pack(state), null, 2), 'application/json');
  setStatus('完成档已下载（含封记、每槽快照、每写流与物理布局）；请用它到三屏 390 页开档复验。');
});
at('csv').addEventListener('click', () => {
  if(!state) return;
  download('bus-trace.csv', csv(state), 'text/csv');
});
render();

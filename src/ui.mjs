import { csv,pack,reopen } from './archive.mjs';
import { actions,mount,move,published } from './journal.mjs';
import { displayRead } from './receiver.mjs';
import { address } from './stock.mjs';
import { draw } from './view.mjs';
import { analyze,workOrderDocument,workOrderCsv,DEFAULT_ENVELOPE } from './workorder.mjs';
import { SCREENS,createSession,probeTile,makeSlip,screenCsv } from './screen.mjs';
import { ACTION_LABELS,SCREEN_LABELS,PAINT_LABELS } from './labels.mjs';
const at=id=>document.getElementById(id);
const cell=text=>Object.assign(document.createElement('td'),{textContent:String(text)});
const labels=ACTION_LABELS;      // Chinese wording for the new work-order surfaces
const paintLabels=PAINT_LABELS;  // Original English wording of the preserved paint bench
let state=mount('conflict');
// Separate A-probe stores per display screen, produced on this normal page.
const aStore=Object.create(null);

function envelopeFromInputs(){
  const maxActions=Number.parseInt(at('wo-max-actions')?.value,10);
  const maxBytes=Number.parseInt(at('wo-max-bytes')?.value,10);
  return {
    maxActions:Number.isInteger(maxActions)&&maxActions>0?maxActions:DEFAULT_ENVELOPE.maxActions,
    maxBytes:Number.isInteger(maxBytes)&&maxBytes>=0?maxBytes:DEFAULT_ENVELOPE.maxBytes,
  };
}
function busText(step){
  return step.traffic.map(e=>`${e.reason} ${e.tile}[${e.offset}]=${e.value}`).join(' · ');
}
function renderWorkOrder(){
  const analysis=analyze(state,envelopeFromInputs());
  at('wo-count').textContent=String(analysis.count);
  at('wo-summary').textContent=
    `锚点：${analysis.anchor.layout} · 真首行 ${analysis.anchor.firstAction ?? '—'} · `+
    `已耗追加 ${analysis.consumed.actions} 动作 / ${analysis.consumed.bytes} 实送格（按现时真态重算）· `+
    `本上限 ${analysis.envelope.maxActions} 动作 / ${analysis.envelope.maxBytes} 格内枚举 ${analysis.count} 条 · `+
    `紧单 2 动作 / 3 格：${analysis.tight.feasible?`${analysis.tight.count} 条可行`:'无解'}`;
  const front=at('wo-front');
  front.replaceChildren();
  for(const point of analysis.front){
    const card=document.createElement('div');card.className='wo-front-card';
    const title=point.actions===2&&point.bytes===8?'最少操作办法（两笔直接，共实送 8 格）'
      :point.actions===3&&point.bytes===2?'最少流量办法（3 笔仅 2 个实送格）'
      :`非压过办法（${point.actions} 笔 / ${point.bytes} 格）`;
    const h=document.createElement('h4');h.textContent=title;card.append(h);
    for(const ordering of point.orderings){
      const line=document.createElement('div');line.className='wo-ordering';
      const seq=document.createElement('span');seq.className='wo-seq-text';seq.textContent=ordering.labels.join(' → ');
      const first=ordering.path[0];
      const btn=document.createElement('button');btn.type='button';btn.className='wo-first-btn';
      btn.dataset.woFirst=first;btn.textContent=`本页真做首笔：${labels[first]??first}`;
      line.append(seq,btn);card.append(line);
    }
    front.append(card);
  }
  const list=at('wo-plans');
  list.replaceChildren();
  for(const plan of analysis.plans){
    const row=document.createElement('div');row.className='wo-seq';
    const id=document.createElement('span');id.className='wo-seq-id';id.textContent=`#${plan.id}`;
    const path=document.createElement('span');path.className='wo-seq-path';
    path.textContent=plan.labels.join(' → ');
    const cost=document.createElement('span');cost.className='wo-seq-cost';
    cost.textContent=`${plan.remainingActions} 笔 · ${plan.totalBytes} 格`;
    const bus=document.createElement('span');bus.className='wo-seq-bus';
    bus.textContent=plan.steps.map(step=>`${step.action}: ${busText(step)||'无总线送出'}`).join('；');
    const btn=document.createElement('button');btn.type='button';btn.className='wo-first-btn small';
    btn.dataset.woFirst=plan.path[0];btn.textContent='真做首笔';
    row.append(id,path,cost,bus,btn);list.append(row);
  }
}
function renderScreenARows(){
  const host=at('screen-a-rows');host.replaceChildren();
  const seal=pack(state).checksum;
  for(const spec of SCREENS){
    const row=document.createElement('div');row.className='screen-a-row';row.dataset.screen=spec.id;
    const name=document.createElement('div');name.className='screen-a-name';
    const strong=document.createElement('strong');strong.textContent=SCREEN_LABELS[spec.id];
    const expect=document.createElement('span');expect.className='hint';
    expect.textContent=spec.id==='clear'?'A 应 5（RAM）· B 应 7（RAM）'
      :spec.id==='retained'?'A 应 5（冷读 RAM，不换槽）· B 本地旧驻真地址老格 3'
      :'A 应 5（真读）· B 遮住有待补';
    name.append(strong,document.createElement('br'),expect);
    const read=document.createElement('div');read.className='screen-a-read';
    const stored=aStore[spec.id];
    if(stored&&stored.seal===seal){
      read.textContent=`已实读 A：${stored.record.source} · 地址 ${stored.record.address} · 槽 ${stored.record.slot} · 格${stored.record.offset}=${stored.record.value}（封记 ${stored.seal.slice(0,8)}）`;
      read.classList.add('ok');
    }else if(stored){
      read.textContent='原 A 探票属于另一份存档，请对当前真档重新实读。';read.classList.add('stale');
    }else{
      read.textContent='尚未在本屏实读 A。';
    }
    const controls=document.createElement('div');controls.className='controls';
    const probe=document.createElement('button');probe.type='button';probe.dataset.aProbe=spec.id;probe.textContent='实读 A';
    const save=document.createElement('button');save.type='button';save.dataset.aSlip=spec.id;save.textContent='存 A 分开票';
    save.disabled=!(stored&&stored.seal===seal);
    controls.append(probe,save);
    row.append(name,read,controls);host.append(row);
  }
}
function render(){
  const available=actions(state),prior=at('action').value;
  at('action').replaceChildren(...available.map(action=>new Option(paintLabels[action]??action,action)));
  if(available.includes(prior))at('action').value=prior;
  at('run').disabled=available.length===0;
  at('read').disabled=!published(state);
  at('local').value='';
  const tally=state.log.reduce((sum,row)=>sum+row.traffic.length,0);
  at('state').textContent=`${state.log.length} operation${state.log.length===1?'':'s'} · ${tally} write data unit${tally===1?'':'s'}${published(state)?' · Public frame ready':''}`;
  at('cache').textContent=`A address ${address(state.memory.layout,'A')} · B address ${address(state.memory.layout,'B')} · `+
    state.memory.slots.map((line,i)=>`slot ${i} ${line?`${line.tag} (${line.dirty.length?`dirty ${line.dirty.join(', ')}`:'clean'})`:'empty'}`).join(' · ');
  const rows=state.log.map(row=>{
    const tr=document.createElement('tr');tr.append(...[paintLabels[row.action]??row.action,row.cpu.join(' / '),row.ram.join(' / '),row.traffic.length,row.traffic.map(e=>`${e.reason} ${e.tile}[${e.offset}]=${e.value}`).join(' · ')||'—'].map(cell));return tr;
  });
  at('log').replaceChildren(...rows);
  draw(at('cpu-view'),state,'cpu');draw(at('ram-view'),state,'ram');
  renderWorkOrder();renderScreenARows();
}
function apply(update,message){
  try{state=update();render();at('status').value=message;}
  catch(error){at('status').value=error.message;}
}
function download(name,data,type){
  const link=document.createElement('a');link.download=name;link.href=type?URL.createObjectURL(new Blob([data],{type})):data;
  link.click();if(type)setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
function executeWorkFirst(action){
  apply(()=>move(state,action),
    `已用真实按钮做完工单首笔「${labels[action]}」并记入总线账。请点 “Save bench” 存普通存档，再打开 390 工单续做页开档做完其余动作；RAM 达 A5/B7 前不得交屏。`);
}
at('mount').onclick=()=>{aStoreClear();apply(()=>mount(at('layout').value),'Memory layout mounted.');};
at('run').onclick=()=>apply(()=>move(state,at('action').value),'Physical operation recorded.');
at('read').onclick=()=>{
  try{const reading=displayRead(state,at('display').value,at('probe').value);at('local').value=reading.value===null?'Tile B covered · pending':`${reading.tile} address ${reading.tag} · ${reading.source} · pixel ${reading.value}`;}
  catch(error){at('local').value=error.message;}
};
at('save').onclick=()=>download('tile-bench.json',JSON.stringify(pack(state),null,2),'application/json');
at('csv').onclick=()=>download('bus-trace.csv',csv(state),'text/csv');
at('open').onchange=async event=>{
  try{const saved=reopen(JSON.parse(await event.target.files[0].text()));at('layout').value=saved.memory.layout;aStoreClear();apply(()=>saved,`Reopened ${saved.log.length} physical paint operations.`);}
  catch(error){at('status').value=error.message;}
  event.target.value='';
};
at('old').onclick=()=>download('old-composition.png',at('cpu-view').toDataURL());
at('public').onclick=()=>download('public-frame.png',at('ram-view').toDataURL());

// ---- Work order panel ----
at('wo-recompute').onclick=()=>{renderWorkOrder();at('status').value='工单已从现时真实待写位/内容与已耗格数重算。';};
for(const id of ['wo-max-actions','wo-max-bytes']){
  at(id).addEventListener('change',()=>{renderWorkOrder();at('status').value='上限已改变，工单按现时真实状态重新枚举。';});
}
at('wo-anchor').onclick=()=>{
  at('layout').value='conflict';
  apply(()=>move(mount('conflict'),'test-A'),'真首档就位：Conflict 挂载，A 实际缓存刷格0=2（脏位在槽0），B 未刷。');
};
at('wo-export-json').onclick=()=>{
  try{download('frame-work-orders.json',JSON.stringify(workOrderDocument(state,envelopeFromInputs()),null,2),'application/json');}
  catch(error){at('status').value=error.message;}
};
at('wo-export-csv').onclick=()=>{
  try{download('work-orders.csv',workOrderCsv(analyze(state,envelopeFromInputs())),'text/csv');}
  catch(error){at('status').value=error.message;}
};
for(const hostId of ['wo-front','wo-plans']){
  at(hostId).addEventListener('click',event=>{
    const button=event.target.closest('button[data-wo-first]');
    if(!button)return;
    executeWorkFirst(button.dataset.woFirst);
  });
}

// ---- Three-screen A probes, stored separately ----
function aStoreClear(){for(const key of Object.keys(aStore))delete aStore[key];}
at('screen-a-rows').addEventListener('click',event=>{
  const probeBtn=event.target.closest('button[data-a-probe]');
  const slipBtn=event.target.closest('button[data-a-slip]');
  if(probeBtn){
    const mode=probeBtn.dataset.aProbe;
    try{
      if(!published(state))throw new Error('请先用 Open bench 载入同一实际低流量成件（RAM 已真达 A5/B7），再做显示复验。');
      const session=createSession(mode,state);
      const record=probeTile(session,'A');
      aStore[mode]={session,record,seal:session.seal};
      renderScreenARows();
      at('status').value=`${SCREEN_LABELS[mode]}：A 真探完成 — ${record.source}，地址 ${record.address} 落槽 ${record.slot}，格${record.offset} 实值 ${record.value}。请点“存 A 分开票”。`;
    }catch(error){at('status').value=error.message;}
    return;
  }
  if(slipBtn){
    const mode=slipBtn.dataset.aSlip;
    const stored=aStore[mode];
    try{
      if(!stored||stored.seal!==pack(state).checksum)throw new Error('A 探票必须对应当前打开的真档，请重新实读 A。');
      const slip=makeSlip(stored.session);
      download(`relay-A-${mode}-slip.json`,JSON.stringify(slip,null,2),'application/json');
      at('status').value=`已分开存出 ${mode} 屏 A 探票（封记 ${slip.seal.slice(0,8)}）。请到 ${mode} 的 390 屏页开同一生产者档并实读 B。`;
    }catch(error){at('status').value=error.message;}
  }
});
at('screen-a-csv').onclick=()=>{
  const sessions=SCREENS.map(spec=>aStore[spec.id]?.session).filter(Boolean);
  if(!sessions.length){at('status').value='还没有任何一屏的 A 实读记录；请先逐屏实读 A。';return;}
  download('screen-connect-A.csv',screenCsv(sessions),'text/csv');
};
render();

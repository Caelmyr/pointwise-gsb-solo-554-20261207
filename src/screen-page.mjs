// Per-screen 390px independent display re-verification page.
// Reads its screen id from <main data-screen="...">.  The operator opens the
// fixed low-traffic producer archive and (for the A half) the separately
// stored A slip, then performs the real B probe here, saves the reopenable
// sealed ticket and the screen-connection CSV.
import { pack, reopen } from './archive.mjs';
import { displayCache } from './receiver.mjs';
import {
  SCREENS, createSession, probeTile, adoptSlip, makeTicket,
  verifyDocument, verdictFor, screenCsv,
} from './screen.mjs';
import { SCREEN_LABELS } from './labels.mjs';

const main = document.querySelector('main.phone-main[data-screen]');
const mode = main?.dataset.screen;
const spec = SCREENS.find(item => item.id === mode);
const at = id => document.getElementById(id);

if(!spec){
  document.body.innerHTML = '<main class="phone-main"><section><p>Unknown screen. Open <a href="screen.html">the screen hub</a>.</p></section></main>';
  throw new Error('Unknown screen mode.');
}
document.title = `Tile Relay · ${spec.title}`;
at('screen-title')?.replaceChildren(document.createTextNode(SCREEN_LABELS[mode]));

let session = null;
let reopened = null;
let pendingSlip = null;

function download(name,data,type){
  const link=document.createElement('a');link.download=name;
  link.href=type?URL.createObjectURL(new Blob([data],{type})):data;
  link.click();if(type)setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
function setStatus(message,isError=false){
  const node=at('status');node.textContent=message;node.style.color=isError?'#8c2f18':'#245c34';
}
function miniBlock(cells){
  const wrap=document.createElement('div');wrap.className='mini-block';
  cells.forEach((value,offset)=>{
    const cell=document.createElement('div');
    const level=35+value*27;
    cell.className=`mini-cell${value>4?' lit':''}`;
    cell.style.background=`rgb(${level},${level},${level})`;
    cell.textContent=String(value);
    cell.title=`offset ${offset}=${value}`;
    wrap.append(cell);
  });
  return wrap;
}
function renderCache(){
  const host=at('cache-view');host.replaceChildren();
  if(!session){host.textContent='开档后显示显示端自己的直映槽与真实驻块。';return;}
  session.cache.slots.forEach((line,i)=>{
    const box=document.createElement('div');box.className='slot-view';
    const title=document.createElement('div');title.className='slot-title';
    title.textContent=line?`直映槽 ${i}：真实驻块标签/地址 ${line.address}（address mod 2 = ${line.address%2}）`:`直映槽 ${i}：空（冷）`;
    box.append(title);
    if(line)box.append(miniBlock(line.cells));
    else{const cold=document.createElement('p');cold.className='hint';cold.textContent='该槽无驻块；诊断读未命中时只读公开 RAM，不分配、不替换。';box.append(cold);}
    host.append(box);
  });
}
function renderProbes(){
  const host=at('probe-records');host.replaceChildren();
  if(!session||!session.probes.length){host.textContent='尚未真探。顺序必须是先 A 后 B（A 可由分开存的 A 探票带入）。';return;}
  for(const record of session.probes){
    const card=document.createElement('div');
    card.className=`probe-record ${record.source==='local hit'?'hit':record.source==='covered'?'covered':''}`;
    const lines=[
      `第 ${record.order} 探 · Tile ${record.tile}`,
      `真实地址 ${record.address} → 直映槽 ${record.slot}（地址模 2）· 目标格偏移 ${record.offset}`,
      record.source==='covered'
        ? 'Masked 遮挡：B 不返回常规像素，状态＝有待补。'
        : `${record.source} · 所见像素值 ${record.value}`,
    ];
    card.textContent=lines.join('；');
    host.append(card);
  }
  const verdict=verdictFor(mode,session.probes);
  const banner=at('verdict');
  banner.className=`verdict-banner ${verdict.code==='accepted'?'accepted':verdict.code==='stale-rejected'?'rejected':verdict.code==='masked-pending'?'pending':'waiting'}`;
  banner.textContent=`判定：${verdict.label}（所见 A=${verdict.seen.A===null?'—':verdict.seen.A}，B=${verdict.seen.B===null?'—':verdict.seen.B}）`;
}
function render(){
  at('seal-info').textContent=session
    ? `同一封记 ${session.seal} · 生产者布局 ${session.state.memory.layout} · 真账 ${session.state.log.length} 行（物理回放一致）`
    : '未开档：请打开同一实际低流量成件的普通存档，以及（如已在首页分开存出）本屏 A 探票。';
  const probedTiles=new Set(session?.probes.map(p=>p.tile)??[]);
  at('probe-a').disabled=!session||probedTiles.has('A');
  at('probe-b').disabled=!session||probedTiles.has('B');
  at('save-ticket').disabled=!session||!probedTiles.has('A')||!probedTiles.has('B');
  at('save-csv').disabled=!session||session.probes.length===0;
  renderCache();renderProbes();
}
function ensureSessionFromState(state){
  if(!session)session=createSession(mode,state);
  return session;
}
at('producer-open').addEventListener('change',async event=>{
  try{
    const file=event.target.files[0];if(!file)return;
    const entry=JSON.parse(await file.text());
    const state=reopen(entry);
    session=createSession(mode,state);reopened=null;
    if(pendingSlip){adoptSlip(session,pendingSlip);pendingSlip=null;}
    render();
    setStatus(`生产者真档已开并通过物理回放：封记 ${pack(state).checksum.slice(0,8)}…，RAM A=5/B=7 达标。`);
  }catch(error){setStatus(error.message,true);}
  event.target.value='';
});
at('slip-open').addEventListener('change',async event=>{
  try{
    const file=event.target.files[0];if(!file)return;
    const doc=JSON.parse(await file.text());
    const verified=verifyDocument(doc);
    if(verified.screen!==mode)throw new Error(`这是 ${verified.screen} 屏的 A 探票，不能用于 ${mode} 屏页。`);
    if(!session){session=createSession(mode,verified.state);}
    adoptSlip(session,doc);
    render();
    setStatus(`已复开本屏分开存的 A 探票：A=${session.probes.find(p=>p.tile==='A').value}（${session.probes.find(p=>p.tile==='A').source}），封记一致；现在请真实点“实读 B”。`);
  }catch(error){setStatus(error.message,true);}
  event.target.value='';
});
at('probe-a').addEventListener('click',()=>{
  try{probeTile(session,'A');render();setStatus('A 诊断冷读完成：未分配、未替换显示端原槽。');}
  catch(error){setStatus(error.message,true);}
});
at('probe-b').addEventListener('click',()=>{
  try{
    const record=probeTile(session,'B');
    render();
    if(record.source==='covered')setStatus('B 被 Masked 遮住：记录遮挡待补，不提供假像素。');
    else setStatus(`B 真探完成：${record.source}，地址 ${record.address} 槽 ${record.slot} 格${record.offset}=${record.value}。`);
  }catch(error){setStatus(error.message,true);}
});
at('save-ticket').addEventListener('click',()=>{
  try{
    const ticket=makeTicket(session);
    download(`tile-relay-${mode}-screen-ticket.json`,JSON.stringify(ticket,null,2),'application/json');
    renderReopenPanel({ok:true,message:`独立票已存：kind=${ticket.kind}，同一封记 ${ticket.seal}，含真实地方缓存/探位/值与判定。`});
    setStatus('可复开独立票已下载。');
  }catch(error){setStatus(error.message,true);}
});
at('save-csv').addEventListener('click',()=>{
  try{
    download(`tile-relay-${mode}-connect.csv`,screenCsv([session]),'text/csv');
    setStatus('接屏 CSV 已下载（每行带同一封记与真实探位/值）。');
  }catch(error){setStatus(error.message,true);}
});
at('ticket-open').addEventListener('change',async event=>{
  try{
    const file=event.target.files[0];if(!file)return;
    const doc=JSON.parse(await file.text());
    const verified=verifyDocument(doc);
    session={
      screen:verified.screen,spec,state:verified.state,seal:verified.seal,
      cache:displayCache(verified.state.memory.layout,verified.screen),
      probes:verified.probes,slip:null,
    };
    reopened=verified;
    render();
    renderReopenPanel({ok:true,message:`复开核验通过：${verified.kind} · 封记 ${verified.seal} · 判定 ${verified.verdict.code}。总线、地方缓存与探值全部可重放。`});
    setStatus('独立票复开成功，未被当作被篡改原档继续。');
  }catch(error){
    renderReopenPanel({ok:false,message:`拒绝继续：${error.message}`});
    setStatus(error.message,true);
  }
  event.target.value='';
});
function renderReopenPanel(result){
  const host=at('reopen-panel');
  host.replaceChildren();
  const box=document.createElement('div');
  box.className=result.ok?'doc-ok':'doc-err';
  box.textContent=result.message;
  host.append(box);
}
render();

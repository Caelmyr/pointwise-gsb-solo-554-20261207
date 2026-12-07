import { csv,pack,reopen } from './archive.mjs';
import { actions,mount,move,published } from './journal.mjs';
import { displayRead } from './receiver.mjs';
import { address } from './stock.mjs';
import { draw } from './view.mjs';
import { loopHooks,refreshLoop } from './loop-ui.mjs';
const at=id=>document.getElementById(id);
const cell=text=>Object.assign(document.createElement('td'),{textContent:String(text)});
const labels={'test-A':'Cache A test value 2','test-B':'Cache B test value 3','cached-A':'Cache A final value 5','cached-B':'Cache B final value 7','direct-A':'Direct A final value 5','direct-B':'Direct B final value 7',fence:'Publish dirty cells'};
let state=mount('conflict');
function render(){
  const available=actions(state),prior=at('action').value;
  at('action').replaceChildren(...available.map(action=>new Option(labels[action],action)));
  if(available.includes(prior))at('action').value=prior;
  at('run').disabled=available.length===0;
  at('read').disabled=!published(state);
  at('local').value='';
  const tally=state.log.reduce((sum,row)=>sum+row.traffic.length,0);
  at('state').textContent=`${state.log.length} operation${state.log.length===1?'':'s'} · ${tally} write data unit${tally===1?'':'s'}${published(state)?' · Public frame ready':''}`;
  at('cache').textContent=`A address ${address(state.memory.layout,'A')} · B address ${address(state.memory.layout,'B')} · `+
    state.memory.slots.map((line,i)=>`slot ${i} ${line?`${line.tag} (${line.dirty.length?`dirty ${line.dirty.join(', ')}`:'clean'})`:'empty'}`).join(' · ');
  const rows=state.log.map(row=>{
    const tr=document.createElement('tr');tr.append(...[labels[row.action],row.cpu.join(' / '),row.ram.join(' / '),row.traffic.length,row.traffic.map(e=>`${e.reason} ${e.tile}[${e.offset}]=${e.value}`).join(' · ')||'—'].map(cell));return tr;
  });
  at('log').replaceChildren(...rows);
  draw(at('cpu-view'),state,'cpu');draw(at('ram-view'),state,'ram');
  loopHooks.state=state;
  refreshLoop();
}
function apply(update,message){
  try{state=update();render();at('status').value=message;}
  catch(error){at('status').value=error.message;}
}
function download(name,data,type){
  const link=document.createElement('a');link.download=name;link.href=type?URL.createObjectURL(new Blob([data],{type})):data;
  link.click();if(type)setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
at('mount').onclick=()=>apply(()=>mount(at('layout').value),'Memory layout mounted.');
at('run').onclick=()=>apply(()=>move(state,at('action').value),'Physical operation recorded.');
at('read').onclick=()=>{
  try{const reading=displayRead(state,at('display').value,at('probe').value);at('local').value=reading.value===null?'Tile B covered · pending':`${reading.tile} address ${reading.tag} · ${reading.source} · pixel ${reading.value}`;}
  catch(error){at('local').value=error.message;}
};
at('save').onclick=()=>download('tile-bench.json',JSON.stringify(pack(state),null,2),'application/json');
at('csv').onclick=()=>download('bus-trace.csv',csv(state),'text/csv');
at('open').onchange=async event=>{
  try{const saved=reopen(JSON.parse(await event.target.files[0].text()));at('layout').value=saved.memory.layout;apply(()=>saved,`Reopened ${saved.log.length} physical paint operations.`);}
  catch(error){at('status').value=error.message;}
  event.target.value='';
};
at('old').onclick=()=>download('old-composition.png',at('cpu-view').toDataURL());
at('public').onclick=()=>download('public-frame.png',at('ram-view').toDataURL());
render();

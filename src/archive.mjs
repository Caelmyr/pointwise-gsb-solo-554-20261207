import { mount,move } from './journal.mjs';
const version='Tile Relay/1';
export function checksum(value){
  let state=2166136261;
  for(const char of JSON.stringify(value))state=Math.imul(state^char.charCodeAt(0),16777619);
  return (state>>>0).toString(16).padStart(8,'0');
}
export function pack(state){
  const data={version,layout:state.memory.layout,log:structuredClone(state.log)};
  return {...data,checksum:checksum(data)};
}
export function reopen(entry){
  const {checksum:stamp,...data}=entry;
  if(data.version!==version||stamp!==checksum(data)||!Array.isArray(data.log)||data.log.length>9)throw new Error('Choose a valid tile archive.');
  let state=mount(data.layout);
  for(const row of data.log)state=move(state,row.action);
  if(JSON.stringify(pack(state))!==JSON.stringify(entry))throw new Error('The bus history does not match the physical replay.');
  return state;
}
export function csv(state){
  const header=['step','action','cpu_A','cpu_B','ram_A','ram_B','writes','bus_data'];
  const rows=state.log.map(({action,cpu,ram,traffic},i)=>[i,action,...cpu,...ram,traffic.length,traffic.map(e=>[e.tile,e.address,e.offset,e.value,e.reason].join(':')).join('|')]);
  return [header,...rows].map(row=>row.join(',')).join('\n')+'\n';
}

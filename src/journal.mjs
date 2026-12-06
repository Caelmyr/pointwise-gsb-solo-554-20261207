import { empty,visible,work } from './memory.mjs';
import { dot, scratch,targets,tiles } from './stock.mjs';
const goals=['cached-A','cached-B','direct-A','direct-B'];
export function mount(layout){return {memory:empty(layout),done:[],log:[]};}
export function published(state){return tiles.every(tile=>state.memory.ram[tile][dot(tile)]===targets[tile]);}
export function actions(state){
  if(!state.log.length)return ['test-A'];
  if(published(state))return [];
  const enabled=goals.filter(action=>!state.done.includes(action.at(-1)));
  if(state.log.length===1)enabled.unshift('test-B');
  if(state.memory.slots.some(line=>line?.dirty.length))enabled.push('fence');
  return enabled;
}
export function move(state,action){
  if(!actions(state).includes(action))throw new Error('This operation cannot follow the actual paint history.');
  const [input,tile]=action.split('-');
  const value=input==='test'?scratch[tile]:targets[tile];
  const {memory,traffic}=work(state.memory,input==='test'?'cached':input,tile,value);
  const done=input==='cached'||input==='direct'?[...state.done,tile]:state.done;
  const row={action,traffic,cpu:tiles.map(tile=>visible(memory,tile)[dot(tile)]),ram:tiles.map(tile=>memory.ram[tile][dot(tile)]),slots:structuredClone(memory.slots)};
  return {memory,done,log:[...state.log,row]};
}

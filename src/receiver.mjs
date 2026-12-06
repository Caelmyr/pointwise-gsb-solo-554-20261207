import { published } from './journal.mjs';
import { address,clearBlock,dot,tiles } from './stock.mjs';
const localModes=['clear','retained','masked'];
function displaySlots(layout,display){
  const slots=[null,null];
  if(display==='retained'){
    const oldAddress=address(layout,'B'),oldBlock=clearBlock();
    oldBlock[dot('B')]=3;
    slots[oldAddress%2]={address:oldAddress,cells:oldBlock};
  }
  return slots;
}
export function displayRead(state,display,tile){
  if(!localModes.includes(display)||!tiles.includes(tile))throw new RangeError('Unknown display or probe tile.');
  if(!published(state))throw new Error('Publish the real frame first.');
  const tag=address(state.memory.layout,tile);
  if(display==='masked'&&tile==='B')return {tag,tile,display,source:'covered',data:null,value:null};
  const entry=displaySlots(state.memory.layout,display)[tag%2];
  const resident=entry?.address===tag;
  const data=resident?entry.cells:[...state.memory.ram[tile]];
  return {tag,tile,display,source:resident?'local hit':'RAM read',data,value:data[dot(tile)]};
}

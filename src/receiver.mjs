import { published } from './journal.mjs';
import { address,clearBlock,dot,tiles } from './stock.mjs';
const localModes=['clear','retained','masked'];

// The display end owns its OWN direct-mapped read slots (address modulo 2).
// Retained ships with a real resident line tagged with the real B address and
// holding the old B cell 3 at B's true offset.  Clear/Masked start cold.
export function displaySlots(layout,display){
  const slots=[null,null];
  if(display==='retained'){
    const oldAddress=address(layout,'B'),oldBlock=clearBlock();
    oldBlock[dot('B')]=3;
    slots[oldAddress%2]={address:oldAddress,cells:oldBlock};
  }
  return slots;
}

export function displayCache(layout,display){
  if(!localModes.includes(display))throw new RangeError('Unknown display mode.');
  return {screen:display,layout,slots:displaySlots(layout,display)};
}

// One real diagnostic probe against a display-local cache.  A probe is a read
// only: a miss reads the producer's public RAM cell and NEVER allocates or
// replaces a local slot (so the Retained B line survives an A cold probe).
export function probeCache(cache,state,tile){
  if(!cache||!localModes.includes(cache.screen))throw new RangeError('Unknown display cache.');
  if(!tiles.includes(tile))throw new RangeError('Unknown probe tile.');
  if(!state?.memory)throw new Error('Open a real producer archive first.');
  const tag=address(cache.layout,tile);
  const index=tag%2;
  const base={tag,address:tag,tile,display:cache.screen,screen:cache.screen,slot:index,offset:dot(tile)};
  if(cache.screen==='masked'&&tile==='B'){
    return {...base,hit:false,source:'covered',value:null,data:null};
  }
  const entry=cache.slots[index];
  const resident=Boolean(entry&&entry.address===tag);
  const data=resident?entry.cells:[...state.memory.ram[tile]];
  return {...base,hit:resident,source:resident?'local hit':'RAM read',data:[...data],value:data[dot(tile)]};
}

export function displayRead(state,display,tile){
  if(!localModes.includes(display)||!tiles.includes(tile))throw new RangeError('Unknown display or probe tile.');
  if(!published(state))throw new Error('Publish the real frame first.');
  return probeCache(displayCache(state.memory.layout,display),state,tile);
}

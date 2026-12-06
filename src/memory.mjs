import { address,clearBlock,dot,slot,tiles } from './stock.mjs';
export function empty(layout){
  address(layout,'A');
  return {layout,ram:Object.fromEntries(tiles.map(tile=>[tile,clearBlock()])),slots:[null,null]};
}
export function visible(memory,tile){
  const item=memory.slots[slot(memory.layout,tile)];
  return item?.tag===tile?item.cells:memory.ram[tile];
}
function writeBack(memory,index,reason,traffic){
  const line=memory.slots[index];
  if(!line)return;
  for(const offset of line.dirty){
    const value=line.cells[offset];memory.ram[line.tag][offset]=value;
    traffic.push({tile:line.tag,address:address(memory.layout,line.tag),offset,value,reason});
  }
  line.dirty=[];
}
export function work(memory,mode,tile,value){
  const mem=structuredClone(memory),traffic=[];
  if(mode==='fence'){
    for(const i of [0,1])writeBack(mem,i,'fence',traffic);
    return {memory:mem,traffic};
  }
  const i=slot(mem.layout,tile), at=dot(tile);
  if(mode==='direct'){
    const cells=[...visible(mem,tile)];cells[at]=value;mem.ram[tile]=cells;
    if(mem.slots[i]?.tag===tile)mem.slots[i]=null;
    cells.forEach((value,offset)=>traffic.push({tile,address:address(mem.layout,tile),offset,value,reason:'direct'}));
  }else if(mode==='cached'){
    if(mem.slots[i]?.tag!==tile){
      writeBack(mem,i,'eviction',traffic);
      mem.slots[i]={tag:tile,cells:[...mem.ram[tile]],dirty:[]};
    }
    const item=mem.slots[i];
    item.cells[at]=value;
    if(!item.dirty.includes(at))item.dirty.push(at);
  }else{throw new RangeError('Unknown memory action.');}
  return {memory:mem,traffic};
}

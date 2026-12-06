import assert from 'node:assert/strict';
import {test} from 'node:test';
import {address,clearBlock,dot,slot,targets} from '../src/stock.mjs';
import {empty,visible,work} from '../src/memory.mjs';
import {actions,mount,move,published} from '../src/journal.mjs';
import {plans} from '../src/orders.mjs';
import {displayRead} from '../src/receiver.mjs';
import {checksum,csv,pack,reopen} from '../src/archive.mjs';
const paint=(state,...moves)=>moves.reduce(move,state);
const first=(layout='conflict')=>paint(mount(layout),'test-A');
const scene=(layout='conflict')=>paint(first(layout),'test-B');
const low=()=>paint(first(),'cached-A','cached-B','fence');
const fast=()=>paint(first(),'direct-A','direct-B');

test('stock / two true layouts map identical logical tiles to different B addresses',()=>assert.deepEqual([address('conflict','A'),address('conflict','B'),address('parallel','A'),address('parallel','B')],[0,2,0,1]));
test('stock / physical slot index is address modulo two',()=>assert.deepEqual([slot('conflict','A'),slot('conflict','B'),slot('parallel','B')],[0,0,1]));
test('stock / the two tested pixel offsets and target values are distinct',()=>assert.deepEqual([dot('A'),dot('B'),targets.A,targets.B],[0,2,5,7]));
test('stock / zeroed blocks are fresh pieces of actual memory',()=>{const x=clearBlock();x[0]=3;assert.deepEqual(clearBlock(),[0,0,0,0]);});
test('stock / unknown object keys cannot be used as addresses',()=>assert.throws(()=>address('toString','A'),RangeError));

test('memory / conflict really sends only the single dirty cell into public RAM',()=>{const memory=work(empty('conflict'),'cached','A',2).memory;const result=work(memory,'cached','B',3);assert.deepEqual(result.traffic,[{tile:'A',address:0,offset:0,value:2,reason:'eviction'}]);assert.equal(result.memory.ram.A[0],2);});
test('memory / a direct write commits all four cells and invalidates its own line',()=>{const resident=first().memory,x=work(resident,'direct','A',5);assert.equal(x.traffic.length,4);assert.equal(x.memory.slots[0],null);assert.deepEqual(x.memory.ram.A,[5,0,0,0]);});
test('memory / same tag updates a real cell without first publishing its old value',()=>{const x=work(first().memory,'cached','A',5);assert.deepEqual(x.traffic,[]);assert.equal(x.memory.ram.A[0],0);assert.deepEqual(x.memory.slots[0].dirty,[0]);assert.equal(visible(x.memory,'A')[0],5);});
test('memory / direct writing a different same-slot tag retains the pending dirty line',()=>{const x=work(first().memory,'direct','B',7);assert.equal(x.memory.slots[0].tag,'A');assert.deepEqual(x.memory.slots[0].dirty,[0]);assert.equal(x.memory.ram.B[2],7);});
test('memory / fence keeps a resident clean block after dispatch',()=>{const x=work(first().memory,'fence');assert.deepEqual(x.memory.slots[0],{tag:'A',cells:[2,0,0,0],dirty:[]});assert.equal(x.traffic[0].reason,'fence');});

test('journal / CPU composition matches while true public values differ by contention',()=>{const c=scene(),p=scene('parallel');assert.deepEqual(c.log.at(-1).cpu,p.log.at(-1).cpu);assert.deepEqual([c.log.at(-1).ram,p.log.at(-1).ram],[[2,0],[0,0]]);});
test('journal / the same physical tiles reach real public values by both paths',()=>{assert.ok(published(low())&&published(fast()));assert.deepEqual(low().memory.ram,fast().memory.ram);});
test('journal / a finished published frame admits no further paints',()=>assert.deepEqual(actions(low()),[]));
test('journal / a designated target paint cannot be repeated',()=>assert.throws(()=>paint(first(),'cached-A','direct-A'),/cannot follow/));
test('journal / final display actions cannot precede the true first paint',()=>assert.throws(()=>paint(mount('conflict'),'cached-A'),/cannot follow/));

test('orders / default envelope contains twenty-one real publish histories',()=>assert.equal(plans(first(),4,8).length,21));
test('orders / a real fence cannot be omitted to satisfy tight two and three',()=>assert.deepEqual(plans(first(),2,3),[]));
test('orders / the two non-dominated operating points use real bytes',()=>{const options=plans(first(),4,8);const front=options.filter(x=>!options.some(y=>y.actions<=x.actions&&y.bytes<=x.bytes&&(y.actions<x.actions||y.bytes<x.bytes)));assert.deepEqual(front.map(v=>[v.actions,v.bytes]).sort(),[[2,8],[2,8],[3,2]]);});
test('orders / existing cached revision consumes its action before planning',()=>assert.equal(plans(paint(first(),'cached-A'),2,2).length,0));
test('orders / the actual dirty start persists from the real shared first',()=>assert.equal(plans(paint(first(),'cached-A'),3,2).length,1));

test('receiver / the retained B line really serves the old value on the same address',()=>{const x=displayRead(low(),'retained','B');assert.deepEqual([x.tag,x.source,x.value],[2,'local hit',3]);});
test('receiver / Clear follows current public RAM for both actual tiles',()=>assert.deepEqual(['A','B'].map(tile=>displayRead(low(),'clear',tile).value),[5,7]));
test('receiver / a probe miss does not allocate over the retained B entry',()=>assert.deepEqual(['A','B'].map(tile=>displayRead(low(),'retained',tile).source),['RAM read','local hit']));
test('receiver / covered probe never supplies a routine fallback pixel',()=>assert.equal(displayRead(low(),'masked','B').data,null));
test('receiver / locally dirty but unpublished tiles cannot be certified',()=>assert.throws(()=>displayRead(first(),'clear','A'),/Publish/));

test('archive / true half-route opens and resumes the actual cache work',()=>assert.deepEqual(paint(reopen(pack(paint(first(),'cached-A'))),'cached-B','fence'),low()));
test('archive / replacing real bus data fails even with its recalculated light checksum',()=>{const {checksum:_,...data}=pack(low());data.log[2].traffic[0].value=2;assert.throws(()=>reopen({...data,checksum:checksum(data)}),/physical replay/);});
test('archive / replacing the physical layout cannot inherit an eviction record',()=>{const {checksum:_,...data}=pack(low());data.layout='parallel';assert.throws(()=>reopen({...data,checksum:checksum(data)}),/physical replay/);});
test('archive / native CSV gives exact producer destination and value',()=>assert.equal(csv(low()).trim().split('\n').at(-1),'3,fence,5,7,5,7,1,B:2:2:7:fence'));
test('archive / a bad normal archive seal is rejected',()=>assert.throws(()=>reopen({...pack(low()),checksum:'bad'}),/valid tile archive/));

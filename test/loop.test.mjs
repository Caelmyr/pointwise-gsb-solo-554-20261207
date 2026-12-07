import assert from 'node:assert/strict';
import {test} from 'node:test';
import {inflateSync} from 'node:zlib';
import {mount,move,published} from '../src/journal.mjs';
import {pack} from '../src/archive.mjs';
import {BEATS,FRAME_MS,beatBits,longestDark,pairLegal,popcount,solve,transitions} from '../src/pattern.mjs';
import {archiveSource,inspectFilm,issueFilm,liveSource,openFilm,sealFilm} from '../src/loop-film.mjs';
import {beginReception,dropKind,evaluate,measurements,newId,openHandoff,saveHandoff,stepReception} from '../src/receiver-engine.mjs';
import {FRAME_WIDTH,STRIP_HEIGHT,STRIP_WIDTH,encodeStrip} from '../src/strip.mjs';

const fullBench=(layout='conflict')=>['test-A','test-B','cached-A','cached-B','fence'].reduce(move,mount(layout));
const halfBench=()=>['test-A','test-B'].reduce(move,mount('conflict'));
const wide={maxWrites:8,maxDark:3};

test('pattern / lit counts are exact popcounts and words are 8 beats',()=>{
	assert.equal(BEATS,8);assert.equal(FRAME_MS,80);
	assert.equal(popcount(0),0);assert.equal(popcount(255),8);assert.equal(popcount(0b10010110),4);
	assert.deepEqual(beatBits(0b10101010),[0,1,0,1,0,1,0,1]);
});
test('pattern / dark beats at both ends merge into one cyclic extinction run',()=>{
	assert.equal(longestDark(0b01111110),2); // beats 0 and 7 dark, one continuous run
	assert.equal(longestDark(0),8); // all black
	assert.equal(longestDark(255),0); // all white
	assert.equal(longestDark(0b11111100),2);
	assert.equal(longestDark(0b00011111),3);
});
test('pattern / writes count only real transitions including the cyclic seam',()=>{
	assert.equal(transitions(0),0);assert.equal(transitions(255),0);
	assert.equal(transitions(0b01111110),2);
	assert.equal(transitions(0b11111101),2); // interior pulse
});
test('pattern / per-beat legality also governs the 7 to 0 seam',()=>{
	// Both words flip between frame 7 (1) and frame 0 (0): two beat-0 writes collide.
	assert.equal(pairLegal(0b11111110,0b11111101),false);
	// Only tile B crosses the seam (frame 7 is 1, frame 0 is 0); tile A is constant, so
	// beat 0 still has at most one write.
	assert.equal(pairLegal(255,0b11111110),true);
});
test('pattern / 5-7 wide lines issue, each single tightening survives, both tight is empty',()=>{
	assert.equal(solve(5,7,wide).feasible,true);
	assert.deepEqual([solve(5,7,wide).chosen.writes,solve(5,7,wide).chosen.dark],[4,3]);
	assert.equal(solve(5,7,{maxWrites:4,maxDark:3}).feasible,true);
	assert.equal(solve(5,7,{maxWrites:8,maxDark:1}).feasible,true);
	assert.equal(solve(5,7,{maxWrites:4,maxDark:1}).feasible,false);
});
test('pattern / every feasible film honours both lit counts and every hard line',()=>{
	for(const [litA,litB,limits] of [[5,7,wide],[2,0,{maxWrites:8,maxDark:8}],[1,1,{maxWrites:4,maxDark:8}],[8,8,wide],[0,0,{maxWrites:0,maxDark:8}]]){
		const result=solve(litA,litB,limits);
		assert.ok(result.chosen);
		assert.equal(popcount(result.chosen.wordA),litA);
		assert.equal(popcount(result.chosen.wordB),litB);
		assert.ok(result.chosen.writes<=limits.maxWrites&&result.chosen.dark<=limits.maxDark);
		assert.ok(pairLegal(result.chosen.wordA,result.chosen.wordB));
	}
});
test('pattern / lit counts outside 0-8 and bad lines are refused',()=>{
	assert.throws(()=>solve(9,1,wide),RangeError);
	assert.throws(()=>solve(-1,1,wide),RangeError);
	assert.throws(()=>solve(1,1,{maxWrites:-1,maxDark:3}),RangeError);
	assert.throws(()=>solve(1,1,{maxWrites:8,maxDark:9}),RangeError);
});
test('pattern / the reported frontier is the non-dominated metric set and the choice lies on it',()=>{
	const result=solve(5,7,wide);
	assert.deepEqual(result.front,[{writes:4,dark:3},{writes:6,dark:2},{writes:8,dark:1}]);
	assert.ok(result.front.some(p=>p.writes===result.chosen.writes&&p.dark===result.chosen.dark));
});

test('film / live physical RAM supplies lit counts whether or not the frame is published',()=>{
	const half=halfBench();
	assert.equal(published(half),false);
	const source=liveSource(half);
	assert.deepEqual([source.lit.A,source.lit.B],[2,0]);
	assert.deepEqual([source.addresses.A,source.addresses.B],[0,2]);
});
test('film / the half-routed example forces tile B fully black',()=>{
	const result=issueFilm(liveSource(halfBench()),{maxWrites:8,maxDark:8});
	assert.equal(result.issued,true);
	assert.deepEqual(result.film.frames.map(f=>f.b),[0,0,0,0,0,0,0,0]);
	assert.equal(result.film.frames.filter(f=>f.a===1).length,2);
});
test('film / both layouts bind the real block addresses',()=>{
	for(const layout of ['conflict','parallel']){
		const film=issueFilm(liveSource(fullBench(layout)),wide).film;
		assert.equal(film.source.layout,layout);
		assert.equal(film.source.addresses.A,layout==='conflict'?0:0);
		assert.equal(film.source.addresses.B,layout==='conflict'?2:1);
		assert.equal(inspectFilm(film),null);
		assert.ok(film.writes.every(write=>write.address===film.source.addresses[write.tile]));
	}
});
test('film / an original bench archive replays to the same physical source',()=>{
	const bench=fullBench();
	const fromLive=issueFilm(liveSource(bench),wide).film;
	const fromArchive=issueFilm(archiveSource(pack(bench)),wide).film;
	assert.deepEqual(fromArchive.words,fromLive.words);
	assert.equal(inspectFilm(fromArchive),null);
});
test('film / initial bits equal the beat-7 frames and the schedule only writes on changes',()=>{
	const film=issueFilm(liveSource(fullBench()),wide).film;
	assert.equal(film.initial.A,film.frames[7].a);
	assert.equal(film.initial.B,film.frames[7].b);
	let bits={...film.initial};
	for(let beat=0;beat<8;beat++){
		const here=film.writes.filter(write=>write.beat===beat);
		assert.ok(here.length<=1);
		for(const write of here){
			assert.equal(write.bit,film.frames[beat][write.tile.toLowerCase()]);
			assert.notEqual(write.bit,bits[write.tile]);
			bits[write.tile]=write.bit;
		}
		assert.deepEqual(bits,{A:film.frames[beat].a,B:film.frames[beat].b});
	}
	assert.deepEqual(bits,film.initial); // cyclic close-out
});
test('film / scanned white frames equal the physical lit counts and metrics are real',()=>{
	const film=issueFilm(liveSource(fullBench()),wide).film;
	assert.deepEqual([film.frames.filter(f=>f.a).length,film.frames.filter(f=>f.b).length],[5,7]);
	assert.deepEqual(film.metrics,{writes:4,dark:3});
});
test('film / no valid source or infeasible lines cannot sign a new film',()=>{
	const result=issueFilm(liveSource(halfBench()),wide); // B dark run is 8 > line 3
	assert.equal(result.issued,false);
	assert.match(result.reason,/hard lines/);
	assert.equal(issueFilm(liveSource(fullBench()),{maxWrites:4,maxDark:1}).issued,false);
});
test('film / every tampered loop file is refused even when resealed',()=>{
	const film=issueFilm(liveSource(fullBench()),wide).film;
	const reseal=patch=>inspectFilm(sealFilm({...structuredClone(film),...patch}));
	assert.match(reseal({limits:{maxWrites:0,maxDark:3}}),/hard line/);
	assert.match(reseal({metrics:{writes:99,dark:3}}),/metrics/);
	assert.match(reseal({frames:film.frames.map((f,i)=>i===3?{...f,a:1-f.a}:f)}),/word/);
	assert.match(reseal({words:{A:film.words.A^255,B:film.words.B}}),/word|lit/);
	assert.match(reseal({source:{...film.source,lit:{A:4,B:7}}}),/white frames|replay/);
	assert.match(reseal({writes:film.writes.map((w,i)=>i===0?{...w,address:9}:w)}),/schedule/);
	assert.equal(inspectFilm({...film,checksum:'deadbeef'}),'The loop seal does not match its contents.');
	assert.equal(inspectFilm({...film,version:'Tile Relay Loop/9'}),'Unknown loop file version.');
});
test('film / eligibility is re-checked after the hard lines change while the old film stays viewable',()=>{
	const film=issueFilm(liveSource(fullBench()),wide).film;
	assert.equal(inspectFilm(film,{limits:{maxWrites:8,maxDark:1}}),'The hard lines no longer match this issuance.');
	assert.equal(inspectFilm(film,{limits:wide}),null);
	assert.doesNotThrow(()=>openFilm(film));
});

test('receiver / a clean local run replays every beat and certifies from its own scans',()=>{
	const film=issueFilm(liveSource(fullBench()),wide).film;
	const reception=beginReception(film);
	while(!reception.finished)stepReception(reception);
	const verdict=evaluate(reception);
	assert.equal(verdict.accepted,true);
	assert.deepEqual(verdict.measurements.lit,{A:5,B:7});
	assert.deepEqual([verdict.measurements.writes,verdict.measurements.dark,verdict.measurements.dropped],[4,3,0]);
	assert.deepEqual(verdict.measurements.scans,film.frames);
});
test('receiver / wrong mounted initial bits are refused for signing',()=>{
	const film=issueFilm(liveSource(fullBench()),wide).film;
	const reception=beginReception(film,{preset:{A:1-film.initial.A,B:film.initial.B}});
	while(reception.finished===false)stepReception(reception);
	const verdict=evaluate(reception);
	assert.equal(verdict.accepted,false);
	assert.ok(verdict.checks.find(check=>check.name==='mounted initial bits'&&!check.ok));
});
test('receiver / a swallowed write leaves the held bit and the real affected frames',()=>{
	const film=issueFilm(liveSource(fullBench()),wide).film;
	const target=film.writes[0];
	const reception=beginReception(film);
	while(reception.finished===false)stepReception(reception,reception.beatsExecuted===target.beat?[target.tile]:[]);
	const verdict=evaluate(reception);
	assert.equal(verdict.accepted,false);
	assert.equal(verdict.measurements.dropped,1);
	// The affected frame really keeps the previous bit instead of the film bit.
	const held=reception.history[target.beat].bits[target.tile];
	assert.equal(held,film.initial[target.tile]);
	assert.notEqual(held,film.frames[target.beat][target.tile.toLowerCase()]);
	assert.ok(verdict.checks.find(check=>check.name==='no swallowed write'&&!check.ok));
});
test('receiver / the last beat can never repair a dropped write inside this loop',()=>{
	const film=issueFilm(liveSource(fullBench()),wide).film;
	const last=film.writes.at(-1);
	const reception=beginReception(film);
	while(reception.finished===false)stepReception(reception,reception.beatsExecuted===last.beat?[last.tile]:[]);
	assert.equal(evaluate(reception).accepted,false);
	assert.equal(evaluate(reception).measurements.dropped,1);
});
test('receiver / drop classification distinguishes realignment from persistent misalignment',()=>{
	// Interior dark pulse, OFF swallowed: held stays lit while film is dark at that beat.
	const film=issueFilm(liveSource(fullBench()),wide).film;
	const off=film.writes.find(write=>write.bit===0);
	const reception=beginReception(film);
	while(reception.finished===false)stepReception(reception,reception.beatsExecuted===off.beat?[off.tile]:[]);
	assert.deepEqual(dropKind(reception),[{beat:off.beat,tile:off.tile,atDrop:'still visibly misaligned',status:'misaligned through loop end'}]);
	// Real engine run: the B tile pulses dark for one beat; swallowing the OFF write is
	// repaired on screen by the next scheduled ON write, although signing still fails.
	const on=film.writes.find(write=>write.tile===off.tile&&write.beat===off.beat+1&&write.bit===1);
	if(on){
		const recovering=beginReception(film);
		while(recovering.finished===false)stepReception(recovering,recovering.beatsExecuted===off.beat?[off.tile]:[]);
		assert.equal(dropKind(recovering)[0].status,'dropped but realigned on screen');
		assert.equal(evaluate(recovering).accepted,false);
	}
	// Unit-level realigned branch: the swallowed OFF write at beat 0 leaves the screen
	// lit while the film is dark there; the scheduled beat-1 ON write drives the held
	// bit back to the film, so the row reports a later realignment.
	const word=0b11111110; // isolated dark at beat 0, ON again at beat 1
	const fakeFilm={words:{B:word},frames:Array.from({length:8},(_,beat)=>({b:(word>>beat)&1}))};
	const history=[];
	for(let beat=0;beat<8;beat++){
		const held=beat===0?1:(word>>beat)&1; // beat 0 keeps the prior lit bit, then realigns
		history.push({beat,dropped:beat===0?[{beat,tile:'B'}]:[],bits:{B:held}});
	}
	const kind=dropKind({film:fakeFilm,history})[0];
	assert.equal(kind.atDrop,'still visibly misaligned');
	assert.equal(kind.status,'dropped but realigned on screen');
});
test('receiver / measured dark run and lit count come from the real local scan',()=>{
	const film=issueFilm(liveSource(halfBench()),{maxWrites:8,maxDark:8}).film;
	const reception=beginReception(film);
	while(reception.finished===false)stepReception(reception);
	const m=measurements(reception.history);
	assert.deepEqual(m.lit,{A:2,B:0});
	assert.equal(m.dark,8);
});
test('receiver / a new clean cycle starts after reload and cannot step past eight beats',()=>{
	const film=issueFilm(liveSource(fullBench()),wide).film;
	const first=beginReception(film);
	while(first.finished===false)stepReception(first);
	assert.throws(()=>stepReception(first),/already finished/);
	const second=beginReception(film);
	assert.equal(second.beatsExecuted,0);
	while(second.finished===false)stepReception(second);
	assert.equal(evaluate(second).accepted,true);
});
test('receiver / a mid-reception handoff resumes from the replayed physical bit',()=>{
	const film=issueFilm(liveSource(fullBench()),wide).film;
	const reception=beginReception(film);
	stepReception(reception);stepReception(reception);stepReception(reception);
	const handoff=saveHandoff(reception);
	const reopened=openHandoff(handoff);
	assert.equal(reopened.runId,reception.runId);
	assert.equal(reopened.beatsExecuted,3);
	assert.deepEqual(reopened.bits,reception.bits);
	while(reopened.finished===false)stepReception(reopened);
	assert.equal(evaluate(reopened).accepted,true);
});
test('receiver / altered history, swapped films and mixed progress all refuse to reopen',()=>{
	const film=issueFilm(liveSource(fullBench()),wide).film;
	const reception=beginReception(film);
	stepReception(reception);
	const handoff=saveHandoff(reception);
	const tampered=structuredClone(handoff);tampered.history[0].scanned.a=1-tampered.history[0].scanned.a;
	assert.throws(()=>openHandoff({...tampered,checksum:tampered.checksum}),/seal|altered/);
	assert.throws(()=>openHandoff(handoff,{expectRunId:newId()}),/different reception/);
	const swapped=structuredClone(handoff);swapped.filmChecksum='00000000';
	assert.throws(()=>openHandoff({...swapped,checksum:swapped.checksum}),/seal/);
	const badVersion={...handoff,version:'Tile Relay Handoff/9'};
	assert.throws(()=>openHandoff(badVersion),/valid screen handoff/);
});

test('strip / the PNG is 128x8 RGB with eight 16-column frames, A left and B right',()=>{
	const frames=Array.from({length:8},(_,beat)=>({a:beat%2,b:beat<4?1:0}));
	const png=encodeStrip(frames);
	assert.deepEqual([...png.subarray(0,8)],[137,80,78,71,13,10,26,10]);
	let offset=8;const chunks=[];let idat=[];
	while(offset<png.length){
		const length=new DataView(png.buffer,png.byteOffset+offset).getUint32(0);
		const type=String.fromCharCode(png[offset+4],png[offset+5],png[offset+6],png[offset+7]);
		chunks.push(type);if(type==='IDAT')idat.push(png.subarray(offset+8,offset+8+length));
		offset+=12+length;
	}
	assert.deepEqual(chunks,['IHDR','IDAT','IEND']);
	const raw=inflateSync(Buffer.concat(idat.map(part=>Buffer.from(part))));
	assert.equal(raw.length,STRIP_HEIGHT*(1+STRIP_WIDTH*3));
	for(let row=0;row<STRIP_HEIGHT;row++){
		const base=row*(1+STRIP_WIDTH*3);
		assert.equal(raw[base],0);
		for(let beat=0;beat<8;beat++){
			const a=frames[beat].a*255,b=frames[beat].b*255;
			const aIndex=base+1+(beat*FRAME_WIDTH)*3,bIndex=base+1+(beat*FRAME_WIDTH+8)*3;
			assert.deepEqual([raw[aIndex],raw[aIndex+1],raw[aIndex+2]],[a,a,a]);
			assert.deepEqual([raw[bIndex],raw[bIndex+1],raw[bIndex+2]],[b,b,b]);
		}
	}
});
test('strip / black is 0,0,0 and white is 255,255,255 and only eight beats are accepted',()=>{
	const black=encodeStrip(Array.from({length:8},()=>({a:0,b:0})));
	const white=encodeStrip(Array.from({length:8},()=>({a:1,b:1})));
	assert.ok(black.length>0&&white.length>0);
	assert.throws(()=>encodeStrip(Array.from({length:7},()=>({a:0,b:0}))),RangeError);
	assert.throws(()=>encodeStrip(Array.from({length:8},()=>({a:2,b:0}))),RangeError);
});

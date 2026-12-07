// Independent receiving screen. It replays a sealed loop film against a locally held
// physical bit for each tile, records the bits it really scans each beat, and only
// certifies a clean loop whose measurements match the film declaration. A teaching
// switch can swallow one real write on a chosen beat; the local bit then holds and the
// affected real frames stay visible. A mid-reception handoff can be reopened on a new
// page and continues from the replayed physical bit.
import { inspectFilm } from './loop-film.mjs';
import { BEATS } from './pattern.mjs';
const version='Tile Relay Handoff/1';
import { checksum } from './archive.mjs';
export function newId(){
	if(globalThis.crypto?.randomUUID)return globalThis.crypto.randomUUID();
	return 'run-'+Array.from({length:16},()=>Math.floor(Math.random()*16).toString(16)).join('');
}
// Load a film on the receiving screen. preset bits are optional; the clean mounted
// initial state must equal the film's beat-7 bits, otherwise the film is rejected for
// signing but the teaching run is still allowed.
export function beginReception(film,{preset=null,runId=newId()}={}){
	const error=inspectFilm(film);
	if(error)throw new Error(error);
	const initial=preset?{...preset}:{...film.initial};
	for(const tile of ['A','B']){
		if(!Number.isInteger(initial[tile])||(initial[tile]!==0&&initial[tile]!==1))throw new RangeError('Mounted initial bits must be 0 or 1.');
	}
	const initialMatch=initial.A===film.initial.A&&initial.B===film.initial.B;
	return {
		version,runId,
		filmChecksum:film.checksum,
		film:structuredClone(film),
		bits:initial,
		correctInitial:{...initial},
		initialMatch,
		beatsExecuted:0,
		history:[], // {beat, writes:[...], dropped:[...], scanned:{a,b}, bits:{...}}
		finished:false
	};
}
function writesOnBeat(film,beat){return film.writes.filter(write=>write.beat===beat);}
// Execute one beat. dropTiles swallows the real write for those tiles on this beat;
// the local bit keeps its previous value. At most one write exists per beat by design.
export function stepReception(reception,dropTiles=[]){
	if(reception.finished)throw new Error('This loop already finished. Reload the film to start a new clean cycle.');
	const beat=reception.beatsExecuted;
	if(beat>=BEATS)throw new RangeError('Only eight beats belong to a loop.');
	const planned=writesOnBeat(reception.film,beat);
	const drop=planned.filter(write=>dropTiles.includes(write.tile));
	const delivered=planned.filter(write=>!dropTiles.includes(write.tile));
	if(drop.length+delivered.length!==planned.length)throw new RangeError('Unknown tile in the drop switch.');
	for(const write of delivered)reception.bits[write.tile]=write.bit;
	const scanned={a:reception.bits.A,b:reception.bits.B};
	reception.history.push({beat,writes:structuredClone(planned),delivered:structuredClone(delivered),dropped:structuredClone(drop),scanned:{...scanned},bits:{...reception.bits}});
	reception.beatsExecuted++;
	if(reception.beatsExecuted===BEATS)reception.finished=true;
	return reception;
}
export function measurements(history){
	const scans=history.map(row=>row.scanned);
	const lit={A:scans.reduce((sum,frame)=>sum+frame.a,0),B:scans.reduce((sum,frame)=>sum+frame.b,0)};
	let writes=0,dropped=0;
	for(const row of history){writes+=row.delivered.length;dropped+=row.dropped.length;}
	const darkOf=tile=>{
		const key=tile==='A'?'a':'b';let best=0,run=0;
		for(let i=0;i<BEATS*2;i++){
			const frame=scans[i%BEATS]?.[key];
			if(frame===undefined)break;
			if(frame===0){run++;if(run>best)best=run;if(run>=BEATS)break;}else run=0;
		}
		return Math.min(best,BEATS);
	};
	return {scans,lit,writes,dropped,dark:Math.max(darkOf('A'),darkOf('B'))};
}
// Full certification against the real local scan. The last beat may never repair a
// swallowed write inside the same loop, even if the bit happens to end aligned.
export function evaluate(reception){
	const checks=[];
	const add=(name,ok,detail)=>checks.push({name,ok,detail});
	const film=reception.film;
	add('loop seal',inspectFilm(film)===null,inspectFilm(film)??'seal valid');
	add('mounted initial bits',reception.initialMatch,`mounted A=${reception.correctInitial.A}, B=${reception.correctInitial.B}; film needs A=${film.initial.A}, B=${film.initial.B}`);
	add('all eight beats executed',reception.beatsExecuted===BEATS,`${reception.beatsExecuted}/8 beats`);
	const m=measurements(reception.history);
	add('no swallowed write',m.dropped===0,`${m.dropped} dropped write${m.dropped===1?'':'s'}`);
	add('real-scan lit counts',m.lit.A===film.source.lit.A&&m.lit.B===film.source.lit.B,`scanned A=${m.lit.A}/${film.source.lit.A}, B=${m.lit.B}/${film.source.lit.B}`);
	add('real-scan dark run',m.dark===film.metrics.dark,`scanned longest dark run ${m.dark}, declared ${film.metrics.dark}`);
	add('real-scan write count',m.writes===film.metrics.writes,`delivered ${m.writes}, declared ${film.metrics.writes}`);
	const sameBits=(a,b)=>a.a===b.a&&a.b===b.b;
	add('scanned frames match the film word by word',m.scans.length===BEATS&&m.scans.every((scan,beat)=>sameBits(scan,film.frames[beat])),'every scanned beat compared with the issued frames');
	// Cyclic close-out: after beat 7 the held bits must equal the mounted initial bits.
	const held=reception.bits;
	add('cyclic 7 to 0 close-out',held.A===film.initial.A&&held.B===film.initial.B,`held A=${held.A}, B=${held.B}; initial A=${film.initial.A}, B=${film.initial.B}`);
	add('bound block addresses',film.writes.every(write=>write.address===film.source.addresses[write.tile]),'each write targets its physical block address');
	return {accepted:checks.every(check=>check.ok),checks,measurements:m};
}
// A dropped write whose later frames recovered the same bit (the schedule switched the
// bit back) versus one still visibly misaligned at the end.
export function dropKind(reception){
	const kinds=[];
	for(const row of reception.history){
		for(const write of row.dropped){
			const filmNow=filmBitAt(reception.film,write.tile,row.beat);
			const heldNow=row.bits[write.tile];
			// A later scheduled write can drive the local bit back to the film. The
			// swallowed write stays on the record either way; this only describes whether
			// the visible screen recovered before the loop ended.
			const laterRows=reception.history.slice(row.beat+1);
			const realigned=laterRows.some(later=>later.bits[write.tile]===filmBitAt(reception.film,write.tile,later.beat));
			kinds.push({
				beat:row.beat,tile:write.tile,
				atDrop:filmNow===heldNow?'held bit already matches film':'still visibly misaligned',
				status:realigned?'dropped but realigned on screen':'misaligned through loop end'
			});
		}
	}
	return kinds;
}
function filmBitAt(film,tile,beat){return (film.words[tile]>>beat)&1;}
export function saveHandoff(reception){
	const doc={
		version,runId:reception.runId,filmChecksum:reception.filmChecksum,
		film:structuredClone(reception.film),bits:{...reception.bits},correctInitial:{...reception.correctInitial},
		initialMatch:reception.initialMatch,beatsExecuted:reception.beatsExecuted,
		history:structuredClone(reception.history),finished:reception.finished
	};
	return {...doc,checksum:checksum(doc)};
}
// Reopen a mid-reception handoff. Every executed beat is re-derived from the film and
// the mounted bits; any altered history, swapped loop film or mixed progress is refused.
export function openHandoff(entry,{expectRunId=null}={}){
	if(!entry||entry.version!==version)throw new Error('Choose a valid screen handoff.');
	const {checksum:stamp,...data}=entry;
	if(stamp!==checksum(data))throw new Error('The handoff seal does not match its contents.');
	if(expectRunId&&data.runId!==expectRunId)throw new Error('This handoff belongs to a different reception and cannot be mixed in.');
	const filmError=inspectFilm(data.film);
	if(filmError)throw new Error('Handoff film is no longer valid: '+filmError);
	if(data.filmChecksum!==data.film.checksum)throw new Error('The handoff loop film was swapped.');
	if(!Number.isInteger(data.beatsExecuted)||data.beatsExecuted<0||data.beatsExecuted>BEATS||!Array.isArray(data.history)||data.history.length!==data.beatsExecuted)throw new Error('The handoff beat history is corrupt.');
	// Rebuild the reception from scratch using only the mounted initial bits and the
	// recorded drop switches, then compare every scanned frame with the stored history.
	const rebuilt=beginReception(data.film,{preset:data.correctInitial,runId:data.runId});
	for(const row of data.history){
		const dropTiles=row.dropped.map(write=>write.tile);
		const before=structuredClone(rebuilt.bits);
		stepReception(rebuilt,dropTiles);
		const made=rebuilt.history.at(-1);
		if(made.beat!==row.beat)throw new Error('Handoff beat ordering was altered.');
		if(JSON.stringify(made.writes)!==JSON.stringify(row.writes)||JSON.stringify(made.dropped)!==JSON.stringify(row.dropped)||JSON.stringify(made.delivered)!==JSON.stringify(row.delivered))throw new Error('A handoff write record was altered.');
		if(JSON.stringify(made.scanned)!==JSON.stringify(row.scanned)||JSON.stringify(made.bits)!==JSON.stringify(row.bits))throw new Error('A handoff scanned frame was altered.');
		if(JSON.stringify(before)!==JSON.stringify(row.beat===0?data.correctInitial:data.history[row.beat-1].bits))throw new Error('Handoff physical bits do not replay continuously.');
	}
	if(rebuilt.finished!==data.finished)throw new Error('Handoff finish state was altered.');
	return rebuilt;
}

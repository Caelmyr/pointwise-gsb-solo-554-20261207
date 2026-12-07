// Grayscale loop film issuance. A film is bound to the physical block addresses of the
// source bench, to the device initial bits (the beat-7 frames), to the eight per-beat
// write instructions and to the hard lines it was issued under.
import { checksum,pack,reopen } from './archive.mjs';
import { address,dot } from './stock.mjs';
import { BEATS,longestDark,pairLegal,popcount,solve,transitions } from './pattern.mjs';
const version='Tile Relay Loop/1';
function physicalSourceFromState(state,origin){
	const {layout}=state.memory;
	const litA=state.memory.ram.A[dot('A')];
	const litB=state.memory.ram.B[dot('B')];
	if(!Number.isInteger(litA)||!Number.isInteger(litB)||litA<0||litA>8||litB<0||litB>8)throw new RangeError('Physical RAM does not hold a valid 0-8 lit count.');
	return {
		origin,layout,
		addresses:{A:address(layout,'A'),B:address(layout,'B')},
		offsets:{A:dot('A'),B:dot('B')},
		lit:{A:litA,B:litB},
		bench:pack(state)
	};
}
// The live page source: whatever is currently in physical RAM, published or not.
export function liveSource(state){return physicalSourceFromState(state,'live');}
// An original bench archive ("Save bench") is replayed to its last stroke; the physical
// RAM values of that replay, not the CPU view, are the lit counts.
export function archiveSource(entry){
	const reopened=reopen(entry); // rejects forged rows and unknown layouts
	return physicalSourceFromState(reopened,'bench-archive');
}
function writesFor(wordA,wordB,source){
	const words={A:wordA,B:wordB};
	const writes=[];
	// The device starts holding the beat-7 frame. A write at beat k installs frame k,
	// comparing it with frame k-1 (frame 7 when k is 0); a differing seam therefore
	// becomes a beat-0 write, which still obeys the at-most-one-write-per-beat rule.
	for(let beat=0;beat<BEATS;beat++){
		const previous=beat===0?7:beat-1;
		for(const tile of ['A','B']){
			if(((words[tile]>>previous)&1)!==((words[tile]>>beat)&1)){
				writes.push({beat,tile,address:source.addresses[tile],offset:source.offsets[tile],bit:(words[tile]>>beat)&1});
			}
		}
	}
	return writes;
}
function buildDocument(source,limits,choice){
	const {wordA,wordB}=choice;
	const initial={A:(wordA>>7)&1,B:(wordB>>7)&1};
	const frames=Array.from({length:BEATS},(_,beat)=>({a:(wordA>>beat)&1,b:(wordB>>beat)&1}));
	const doc={
		version,
		issuedAt:new Date(0).toISOString(),
		source:{origin:source.origin,layout:source.layout,addresses:structuredClone(source.addresses),offsets:structuredClone(source.offsets),lit:structuredClone(source.lit),bench:structuredClone(source.bench)},
		limits:structuredClone(limits),
		metrics:{writes:transitions(wordA)+transitions(wordB),dark:Math.max(longestDark(wordA),longestDark(wordB))},
		words:{A:wordA,B:wordB},
		initial,frames,writes:writesFor(wordA,wordB,source)
	};
	doc.issuedAt=new Date().toISOString();
	return doc;
}
export function issueFilm(source,limits){
	const result=solve(source.lit.A,source.lit.B,limits);
	if(!result.feasible)return {issued:false,reason:'No legal film satisfies these hard lines.',frontier:result.front};
	const chosen=result.chosen;
	const film=sealFilm(buildDocument(source,limits,chosen));
	const error=inspectFilm(film,{source,limits});
	if(error)throw new Error('Issued film failed its own inspection: '+error);
	return {issued:true,film,frontier:result.front,chosen};
}
// Independent structural + physical inspection. Returns an error string, or null when
// the film is a self-consistent, sealed, compliant loop.
export function inspectFilm(film,expect={}){
	if(!film||typeof film!=='object')return 'The loop file is not an object.';
	if(film.version!==version)return 'Unknown loop file version.';
	const {checksum:stamp,...data}=film;
	if(typeof stamp!=='string'||stamp!==checksum(data))return 'The loop seal does not match its contents.';
	const {source,limits,words,frames,writes,initial,metrics}=film;
	if(!source||!limits||!words||!Array.isArray(frames)||!Array.isArray(writes)||!initial||!metrics)return 'The loop file is missing required sections.';
	if(!Number.isInteger(limits.maxWrites)||!Number.isInteger(limits.maxDark)||limits.maxWrites<0||limits.maxDark<0||limits.maxDark>BEATS)return 'The stored hard lines are not valid 0-8 limits.';
	if(expect.source&&checksum(expect.source.bench)!==checksum(source.bench))return 'The film is bound to a different source bench.';
	if(expect.limits&&JSON.stringify(expect.limits)!==JSON.stringify(limits))return 'The hard lines no longer match this issuance.';
	for(const tile of ['A','B']){
		const word=words[tile];
		if(!Number.isInteger(word)||word<0||word>255)return `Tile ${tile} does not carry an 8-beat word.`;
		const scanned=frames.map(frame=>frame[tile.toLowerCase()]);
		if(scanned.length!==BEATS||scanned.some((bit,beat)=>bit!==((word>>beat)&1)))return `Tile ${tile} frames disagree with its declared word.`;
		if(initial[tile]!==((word>>7)&1))return `Tile ${tile} initial bit is not its beat-7 frame.`;
		const lit=popcount(word);
		if(lit!==source.lit[tile])return `Tile ${tile} scans ${lit} white frames, but the physical source has ${source.lit[tile]}.`;
	}
	// Replay the embedded original bench archive and require identical physical values.
	let replayed;
	try{replayed=reopen(source.bench);}catch(error){return 'Embedded bench cannot be replayed: '+error.message;}
	if(replayed.memory.layout!==source.layout)return 'The embedded bench layout was altered.';
	for(const tile of ['A','B']){
		if(address(source.layout,tile)!==source.addresses[tile])return `Tile ${tile} is not bound to its real block address.`;
		if(replayed.memory.ram[tile][source.offsets[tile]]!==source.lit[tile])return `Tile ${tile} physical replay does not reproduce the lit count.`;
	}
	// Recompute the write schedule and every metric from the declared words.
	const expected=writesFor(words.A,words.B,source);
	if(JSON.stringify(expected)!==JSON.stringify(writes))return 'The write schedule does not follow the bit transitions.';
	if(writes.some((write,index)=>index&&write.beat<writes[index-1].beat))return 'Write beats must be ordered.';
	const perBeat=new Map();
	for(const write of writes){
		if(perBeat.has(write.beat))return 'Two blocks would be written on the same beat.';
		perBeat.set(write.beat,write);
	}
	if(!pairLegal(words.A,words.B))return 'The 7 to 0 seam needs two simultaneous writes.';
	const realWrites=transitions(words.A)+transitions(words.B);
	const realDark=Math.max(longestDark(words.A),longestDark(words.B));
	if(metrics.writes!==realWrites||metrics.dark!==realDark)return 'The declared metrics do not match the frames.';
	if(realWrites>limits.maxWrites)return 'The film exceeds the total-write hard line.';
	if(realDark>limits.maxDark)return 'The film exceeds the longest-dark-run hard line.';
	// The film must itself be non-dominated among every legal pair for these sources.
	const optimum=solve(source.lit.A,source.lit.B,limits);
	if(!optimum.front.some(point=>point.writes===realWrites&&point.dark===realDark))return 'The film is dominated and is no longer eligible.';
	// Beat words must match frame arrays bit-for-bit (already checked) and beat frames are 0/1.
	if(frames.some(frame=>!Number.isInteger(frame.a)||!Number.isInteger(frame.b)||frame.a<0||frame.a>1||frame.b<0||frame.b>1))return 'Frames must carry binary bits only.';
	return null;
}
export function sealFilm(film){
	const {checksum:_drop,...data}=film;
	return {...structuredClone(data),checksum:checksum(data)};
}
// Open a loop file on either page: structural replay plus source/line re-certification.
export function openFilm(entry,expect={}){
	const error=inspectFilm(entry,expect);
	if(error)throw new Error(error);
	return structuredClone(entry);
}
export function beatScans(film){return film.frames.map(frame=>({a:frame.a,b:frame.b}));}

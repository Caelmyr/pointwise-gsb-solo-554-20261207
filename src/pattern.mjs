// Eight-beat black/white loop planning.
// A word is an 8-bit pattern, bit k is the lit bit scanned at beat k (beat 0 is LSB).
// The device value before the first frame equals the beat-7 frame, so runs of dark
// frames are measured cyclically: dark at beats 7 and 0 is one continuous extinction.
export const BEATS=8;
export const FRAME_MS=80;
export function popcount(word){let n=0;for(let i=0;i<BEATS;i++)if((word>>i)&1)n++;return n;}
export function bit(word,beat){return (word>>beat)&1;}
export function beatBits(word){return Array.from({length:BEATS},(_,beat)=>bit(word,beat));}
// Number of real bus writes for a loop of this word: a write happens exactly when the
// scanned bit changes between consecutive frames, including the 7 -> 0 seam.
export function transitions(word){let n=0;for(let i=0;i<BEATS;i++)if(bit(word,i)!==bit(word,(i+1)%BEATS))n++;return n;}
// Longest continuous dark run, with the 7/0 ends merged into one cyclic run.
export function longestDark(word){
	let best=0,run=0;
	for(let i=0;i<BEATS*2;i++){
		if(bit(word,i%BEATS)===0){run++;if(run>best)best=run;if(run>=BEATS)break;}else run=0;
	}
	return Math.min(best,BEATS);
}
export function wordsWithLit(lit){
	if(!Number.isInteger(lit)||lit<0||lit>8)throw new RangeError('Lit count must be an integer from 0 to 8.');
	const words=[];
	for(let word=0;word<256;word++)if(popcount(word)===lit)words.push(word);
	return words;
}
// A candidate pair is legal only when the two dots never need a write on the same beat,
// including the cyclic 7 -> 0 seam: the beat-0 write installs frame 0 over the held
// beat-7 frame, so a seam change appears as a beat-0 write.
export function pairLegal(wordA,wordB){
	for(let beat=0;beat<BEATS;beat++){
		const previous=beat===0?7:beat-1;
		const aChanges=bit(wordA,previous)!==bit(wordA,beat);
		const bChanges=bit(wordB,previous)!==bit(wordB,beat);
		if(aChanges&&bChanges)return false;
	}
	return true;
}
function cost(wordA,wordB){return {writes:transitions(wordA)+transitions(wordB),dark:Math.max(longestDark(wordA),longestDark(wordB))};}
function dominated(point,front){
	return front.some(other=>other.writes<=point.writes&&other.dark<=point.dark&&(other.writes<point.writes||other.dark<point.dark));
}
// Enumerate every legal pair matching the two physical lit counts, then keep the
// non-dominated operating points under the hard lines. Selection is automatic; the
// primary objective is total writes, the tie breaker is the longest dark run, then a
// deterministic word ordering. The chosen film is therefore itself non-dominated.
export function solve(litA,litB,limits){
	const maxWrites=limits?.maxWrites,maxDark=limits?.maxDark;
	if(!Number.isInteger(maxWrites)||!Number.isInteger(maxDark)||maxWrites<0||maxDark<0||maxDark>BEATS)throw new RangeError('Hard lines must be non-negative integers, with the dark-run line at most 8.');
	const all=[];
	for(const wordA of wordsWithLit(litA)){
		for(const wordB of wordsWithLit(litB)){
			if(!pairLegal(wordA,wordB))continue;
			const metrics=cost(wordA,wordB);
			if(metrics.writes>maxWrites||metrics.dark>maxDark)continue;
			all.push({wordA,wordB,...metrics});
		}
	}
	const front=all.filter(point=>!dominated(point,all));
	front.sort((x,y)=>x.writes-y.writes||x.dark-y.dark||x.wordA-y.wordA||x.wordB-y.wordB);
	// Collapse distinct words that share the same operating point to one metric entry.
	const metricsFront=[];
	for(const point of front){
		if(!metricsFront.some(other=>other.writes===point.writes&&other.dark===point.dark)){
			metricsFront.push({writes:point.writes,dark:point.dark});
		}
	}
	return {feasible:all.length>0,front:metricsFront,chosen:front[0]??null};
}

import { archiveSource,inspectFilm,issueFilm,liveSource,openFilm } from './loop-film.mjs';
import { FRAME_MS } from './pattern.mjs';
import { encodeStrip } from './strip.mjs';
const at=id=>document.getElementById(id);
// The loop player reads the same live bench state as the paint page through this hook;
// ui.mjs installs its current state here whenever it changes.
export const loopHooks={state:null,archive:null,archiveName:''};
let film=null,frontierText='',beat=0,timer=null;
function limits(){return {maxWrites:Number(at('loop-max-writes').value),maxDark:Number(at('loop-max-dark').value)};}
function currentSource(){
	return at('loop-source').value==='live'?liveSource(loopHooks.state):loopHooks.archive;
}
function download(name,bytes,type){
	const link=document.createElement('a');link.download=name;
	link.href=URL.createObjectURL(new Blob([bytes],{type}));
	link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
function describeSource(source){
	return `${source.origin==='live'?'Live RAM':'Replayed bench'} · layout ${source.layout} · block A@${source.addresses.A}[${source.offsets.A}] B@${source.addresses.B}[${source.offsets.B}] · lit A=${source.lit.A} B=${source.lit.B}`;
}
function drawDots(canvas,frame,currentBeat){
	const c=canvas.getContext('2d');
	c.fillStyle='#241a22';c.fillRect(0,0,canvas.width,canvas.height);
	c.fillStyle='#f0ddd5';c.font='14px system-ui';
	c.fillText(`Beat ${currentBeat} of 8 · 80 ms each`,14,22);
	for(const [i,tile] of ['A','B'].entries()){
		const on=frame[tile.toLowerCase()]===1;
		const x=40+i*140,y=40,size=40;
		c.fillStyle=on?'#ffffff':'#000000';c.fillRect(x,y,size,size);
		c.strokeStyle='#b48579';c.strokeRect(x,y,size,size);
		c.fillStyle='#f0ddd5';c.font='15px system-ui';
		c.fillText(`Tile ${tile} · ${on?'white 1':'black 0'}`,x,y+size+20);
	}
}
function renderBeats(targetId,frames,currentBeat,drops=new Set()){
	const row=at(targetId);row.replaceChildren();
	frames.forEach((frame,index)=>{
		const cell=document.createElement('div');
		cell.className='beat-cell'+(index===currentBeat?' now':'')+(frame.a===0&&frame.b===0?' dark':'')+(drops.has(index)?' drop':'');
		cell.innerHTML=`<b>Beat ${index}</b>A ${frame.a} · B ${frame.b}`;
		row.append(cell);
	});
}
function stopTimer(){if(timer){clearInterval(timer);timer=null;}}
function showBeat(index){
	if(!film)return;
	beat=((index%8)+8)%8;
	at('loop-beat-input').value=String(beat);
	drawDots(at('loop-canvas'),film.frames[beat],beat);
	renderBeats('loop-beats',film.frames,beat);
}
function recertify(){
	if(!film)return;
	const error=inspectFilm(film,{limits:limits()});
	at('loop-film').innerHTML=`In-use film · writes <b>${film.metrics.writes}</b> · longest dark run <b>${film.metrics.dark}</b> · lit A=${film.source.lit.A} B=${film.source.lit.B}`+
		(eligibilityError?`<span class="badge bad">not eligible now: ${eligibilityError}</span>`:`<span class="badge good">eligible under current lines</span>`);
}
function render(){
	if(!loopHooks.state)return; // the paint page installs the live bench on first render
	const source=currentSource();
	if(!source){at('loop-source-info').value='';at('loop-status').value='Open a bench replay file to use the archive source.';return;}
	at('loop-source-info').value=describeSource(source);
	at('loop-open').disabled=at('loop-source').value!=='archive';
	if(film){
		recertify();
		showBeat(beat);
	}
}
at('loop-source').onchange=()=>{
	if(at('loop-source').value==='archive'&&!loopHooks.archive){at('loop-status').value='Open a bench replay file first.';}
	render();
};
at('loop-open').onchange=async event=>{
	try{
		const file=event.target.files[0];
		const entry=JSON.parse(await file.text());
		loopHooks.archive=archiveSource(entry);
		loopHooks.archiveName=file.name;
		at('loop-source').value='archive';
		at('loop-status').value=`Replayed ${file.name}: ${describeSource(loopHooks.archive)}`;
		render();
	}catch(error){at('loop-status').value='Cannot use this replay: '+error.message;}
	event.target.value='';
};
at('loop-issue').onclick=()=>{
	try{
		const source=currentSource();
		if(!source){at('loop-status').value='No valid source: mount the bench or open a replay file.';return;}
		const result=issueFilm(source,limits());
		if(!result.issued){at('loop-status').value=`No film issued: ${result.reason} The previous film, if any, stays viewable but is not recertified.`;return;}
		film=openFilm(result.film);
		frontierText=result.frontier.map(point=>`writes ${point.writes}/dark ${point.dark}`).join(' · ');
		beat=0;stopTimer();
		at('loop-status').value=`Film issued automatically. Chosen point: ${film.metrics.writes} writes, longest dark run ${film.metrics.dark}. It is non-dominated among every legal 8-beat pair.`;
		at('loop-frontier').textContent=`Non-dominated operating points: ${frontierText}`;
		render();
	}catch(error){at('loop-status').value=error.message;}
};
at('loop-play').onclick=()=>{
	if(!film){at('loop-status').value='Issue a film first.';return;}
	stopTimer();
	timer=setInterval(()=>showBeat(beat+1),FRAME_MS);
};
at('loop-pause').onclick=stopTimer;
at('loop-next').onclick=()=>{stopTimer();showBeat(beat+1);};
at('loop-prev').onclick=()=>{stopTimer();showBeat(beat-1);};
at('loop-beat-input').onchange=()=>{stopTimer();showBeat(Math.max(0,Math.min(7,Number(at('loop-beat-input').value)||0)));};
at('loop-max-writes').onchange=at('loop-max-dark').onchange=()=>{recertify();};
at('loop-strip').onclick=()=>{
	if(!film){at('loop-status').value='Issue a film first.';return;}
	download('loop-strip.png',encodeStrip(film.frames),'image/png');
};
at('loop-download').onclick=()=>{
	if(!film){at('loop-status').value='Issue a film first.';return;}
	download('tile-loop.json',JSON.stringify(film,null,2),'application/json');
};
export function refreshLoop(){render();}

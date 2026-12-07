import { openFilm } from './loop-film.mjs';
import { FRAME_MS } from './pattern.mjs';
import { beginReception,evaluate,openHandoff,saveHandoff,stepReception,measurements,dropKind } from './receiver-engine.mjs';
import { encodeStrip } from './strip.mjs';
const at=id=>document.getElementById(id);
let film=null,reception=null,timer=null,lastCleanScans=null,lastCleanLabel='';
function setStatus(target,message,bad=false){target.value=message;target.style.color=bad?'#843421':'';}
function download(name,bytes,type){
	const link=document.createElement('a');link.download=name;
	link.href=URL.createObjectURL(new Blob([bytes],{type}));
	link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
function drawDots(canvas,frame,beat){
	const c=canvas.getContext('2d');
	c.fillStyle='#241a22';c.fillRect(0,0,canvas.width,canvas.height);
	c.fillStyle='#f0ddd5';c.font='14px system-ui';
	c.fillText(reception?`Executed ${reception.beatsExecuted}/8 beats · next beat ${beat}`:'Independent screen',14,22);
	for(const [i,tile] of ['A','B'].entries()){
		const on=frame[tile.toLowerCase()]===1;
		const x=40+i*140,y=40,size=40;
		c.fillStyle=on?'#ffffff':'#000000';c.fillRect(x,y,size,size);
		c.strokeStyle='#b48579';c.strokeRect(x,y,size,size);
		c.fillStyle='#f0ddd5';c.font='15px system-ui';
		c.fillText(`Tile ${tile} · ${on?'white 1':'black 0'}`,x,y+size+20);
	}
}
function renderRunLog(){
	const tbody=at('run-log');tbody.replaceChildren();
	for(const row of reception.history){
		const tr=document.createElement('tr');
		const planned=row.writes.map(w=>`${w.tile}@${w.address}[${w.offset}] := ${w.bit}`).join(' · ')||'—';
		const dropped=row.dropped.map(w=>`${w.tile} swallowed`).join(' · ')||'—';
		tr.append(...[row.beat,planned,dropped,`${row.bits.A} / ${row.bits.B}`,`${row.scanned.a} / ${row.scanned.b}`].map(v=>Object.assign(document.createElement('td'),{textContent:String(v)})));
		if(row.dropped.length)tr.style.color='#843421';
		tbody.append(tr);
	}
}
function render(){
	if(!reception)return;
	const beat=reception.beatsExecuted;
	const frame=beat===0?film.initial:reception.history.at(-1).scanned;
	const drops=new Set(reception.history.filter(row=>row.dropped.length).map(row=>row.beat));
	drawDots(at('screen-canvas'),frame,beat);
	const cells=Array.from({length:8},(_,index)=>{
		if(index<beat)return reception.history[index].scanned;
		if(index===beat)return {a:reception.bits.A,b:reception.bits.B};
		return film.frames[index];
	});
	const row=at('screen-beats');row.replaceChildren();
	cells.forEach((f,index)=>{
		const cell=document.createElement('div');
		cell.className='beat-cell'+(index===beat?' now':'')+(drops.has(index)?' drop':'')+(f.a===0&&f.b===0?' dark':'');
		cell.innerHTML=`<b>Beat ${index}</b>A ${f.a} · B ${f.b}`;
		row.append(cell);
	});
	renderRunLog();
	const m=measurements(reception.history);
	at('run-meta').textContent=`Held A=${reception.bits.A} B=${reception.bits.B} · delivered writes ${m.writes} · dropped ${m.dropped} · longest dark run so far ${m.dark} · lit A=${m.lit.A} B=${m.lit.B}`;
	at('step-btn').disabled=reception.finished;
	at('certify-btn').disabled=!reception.finished;
	at('compare-box').hidden=!reception.history.some(row=>row.dropped.length);
}
function mountFilm(){
	try{
		const preset=at('mount-mode').value==='manual'?{A:Number(at('mount-a').value),B:Number(at('mount-b').value)}:null;
		reception=beginReception(film,{preset});
		timer=null;
		at('run-box').hidden=false;at('compare-box').hidden=true;
		setStatus(at('run-status'),reception.initialMatch?'Mounted with the film frame-7 bits; a clean cycle can be certified.':'Mounted with different bits: teaching runs are allowed but this loop cannot be signed.',!reception.initialMatch);
		at('cert-status').value='';at('cert-list').replaceChildren();
		render();
	}catch(error){setStatus(at('run-status'),error.message,true);}
}
at('film-open').onchange=async event=>{
	try{
		film=openFilm(JSON.parse(await event.target.files[0].text()));
		reception=null;
		at('mount-box').hidden=false;at('run-box').hidden=true;
		at('film-info').textContent=`Layout ${film.source.layout} · A@${film.source.addresses.A}[${film.source.offsets.A}] lit ${film.source.lit.A} · B@${film.source.addresses.B}[${film.source.offsets.B}] lit ${film.source.lit.B} · initial A=${film.initial.A} B=${film.initial.B} · hard lines writes ≤ ${film.limits.maxWrites}, dark ≤ ${film.limits.maxDark} · ${film.writes.length} scheduled writes`;
		setStatus(at('load-status'),'Loop film loaded and re-validated from its embedded bench replay.');
	}catch(error){setStatus(at('load-status'),error.message,true);}
	event.target.value='';
};
at('handoff-open').onchange=async event=>{
	try{
		const entry=JSON.parse(await event.target.files[0].text());
		reception=openHandoff(entry);
		film=reception.film;
		at('mount-box').hidden=true;at('run-box').hidden=false;
		setStatus(at('load-status'),`Handoff reopened at beat ${reception.beatsExecuted}/8 from the replayed physical bits. Run id ${reception.runId}.`);
		render();
	}catch(error){setStatus(at('load-status'),error.message,true);}
	event.target.value='';
};
at('mount-mode').onchange=()=>{
	const manual=at('mount-mode').value==='manual';
	at('mount-a').disabled=!manual;at('mount-b').disabled=!manual;
};
at('mount-btn').onclick=mountFilm;
at('reload-btn').onclick=()=>{stopTimer();mountFilm();};
function stopTimer(){if(timer){clearInterval(timer);timer=null;}}
at('step-btn').onclick=()=>{
	if(!reception||reception.finished)return;
	// Snapshot the previous clean scans for pixel comparison teaching.
	if(reception.history.every(row=>row.dropped.length===0)){
		lastCleanScans=reception.history.map(row=>structuredClone(row.scanned));
		lastCleanLabel='last clean run';
	}
	const chosen=at('drop-tile').value;
	const nextBeat=reception.beatsExecuted;
	const planned=reception.film.writes.filter(write=>write.beat===nextBeat);
	const drop=chosen&&planned.some(write=>write.tile===chosen)?[chosen]:[];
	if(chosen&&!drop.length)setStatus(at('run-status'),`The switch was set to swallow tile ${chosen}, but no ${chosen} write is scheduled on beat ${nextBeat}; the beat executes normally.`);
	try{
		stepReception(reception,drop);
		at('drop-tile').value='';
		if(drop.length||!chosen)setStatus(at('run-status'),drop.length?`Beat ${reception.beatsExecuted-1}: the ${drop[0]} write was swallowed; the local bit held and the real frame was scanned.`:`Beat ${reception.beatsExecuted-1} executed from the held physical bit.`);
		render();
		if(reception.finished){
			stopTimer();
			const kinds=dropKind(reception);
			if(kinds.length)setStatus(at('run-status'),'Loop finished. Drop report: '+kinds.map(k=>`beat ${k.beat} ${k.tile} (${k.status})`).join('; '),true);
		}
	}catch(error){setStatus(at('run-status'),error.message,true);}
};
at('play-btn').onclick=()=>{
	if(!reception)return;
	stopTimer();
	timer=setInterval(()=>{
		if(reception.finished){stopTimer();return;}
		at('step-btn').click();
	},FRAME_MS);
};
at('certify-btn').onclick=()=>{
	const verdict=evaluate(reception);
	at('cert-status').value=verdict.accepted?'CERTIFIED: the real local scan reproduces every declared frame, metric and the cyclic close-out.':'REFUSED: this loop cannot be signed.';
	at('cert-status').style.color=verdict.accepted?'#2f6039':'#843421';
	const list=at('cert-list');list.replaceChildren();
	for(const check of verdict.checks){
		const li=document.createElement('li');
		li.className=check.ok?'ok':'bad';
		li.textContent=`${check.ok?'✓':'✗'} ${check.name} — ${check.detail}`;
		list.append(li);
	}
};
at('save-handoff-btn').onclick=()=>{
	if(!reception)return;
	download('screen-handoff.json',JSON.stringify(saveHandoff(reception),null,2),'application/json');
};
at('scan-strip-btn').onclick=()=>{
	if(!reception||!reception.history.length)return;
	const scans=measurements(reception.history).scans;
	while(scans.length<8)scans.push({a:reception.bits.A,b:reception.bits.B});
	download('real-scan-strip.png',encodeStrip(scans.slice(0,8)),'image/png');
};
at('compare-btn').onclick=()=>{
	const beatIndex=Number(at('compare-beat').value);
	if(!reception||!reception.history[beatIndex]){setStatus(at('compare-status'),'That beat has not executed yet.',true);return;}
	const current=reception.history[beatIndex].scanned;
	const clean=lastCleanScans?.[beatIndex]??film.frames[beatIndex];
	const c=at('compare-canvas').getContext('2d');
	c.fillStyle='#241a22';c.fillRect(0,0,at('compare-canvas').width,at('compare-canvas').height);
	c.fillStyle='#f0ddd5';c.font='14px system-ui';
	c.fillText(`${lastCleanLabel||'film'} beat ${beatIndex}`,14,20);c.fillText(`current real scan beat ${beatIndex}`,170,20);
	const drawFrame=(x,frame)=>{for(let col=0;col<16;col++){const level=(col<8?frame.a:frame.b)*255;c.fillStyle=`rgb(${level},${level},${level})`;c.fillRect(x+col*9,28,9,24);}};
	drawFrame(14,clean);drawFrame(170,current);
	const differing=JSON.stringify(clean)!==JSON.stringify(current);
	setStatus(at('compare-status'),differing?`Pixels differ at beat ${beatIndex}: clean A=${clean.a} B=${clean.b} vs scanned A=${current.a} B=${current.b}.`:`Pixels match at beat ${beatIndex} (the screen had realigned).`,false);
};

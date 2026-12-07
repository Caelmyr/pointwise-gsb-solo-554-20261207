// Pure 128x8 RGB PNG encoder for the grayscale loop strip.
// Each of the 8 beats is a 16x8 frame: left 8 columns are tile A, right 8 are tile B.
// Black is RGB 0,0,0 and white is RGB 255,255,255. No platform APIs are used so the
// same encoder runs in the browser and under node --test.
export const STRIP_WIDTH=128;
export const STRIP_HEIGHT=8;
export const FRAME_WIDTH=16;
const CRC_TABLE=(()=>{const table=new Int32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;table[n]=c;}return table;})();
function crc32(bytes){let c=0xffffffff;for(const b of bytes)c=CRC_TABLE[(c^b)&0xff]^(c>>>8);return (c^0xffffffff)>>>0;}
function adler32(bytes){let a=1,b=0;for(const x of bytes){a=(a+x)%65521;b=(b+a)%65521;}return ((b<<16)|a)>>>0;}
function u32be(value,view,offset){view.setUint32(offset,value);}
function chunk(type,data){
	const out=new Uint8Array(12+data.length);const view=new DataView(out.buffer);
	u32be(data.length,view,0);
	for(let i=0;i<4;i++)out[4+i]=type.charCodeAt(i);
	out.set(data,8);
	u32be(crc32(out.subarray(4,8+data.length)),view,8+data.length);
	return out;
}
// zlib (RFC 1950) wrapping raw DEFLATE stored blocks, so no compression library is needed.
function zlibStored(raw){
	const pieces=[Uint8Array.of(0x78,0x01)];
	let offset=0;
	while(offset<raw.length){
		const size=Math.min(65535,raw.length-offset);
		const head=new Uint8Array(5);
		head[0]=offset+size===raw.length?1:0;
		head[1]=size&255;head[2]=size>>8;
		const nlen=size^0xffff;
		head[3]=nlen&255;head[4]=nlen>>8;
		pieces.push(head,raw.subarray(offset,offset+size));
		offset+=size;
	}
	const tail=new Uint8Array(4);new DataView(tail.buffer).setUint32(0,adler32(raw));
	pieces.push(tail);
	const total=pieces.reduce((sum,p)=>sum+p.length,0);
	const out=new Uint8Array(total);
	let at=0;for(const p of pieces){out.set(p,at);at+=p.length;}
	return out;
}
// beats: array of 8 {a:0|1,b:0|1} scan results, beat 0 first.
export function encodeStrip(beats){
	if(!Array.isArray(beats)||beats.length!==8)throw new RangeError('A strip needs exactly eight scanned beats.');
	const stride=1+STRIP_WIDTH*3;
	const raw=new Uint8Array(STRIP_HEIGHT*stride);
	for(let row=0;row<STRIP_HEIGHT;row++){
		const base=row*stride;
		raw[base]=0; // filter type 0 (none)
		for(let beat=0;beat<8;beat++){
			const frame=beats[beat];
			if(!frame||!Number.isInteger(frame.a)||!Number.isInteger(frame.b)||frame.a<0||frame.a>1||frame.b<0||frame.b>1)throw new RangeError('Every scanned bit must be 0 or 1.');
			for(let col=0;col<FRAME_WIDTH;col++){
				const level=(col<8?frame.a:frame.b)*255;
				const p=base+1+(beat*FRAME_WIDTH+col)*3;
				raw[p]=level;raw[p+1]=level;raw[p+2]=level;
			}
		}
	}
	const signature=Uint8Array.of(0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a);
	const ihdr=new Uint8Array(13);const ihdrView=new DataView(ihdr.buffer);
	ihdrView.setUint32(0,STRIP_WIDTH);ihdrView.setUint32(4,STRIP_HEIGHT);
	ihdr[8]=8;ihdr[9]=2;ihdr[10]=0;ihdr[11]=0;ihdr[12]=0;
	const parts=[signature,chunk('IHDR',ihdr),chunk('IDAT',zlibStored(raw)),chunk('IEND',new Uint8Array(0))];
	const total=parts.reduce((sum,p)=>sum+p.length,0);
	const png=new Uint8Array(total);
	let at=0;for(const p of parts){png.set(p,at);at+=p.length;}
	return png;
}

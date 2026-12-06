import { visible } from './memory.mjs';
import { tiles } from './stock.mjs';
export function draw(canvas,state,mode){
  const c=canvas.getContext('2d');
  c.fillStyle='#35252f';c.fillRect(0,0,canvas.width,canvas.height);
  c.fillStyle='#f0ddd5';c.font='15px system-ui';c.fillText(mode==='ram'?'Frame in public RAM':'CPU composition',21,27);
  for(const [i,tile] of tiles.entries()){
    const left=25+i*156, block=mode==='ram'?state.memory.ram[tile]:visible(state.memory,tile);
    c.fillStyle='#f0ddd5';c.font='14px system-ui';c.fillText('Tile '+tile,left,55);
    for(const [at,value] of block.entries()){
      const x=left+(at%2)*47,y=64+Math.floor(at/2)*47, level=35+value*27;
      c.fillStyle=`rgb(${level},${level},${level})`;c.fillRect(x,y,45,45);
      c.fillStyle=value>4?'#26232f':'#f0ddd5';c.fillText(value,x+6,y+18);
    }
  }
}

import { actions,move,published } from './journal.mjs';
export function plans(state,maxActions,maxBytes){
  if(!Number.isInteger(maxActions)||!Number.isInteger(maxBytes)||maxActions<1||maxBytes<0||!state.log.length||state.log.some(({action})=>action==='test-B'))return [];
  const used=state.log.slice(1),initial=used.reduce((sum,row)=>sum+row.traffic.length,0);
  const found=[];
  const walk=(position,path,bytes)=>{
    if(bytes>maxBytes)return;
    if(published(position)){if(path.length)found.push({path,actions:path.length,bytes});return;}
    if(path.length+used.length>=maxActions)return;
    for(const action of actions(position).filter(a=>a!=='test-B')){
      const next=move(position,action);
      walk(next,[...path,action],bytes+next.log.at(-1).traffic.length);
    }
  };
  walk(state,[],initial);
  return found;
}

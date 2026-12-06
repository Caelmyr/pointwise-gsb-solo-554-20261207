// Screen hub: verify a bundle of reopenable A-slips / full screen tickets and
// export the combined 接屏 CSV whose rows all carry the same producer seal.
import { verifyDocument, screenCsv } from './screen.mjs';

const at = id => document.getElementById(id);
const verifiedDocs = [];

function download(name,data,type){
  const link=document.createElement('a');link.download=name;
  link.href=type?URL.createObjectURL(new Blob([data],{type})):data;
  link.click();if(type)setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
function showStatus(message, ok){
  const node=at('hub-status');
  node.style.display='block';
  node.className=ok?'doc-ok':'doc-err';
  node.textContent=message;
}
function renderRows(){
  const host=at('ticket-rows');host.replaceChildren();
  for(const doc of verifiedDocs){
    const tr=document.createElement('tr');
    const cells=[
      doc.screen,
      doc.seal.slice(0,12)+'…',
      doc.probes.map(p=>`${p.tile}=${p.value===null?'∅':p.value}(${p.source})`).join('；'),
      doc.verdict.code,
      '通过物理回放 + 封记 + 探值重放',
    ];
    for(const text of cells)tr.append(Object.assign(document.createElement('td'),{textContent:text}));
    host.append(tr);
  }
  at('export-csv').disabled=verifiedDocs.length===0;
}
at('ticket-bundle').addEventListener('change',async event=>{
  verifiedDocs.length=0;
  let failures=0;
  for(const file of event.target.files){
    try{
      const doc=JSON.parse(await file.text());
      const verified=verifyDocument(doc);
      verified.fileName=file.name;
      verifiedDocs.push(verified);
    }catch(error){
      failures+=1;
      const tr=document.createElement('tr');
      tr.append(Object.assign(document.createElement('td'),{textContent:file.name}));
      const td=document.createElement('td');td.colSpan=4;td.textContent=`拒绝：${error.message}`;
      tr.append(td);at('ticket-rows').append(tr);
    }
  }
  renderRows();
  if(verifiedDocs.length){
    showStatus(`已复开并核验 ${verifiedDocs.length} 份独立票/探票${failures?`，${failures} 份被拒绝`:''}。所有记录共用同一生产者封记，可导出合并接屏 CSV。`,failures===0);
  }else{
    showStatus('没有可核验的独立票；篡改过的总线、地方台标或实值不能作为原档继续。',false);
  }
  event.target.value='';
});
at('export-csv').addEventListener('click',()=>{
  if(!verifiedDocs.length)return;
  download('screen-connect.csv',screenCsv(verifiedDocs),'text/csv');
});

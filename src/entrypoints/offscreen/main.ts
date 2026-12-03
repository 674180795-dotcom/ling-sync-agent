import {RENDERER_VERSION} from '../../core/article-document';
import {DraftSchema,type ContentDraft,type MediaRecord} from '../../core/model';
import {db} from '../../core/repository';
import {knowledgePages,knowledgeBlobs} from '../../core/knowledge-cards';

let serial:Promise<unknown>=Promise.resolve();let phase='idle';
async function render(draft:ContentDraft,prefix:string,variant:'cards'|'fragment',separateCover=false){
 phase='reading_media';const database=await db(),urls:Record<string,string>={},host=document.createElement('div');document.body.append(host);
 try{
  const cached=(await database.getAllFromIndex('media','draftId',draft.id)).filter(m=>m.name.startsWith(prefix)).sort((a,b)=>a.name.localeCompare(b.name));if(cached.length)return cached.map(({blob:_blob,draftId:_draft,...ref})=>ref);
  for(const ref of draft.media){if(ref.kind!=='image')continue;const record=await database.get('media',ref.id);if(!record||record.blob.size!==ref.bytes)throw new Error('本地正文图片缺失，未生成卡片');urls[ref.id]=URL.createObjectURL(record.blob);}
  phase='layout';const pages=await knowledgePages(draft,urls,host,separateCover);phase='export';const blobs=await knowledgeBlobs(pages,variant);phase='store';const records:MediaRecord[]=blobs.map((blob,index)=>({id:crypto.randomUUID(),draftId:draft.id,kind:'image',name:prefix+String(index+1).padStart(2,'0')+'.png',mime:'image/png',bytes:blob.size,width:1080,height:Math.round(pages[index]!.getBoundingClientRect().height),blob}));
  const transaction=database.transaction('media','readwrite');for(const record of records)await transaction.store.put(record);await transaction.done;
  return records.map(({blob:_blob,draftId:_draft,...ref})=>ref);
 }finally{Object.values(urls).forEach(url=>URL.revokeObjectURL(url));host.remove();phase='idle';}
}
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
 if(message?.channel==='ling-sync-render-status'&&sender.id===chrome.runtime.id){reply({phase});return false;}
 if(message?.channel!=='ling-sync-render')return false;
 if(sender.id!==chrome.runtime.id||!sender.url?.startsWith(chrome.runtime.getURL(''))||!new RegExp('^ling-'+RENDERER_VERSION+'-[a-f0-9]{64}-$').test(message.prefix)){reply({ok:false,error:'本地排版请求来源无效'});return false;}
 const parsed=DraftSchema.safeParse(message.draft);if(!parsed.success){reply({ok:false,error:'排版内容格式无效'});return false;}
 const pending=serial.then(()=>render(parsed.data,message.prefix,message.variant==='fragment'?'fragment':'cards',message.separateCover===true));serial=pending.catch(()=>undefined);pending.then(media=>reply({ok:true,media}),error=>reply({ok:false,error:error instanceof Error?error.message:'本地排版未完成'}));return true;
});

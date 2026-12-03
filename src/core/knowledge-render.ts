import {withTimeout} from './timeout';
import {db} from './repository';
import {RENDERER_VERSION} from './article-document';
import type {ContentDraft,MediaRef} from './model';
let creating:Promise<void>|undefined;
const requests=new Map<string,Promise<MediaRef[]>>();
export async function knowledgeCacheKey(draft:ContentDraft,variant:'cards'|'fragment'='cards',separateCover=false){const input=JSON.stringify([RENDERER_VERSION,variant,...(separateCover?['separate-cover-v1']:[]),draft.id,draft.revision,draft.title,draft.markdown,draft.tags,draft.cardStyle,draft.media.map(m=>[m.id,m.name,m.kind,m.mime,m.bytes,m.width,m.height])]);return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(input)))].map(n=>n.toString(16).padStart(2,'0')).join('');}
/** One persistent DOM renderer, shared by all queue jobs; no remote service. */
export async function renderKnowledgeImages(draft:ContentDraft,variant:'cards'|'fragment'='cards',separateCover=false):Promise<MediaRef[]> {
 const key=await knowledgeCacheKey(draft,variant,separateCover);const active=requests.get(key);if(active)return active;
 const pending=(async()=>{
  const database=await db(),prefix=`ling-${RENDERER_VERSION}-${key}-`;
  const cached=(await database.getAllFromIndex('media','draftId',draft.id)).filter(m=>m.name.startsWith(prefix)).sort((a,b)=>a.name.localeCompare(b.name));
  if(cached.length)return cached.map(({blob:_blob,draftId:_draft,...ref})=>ref);
  if(!chrome.offscreen)throw new Error('当前浏览器不支持本地文章排版，请使用支持 offscreen API 的浏览器');
  if(!await chrome.offscreen.hasDocument()){
   creating??=chrome.offscreen.createDocument({url:'offscreen.html',reasons:[chrome.offscreen.Reason.DOM_PARSER,chrome.offscreen.Reason.BLOBS],justification:'在本地测量 Markdown 分页并导出图片，不上传文章。'}).finally(()=>{creating=undefined;});await creating;
  }
  const result=await withTimeout(chrome.runtime.sendMessage({channel:'ling-sync-render',draft,prefix,variant,separateCover}),90000,'文章排版超时，未交付平台');
  if(!result?.ok)throw new Error(result?.error||'本地排版未完成');return result.media as MediaRef[];
 })().finally(()=>requests.delete(key));requests.set(key,pending);return pending;
}

import {db} from '../core/repository';
import {nativeArticleResult} from './native-article-result';
import {articleResultOrigins,safeUrl,type PublishTask,type Evidence} from '../core/model';
import {nativeArticleDocument} from './article-plan';
import {SyncError} from '../core/protocol';

/** Reads a result link actually exposed by this task's normal platform page. */
export async function verifyArticlePublication(task:PublishTask):Promise<Evidence>{
 if(!task.publicationAttemptedAt||!task.articlePlan?.prepared||!task.proof)throw new SyncError('ARTICLE_RESULT_PENDING','文章尚无完整提交证明，只能保留原任务',false);
 const allowed=articleResultOrigins[task.platform]||[];
 if(!allowed.length||!await chrome.permissions.contains({origins:allowed.map(origin=>origin+'/*')}))throw new SyncError('PERMISSION_REQUIRED','请在设置与账号中检查此平台，授权文章结果页后再核对',false);
 const result=task.tabId?await chrome.scripting.executeScript({target:{tabId:task.tabId},func:(origins:string[])=>{
  const concrete=(url:string)=>{try{const u=new URL(url,location.href);return origins.includes(u.origin)&&/^\/(?:article\/[A-Za-z0-9_-]{5,}|read\/cv\d{5,}|opus\/\d{5,}|explore\/[A-Za-z0-9_-]{5,}|discovery\/item\/[A-Za-z0-9_-]{5,})\/?$/.test(u.pathname)?u.href:undefined;}catch{return undefined;}};
  const current=concrete(location.href);if(current)return current;
  const urls=[...new Set([...document.querySelectorAll<HTMLAnchorElement>('a[href]')].map(a=>concrete(a.href)).filter((s):s is string=>!!s))];return urls.length===1?urls[0]:undefined;
 },args:[allowed]}).catch(()=>[]):[];
 let url=result[0]?.result;
 if(!url&&task.source){const candidates=(await chrome.tabs.query({windowId:task.source.windowId})).filter(tab=>{try{const u=new URL(tab.url||'');return allowed.includes(u.origin)&&/^\/(?:article\/[A-Za-z0-9_-]{5,}|read\/cv\d{5,}|opus\/\d{5,}|explore\/[A-Za-z0-9_-]{5,}|discovery\/item\/[A-Za-z0-9_-]{5,})\/?$/.test(u.pathname)&&tab.title?.startsWith(task.snapshot.title);}catch{return false;}});if(candidates.length===1)url=candidates[0]!.url;}
 if(!url)throw new SyncError('ARTICLE_RESULT_PENDING','原任务页尚未给出唯一文章详情链接；保持已提交，不重复发布',false);
 if(!await chrome.permissions.contains({origins:[new URL(url).origin+'/*']}))throw new SyncError('PERMISSION_REQUIRED','请连接此平台并授权文章结果页后再核对',false);
 // Account identity must be captured before submission, never inferred from a similar result.
 if(!task.articlePlan.accountLabel)throw new SyncError('ARTICLE_ACCOUNT_UNCONFIRMED','提交前未取得唯一账号标识，文章保留已提交，等待人工核对',false);
 // Original file pixels are a valid alternative to an editor preview encoding.
 const pixelHashes=task.proof.mediaPixelHashes?.slice()||[];
 if(task.platform==='bilibili'&&task.articlePlan.route==='native_article'&&task.articlePlan.bodyMediaIds.length===task.proof.mediaHashes.length){
  for(let index=0;index<task.articlePlan.bodyMediaIds.length;index++)if(!pixelHashes[index]){const media=await(await db()).get('media',task.articlePlan.bodyMediaIds[index]!);if(!media)throw new SyncError('MEDIA_MISSING','文章原始图片缺失',false);try{const image=await createImageBitmap(media.blob,{colorSpaceConversion:'none',premultiplyAlpha:'none'});try{if(image.width*image.height>32_000_000)throw new Error('图片过大');const canvas=new OffscreenCanvas(image.width,image.height),ctx=canvas.getContext('2d')!;ctx.drawImage(image,0,0);pixelHashes[index]='pixels-sha256:'+image.width+':'+image.height+':'+[...new Uint8Array(await crypto.subtle.digest('SHA-256',ctx.getImageData(0,0,image.width,image.height).data))].map(n=>n.toString(16).padStart(2,'0')).join('');}finally{image.close();}}catch{pixelHashes[index]='';}}
 }
 const coverHashes=task.articlePlan.coverHashes?.slice()||[];
 // Legacy prepared tasks froze the native cropped asset URI. Recover that exact
 // immutable asset, never substitute the uncropped local cover or a similar image.
 if(task.platform==='bilibili'&&task.articlePlan.route==='native_article'&&!coverHashes.length){for(const source of task.articlePlan.coverIdentities||[]){const u=new URL(source);if(u.protocol!=='https:'||!/^i\d+\.hdslb\.com$/.test(u.hostname)||!u.pathname.startsWith('/bfs/new_dyn/'))throw new SyncError('ARTICLE_COVER_UNCONFIRMED','原生封面证明来源不符',false);u.pathname=u.pathname.replace(/\.(png|jpe?g|webp)@[^/]+$/i,'.$1');const response=await fetch(u.href,{signal:AbortSignal.timeout(10000)});if(!response.ok)throw new SyncError('ARTICLE_COVER_UNCONFIRMED','原生封面资源读取失败',false);const bytes=await response.arrayBuffer();if(bytes.byteLength>32*1024*1024)throw new SyncError('ARTICLE_COVER_UNCONFIRMED','原生封面过大',false);coverHashes.push([...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join(''));}if(coverHashes.length!==1)throw new SyncError('ARTICLE_COVER_UNCONFIRMED','原生封面证明不唯一',false);}
 const tab=await chrome.tabs.create({url,active:false,...(task.source?{windowId:task.source.windowId}:{})});if(!tab.id)throw new SyncError('ARTICLE_RESULT_PENDING','结果页未打开',false);
 try{
  for(let i=0;i<60;i++){
   const read=await chrome.scripting.executeScript({target:{tabId:tab.id},func:nativeArticleResult,args:[{title:task.snapshot.title,text:task.articlePlan.route==='image_post'||task.platform==='xiaohongshu'?task.snapshot.tags.map(t=>'#'+t).join(' '):nativeArticleDocument(task.snapshot,task.articlePlan).text,owner:task.articlePlan.accountLabel,hashes:task.proof.mediaHashes,pixelHashes,covers:task.articlePlan.coverIdentities||[],coverHashes,imagePost:task.articlePlan.route==='image_post'||task.platform==='xiaohongshu',formatSignature:task.articlePlan.formatSignature,detailed:task.articlePlan.rendererVersion!=='knowledge-1'}]});
   const found=read[0]?.result;if(found)return {kind:'publication_result',checkedAt:Date.now(),title:task.snapshot.title,bodyMatched:true,formatMatched:true,mediaMatched:true,coverMatched:true,mediaCount:found.mediaCount,url:safeUrl(found.url),contentId:found.id};
   await new Promise(r=>setTimeout(r,250));
  }
  throw new SyncError('ARTICLE_RESULT_PENDING','文章详情的账号、正文、图片或封面未完整匹配，保持已提交，禁止重发',false);
 }finally{await chrome.tabs.remove(tab.id).catch(()=>{});}
}

import {articleCover} from '../core/article-cover';
import type {PlatformAdapter,EditorObservation} from './contracts';
import {FillAdapter} from './fill-adapter';
import {nativeArticleEditor,type ArticlePayload} from './native-article-editor';
import {nativeXhsDraft} from './native-xhs-draft';
import {nativeXhsSuggestions} from './native-post-entry';
import {prepareArticlePlan,validateArticle,nativeArticleDocument,articlePostTask} from './article-plan';
import {createTaskTab} from './task-tab';
import {db,updateTask} from '../core/repository';
import {platformFor,safeUrl,type ContentDraft,type PlatformId,type PublishTask,type Evidence} from '../core/model';
import {tagText} from '../core/post-limits';
import {sameMedia} from '../core/content-proof';
import {SyncError} from '../core/protocol';
import {publicationProbe,submitPublication} from './publication';
import {verifyArticlePublication} from './article-result';
const wait=(ms:number)=>new Promise(r=>setTimeout(r,ms));
const hash=async(value:string)=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(n=>n.toString(16).padStart(2,'0')).join('');
const urls:Partial<Record<PlatformId,string>>={douyin:'https://creator.douyin.com/creator-micro/content/post/article?enter_from=publish_page&media_type=article&type=new',xiaohongshu:'https://creator.xiaohongshu.com/publish/publish?target=article',bilibili:'https://member.bilibili.com/york/read-editor'};
export class ArticleAdapter implements PlatformAdapter {
 readonly post:FillAdapter;constructor(readonly platform:PlatformId){this.post=new FillAdapter(platform);}
 detectSession(){return this.post.detectSession();}
 validate(draft:ContentDraft){validateArticle(draft,this.platform);}
 private payload(task:PublishTask):ArticlePayload{if(!task.articlePlan)throw new SyncError('ARTICLE_PLAN','文章执行计划缺失',false);return {attemptKey:task.id+':'+task.attemptId,formatVersion:task.articlePlan.rendererVersion==='knowledge-1'?'counts':'detailed',title:task.snapshot.title,...nativeArticleDocument(task.snapshot,task.articlePlan),caption:tagText(task.snapshot.tags),topic:task.snapshot.bilibiliArticleTopic,summary:validateArticle(task.snapshot,task.platform).text.slice(0,30)};}
 private async native(task:PublishTask,action:Parameters<typeof nativeArticleEditor>[1],extra:ArticlePayload={}):Promise<Exclude<Awaited<ReturnType<typeof nativeArticleEditor>>,{uiError:string}>>{
  if(!task.tabId)throw new SyncError('TAB_MISSING','文章任务页已关闭',false);
  if(!await chrome.permissions.contains({origins:[platformFor(task.platform).origin+'/*']}))throw new SyncError('PERMISSION_REQUIRED','文章平台权限已取消');
  const tab=await chrome.tabs.get(task.tabId);if(!tab.url||new URL(tab.url).origin!==platformFor(task.platform).origin)throw new SyncError('PAGE_CHANGED','文章任务页来源变化',false);
  try{const result=await chrome.scripting.executeScript({target:{tabId:task.tabId},world:'MAIN',func:nativeArticleEditor,args:[this.platform,action,{...this.payload(task),...extra}]});if(!result[0]?.result){if(['layout','next'].includes(action)){await wait(250);return this.native(task,'read');}throw new Error('文章编辑器未返回结果：'+action);}if('uiError' in result[0].result)throw new Error(result[0].result.uiError);return result[0].result;}
  catch(error){throw new SyncError('ARTICLE_UI',error instanceof Error?error.message:'文章编辑器未响应',false);}
 }
 private async current(task:PublishTask){return (await(await db()).get('tasks',task.id))!;}
 async openEditor(task:PublishTask){
  this.validate(task.snapshot);if(!await chrome.permissions.contains({origins:[platformFor(this.platform).origin+'/*']}))throw new SyncError('PERMISSION_REQUIRED','请先连接文章平台');
  if(task.snapshot.articleMode==='images'&&!task.articlePlan){task=await updateTask(task.id,['preparing'],{articlePlan:await prepareArticlePlan(task.snapshot,this.platform,'image_post')});}
  if(task.articlePlan?.route==='image_post')return this.post.openEditor(await articlePostTask(task));
  let current=task;if(!current.articlePlan)current=await updateTask(task.id,['preparing'],{articlePlan:await prepareArticlePlan(task.snapshot,this.platform,'native_article')});
  const tab=task.tabId?await chrome.tabs.get(task.tabId):await createTaskTab(task,urls[this.platform]!);if(!tab.id)throw new SyncError('TAB_MISSING','文章编辑页未创建');current=await updateTask(task.id,['preparing'],{tabId:tab.id});
  if(task.source){const source=await chrome.tabs.get(task.source.tabId).catch(()=>undefined);if(source?.active)await chrome.tabs.update(tab.id,{active:true});}
  if(this.platform==='xiaohongshu'&&task.operation==='save_draft'&&!current.nativeDraftBaseline){
   let baseline:Awaited<ReturnType<typeof nativeXhsDraft>>|undefined;for(let i=0;i<40;i++){baseline=(await chrome.scripting.executeScript({target:{tabId:tab.id},world:'ISOLATED',func:nativeXhsDraft,args:['baseline',null,'','article']}))[0]?.result;if(baseline&&'ids' in baseline&&baseline.ids&&baseline.account)break;await wait(250);}
   if(!baseline||!('ids' in baseline)||!baseline.ids||!baseline.account)throw new SyncError('DRAFT_BASELINE_UNCONFIRMED','长文草稿箱基线无法确认，未输入或上传',false);
   current=await updateTask(task.id,['preparing'],{nativeDraftBaseline:{ids:baseline.ids,account:baseline.account}});
  }
  let unavailable=false,last='原生文章入口未就绪',stamp='',stable=0;
  for(let index=0;index<80;index++){try{const read=await this.native(current,'read');if(read.login==='logged_out')throw new SyncError('LOGIN_REQUIRED','请先正常登录平台');if(read.editorFound){const next=JSON.stringify([read.title,read.body,read.accountLabel,read.imageSources,read.coverIdentities,read.topicNames]);stable=next===stamp?stable+1:1;stamp=next;if(stable>=8&&typeof read.nativeCharacters==='number')return tab.id;}else{stamp='';stable=0;}if(read.entryUnavailable){unavailable=true;break;}if(this.platform==='xiaohongshu'&&!read.editorFound){try{await this.native(current,'enter');}catch{}}}catch(error){if(error instanceof SyncError&&error.code==='LOGIN_REQUIRED')throw error;last=error instanceof Error?error.message:last;}await wait(250);}
  // Route changes are permitted only before any input, upload or submit.
  current=await this.current(current);if(current.proof?.uploadedMediaIds?.length||current.publicationAttemptedAt)throw new SyncError('ARTICLE_ENTRY_UNCONFIRMED',last,false);
  const check=await chrome.scripting.executeScript({target:{tabId:tab.id},func:()=>({text:document.body.innerText,ready:document.readyState})});const state=check[0]?.result;
  if(!state||state.ready!=='complete'||/登录|验证|加载中/.test(state.text))throw new SyncError('ARTICLE_ENTRY_UNCONFIRMED','文章入口尚未确认，未自动换路线');
  if(!unavailable||!(await this.native(current,'read')).entryUnavailable)throw new SyncError('ARTICLE_ENTRY_UNCONFIRMED','原生文章入口未就绪且没有明确资格提示，未自动转图');
  const articlePlan=await prepareArticlePlan(task.snapshot,this.platform,'image_post');current=await updateTask(task.id,['preparing'],{articlePlan,tabId:undefined});return this.post.openEditor(await articlePostTask(current));
 }
 private async upload(task:PublishTask,id:string,slot:'body'|'head'|'cover',imageIndex?:number){
  const record=await(await db()).get('media',id);if(!record||record.blob.size!==record.bytes)throw new SyncError('MEDIA_MISSING','本地文章图片不完整',false);
  const current=await this.current(task);await updateTask(task.id,['preparing'],{proof:{bodyDigest:current.proof?.bodyDigest||'',mediaHashes:current.proof?.mediaHashes||[],uploadedMediaIds:[...(current.proof?.uploadedMediaIds||[]),id]},progress:slot==='body'?'正在插入正文图片':'正在设置文章封面'});
  const bytes=new Uint8Array(await record.blob.arrayBuffer());let binary='';for(let offset=0;offset<bytes.length;offset+=32768)binary+=String.fromCharCode(...bytes.subarray(offset,offset+32768));
  const payload={slot,imageId:id,imageIndex,name:record.name,mime:record.mime,base64:btoa(binary)};
  let result=await this.native(task,'upload',payload);for(let i=0;i<3&&slot!=='body'&&'fileAccepted' in result&&!result.fileAccepted;i++){await wait(200);result=await this.native(task,'upload',payload);}return result;
 }
 private async restoreSource(task:PublishTask){if(!task.source||!task.tabId)return;try{const active=await chrome.tabs.get(task.tabId),source=await chrome.tabs.get(task.source.tabId);if(active.active&&active.windowId===task.source.windowId&&source.windowId===active.windowId)await chrome.tabs.update(source.id!,{active:true});}catch{/* A closed source must never redirect focus elsewhere. */}}
 async fillEditor(task:PublishTask,tabId:number):Promise<EditorObservation>{
  try{
  task=await this.current(task);if(task.articlePlan?.route==='image_post'){const result=await this.post.fillEditor(await articlePostTask(task),tabId);const latest=await this.current(task);await updateTask(task.id,['preparing'],{articlePlan:{...latest.articlePlan!,prepared:true}});return result;}
  if(!task.articlePlan)throw new SyncError('ARTICLE_PLAN','文章计划缺失');
  const before=await this.native(task,'read');if(before.title||before.body||before.imageSources.length||before.coverIdentities.length||before.topicNames.length)throw new SyncError('EDITOR_OCCUPIED','原生文章恢复了已有稿件，本次保留原稿，未覆盖');
  await this.native(task,'fill');let read=await this.native(task,'read');const needsTextCounter=!!this.payload(task).text?.trim();
  for(let i=0;i<40&&(!read.bodyMatched||!read.formatMatched||read.title!==task.snapshot.title||typeof read.nativeCharacters!=='number'||needsTextCounter&&read.nativeCharacters===0);i++){await wait(250);read=await this.native(task,'read');}
  if(!read.bodyMatched||!read.formatMatched||read.title!==task.snapshot.title||typeof read.nativeCharacters!=='number'||needsTextCounter&&read.nativeCharacters===0)throw new SyncError('READBACK_FAILED','文章正文、Markdown结构或原生字数未通过核对，未继续上传',false);
  if(!read.accountLabel)throw new SyncError('ARTICLE_ACCOUNT_UNCONFIRMED','文章原生账号尚未完整识别，未继续上传或发布',false);
  for(let index=0;index<task.articlePlan.bodyMediaIds.length;index++){
   await this.upload(task,task.articlePlan.bodyMediaIds[index]!,'body',index);let complete=false;
   for(let i=0;i<100;i++){read=await this.native(task,'read');if(read.imageSources.length===index+1&&read.mediaReady&&!read.uploadBusy&&'mediaHashes' in read&&read.mediaHashes.every(Boolean)){complete=true;break;}await wait(250);}
   if(!complete)throw new SyncError('UPLOAD_UNCONFIRMED','文章正文图片未完成，保留原页，不重复上传',false);
   await this.native(task,'remove_marker',{imageId:task.articlePlan.bodyMediaIds[index]!,imageIndex:index});read=await this.native(task,'read');
  }
  for(let i=0;i<40&&(!read.bodyMatched||read.pendingMarkers);i++){await wait(250);read=await this.native(task,'read');}
  if(!read.bodyMatched||read.pendingMarkers)throw new SyncError('ARTICLE_BODY_UNCONFIRMED','插图后的文章正文或图片位置标记未完整核对，未排版或发布',false);
  const sourceSignature=read.formatSignature;const accountLabel=read.accountLabel;
  if(this.platform==='xiaohongshu'){
   await this.native(task,'layout');for(let i=0;i<160;i++){await wait(250);read=await this.native(task,'read');if(read.stage==='layout')break;}
   if(read.stage!=='layout')throw new SyncError('ARTICLE_LAYOUT_PENDING','原生长文排版未完成',false);
   const frame=read.coverFrame;if(!frame||frame.width<=0||frame.height<=0)throw new SyncError('ARTICLE_COVER_UNCONFIRMED','长文封面画面比例尚未就绪',false);const height=Math.round(1080*frame.height/frame.width);if(height<100||height>4096)throw new SyncError('ARTICLE_COVER_UNCONFIRMED','长文封面比例异常，未上传',false);
   const coverMediaId=await articleCover(task.snapshot.id,task.articlePlan.coverSourceMediaId!,1080,height);task=await updateTask(task.id,['preparing'],{articlePlan:{...task.articlePlan,coverMediaId}});
   await this.upload(task,coverMediaId,'cover');
   // The native cover menu uploads into its first article card; it is not a body image input.
   let changed=false;for(let i=0;i<100;i++){read=await this.native(task,'read');if(read.sourceCoverChanged&&!read.uploadBusy){changed=true;break;}await wait(250);}if(!changed)throw new SyncError('ARTICLE_COVER_UNCONFIRMED','长文封面未确认使用本任务图片，未进入发布页',false);const layoutPages=read.layoutPages;if(!layoutPages||layoutPages>18)throw new SyncError('MEDIA_LIMIT','长文排版页数未确认或超过18张，未进入发布页',false);task=await updateTask(task.id,['preparing'],{articlePlan:{...task.articlePlan!,layoutPages}});await this.native(task,'next');
   for(let i=0;i<120;i++){await wait(250);read=await this.native(task,'read');if(read.stage==='final'&&read.imageSources.length===layoutPages&&read.mediaReady&&!read.uploadBusy&&'mediaHashes' in read&&read.mediaHashes.every(Boolean))break;}
   if(read.stage==='final'&&read.imageSources.length>18)throw new SyncError('MEDIA_LIMIT','原生长文排版超过18张图片，未提交',false);
   if(read.stage!=='final'||read.imageSources.length!==layoutPages||!read.mediaReady||read.uploadBusy)throw new SyncError('ARTICLE_LAYOUT_PENDING','长文最终发布页尚未完成',false);
   await this.native(task,'final_fields');
   // The final composer can update its title, caption, and image previews asynchronously.
   // Wait for the same strict readback used below; do not treat visible intermediate values as proof.
   for(let i=0;i<40;i++){read=await this.native(task,'read');const hashes='mediaHashes' in read?read.mediaHashes:[];if(read.title===task.snapshot.title&&read.bodyMatched&&!read.pendingMarkers&&read.mediaReady&&!read.uploadBusy&&read.imageSources.length===layoutPages&&hashes.length===layoutPages&&hashes.every(Boolean))break;await wait(250);}
  }else{
   await this.native(task,'cover_open');await wait(200);
   if(this.platform==='douyin'){
    await this.upload(task,task.articlePlan.coverMediaId!,'head');let confirmed=false;
    for(let i=0;i<100;i++){await wait(250);read=await this.native(task,'read');if(read.headReady&&!read.headDialogOpen)break;if(!confirmed&&i>=4&&read.headDialogOpen&&!read.uploadBusy){try{await this.native(task,'cover_confirm',{slot:'head'});confirmed=true;}catch{}}}
    if(!read.headReady||read.headDialogOpen)throw new SyncError('ARTICLE_HEAD_UNCONFIRMED','文章头图裁剪尚未确认，未继续封面或发布',false);
   }
   await this.upload(task,task.articlePlan.coverMediaId!,'cover');
   let confirmed=false;for(let i=0;i<100;i++){await wait(250);read=await this.native(task,'read');if(read.coverReady&&!read.coverDialogOpen)break;if(!confirmed&&i>=4&&read.coverDialogOpen&&!read.uploadBusy){try{await this.native(task,'cover_confirm');confirmed=true;}catch{}}}
   if(!read.coverReady||read.coverDialogOpen)throw new SyncError('ARTICLE_COVER_UNCONFIRMED','文章头图或封面未完整确认，未发布',false);
  }
  read=await this.native(task,'read');const mediaHashes='mediaHashes' in read?read.mediaHashes:[];
  if(!read.bodyMatched||read.pendingMarkers||read.title!==task.snapshot.title||!read.mediaReady||read.uploadBusy||this.platform!=='xiaohongshu'&&read.imageSources.length!==task.articlePlan!.bodyMediaIds.length||!mediaHashes.every(Boolean)||this.platform!=='xiaohongshu'&&!read.coverIdentities.some(Boolean))throw new SyncError('ARTICLE_COVER_UNCONFIRMED','文章正文、原生页面或默认封面尚未全部核对，未发布',false);
  if(this.platform==='douyin')for(const tag of task.snapshot.tags){await updateTask(task.id,['preparing'],{progress:'正在核对文章原生话题'});await this.native(task,'tag',{tag});}
  if(this.platform==='bilibili'&&task.snapshot.bilibiliArticleTopic)await this.native(task,'tag',{tag:task.snapshot.bilibiliArticleTopic});
  if(this.platform==='bilibili'&&task.snapshot.articleOriginal)await this.native(task,'original');
  read=await this.native(task,'read',{capturePixels:true});if(this.platform==='douyin'&&task.snapshot.tags.some(tag=>!read.topicNames.includes(tag))||!read.topicMatched)throw new SyncError('ARTICLE_TAGS_PENDING','文章原生话题尚未完整核对，未发布',false);
  if(this.platform==='bilibili'&&(!('coverHashes' in read)||read.coverHashes.length!==1||!read.coverHashes[0]))throw new SyncError('ARTICLE_COVER_UNCONFIRMED','文章原生封面原始资源未完整核对，保留原页，不重复上传',false);
  const current=await this.current(task);await updateTask(task.id,['preparing'],{articlePlan:{...current.articlePlan!,prepared:true,accountLabel,publicationSettings:read.publicationSettings,coverHashes:'coverHashes' in read?read.coverHashes:undefined,formatSignature:sourceSignature,coverIdentities:this.platform==='xiaohongshu'?read.imageSources.slice(0,1):read.coverIdentities},proof:{...current.proof!,bodyDigest:await hash(read.body),mediaHashes,mediaPixelHashes:'mediaPixelHashes' in read?read.mediaPixelHashes:undefined}});
  return {title:read.title,bodyMatched:true,formatMatched:true,bodyDigest:await hash(read.body),mediaCount:read.imageSources.length,mediaHashes,editorFound:true,login:'connected'};
  }finally{await this.restoreSource(task);}
 }
 async verifyDraft(task:PublishTask):Promise<Evidence>{
  if(task.articlePlan?.route==='image_post')return this.post.verifyDraft(await articlePostTask(task));
  if(!task.articlePlan?.prepared||!task.proof)throw new SyncError('ARTICLE_UNPREPARED','文章准备尚未完整通过',false);
  if(this.platform==='xiaohongshu'&&task.operation==='save_draft'&&task.saveNotice){
   if(!task.tabId||!task.nativeDraftBaseline||!task.proof.mediaPixelHashes?.length)throw new SyncError('DRAFT_IDENTITY_MISSING','缺少长文草稿基线或排版图证明',false);
   let match=(await this.current(task)).nativeDraftMatch;if(!match){const opened=(await chrome.scripting.executeScript({target:{tabId:task.tabId},world:'ISOLATED',func:nativeXhsDraft,args:['reopen',task.nativeDraftBaseline,task.snapshot.title,'article']}))[0]?.result;if(!opened||!('opened' in opened)||!opened.opened||!opened.id||!opened.account)throw new SyncError('DRAFT_REOPEN_UNCONFIRMED','未能唯一重开长文草稿',false);match={id:opened.id,account:opened.account,coverDigest:opened.coverDigest||''};await updateTask(task.id,[task.status],{nativeDraftMatch:match});}
   if(match.account!==task.nativeDraftBaseline.account)throw new SyncError('DRAFT_ACCOUNT_CHANGED','小红书账号变化',false);
   for(let i=0;i<40;i++){const read=await this.native(task,'read',{capturePixels:true}).catch(()=>undefined);if(read&&read.stage==='final'&&read.title===task.snapshot.title&&read.bodyMatched&&read.mediaReady&&!read.uploadBusy&&read.imageSources.length===task.articlePlan.layoutPages&&'mediaPixelHashes' in read&&sameMedia(read.mediaPixelHashes,task.proof.mediaPixelHashes)&&read.mediaPixelHashes.every(Boolean))return {kind:'editor_reload',checkedAt:Date.now(),title:read.title,bodyMatched:true,formatMatched:true,mediaMatched:true,coverMatched:true,mediaCount:read.imageSources.length,url:safeUrl((await chrome.tabs.get(task.tabId)).url!),notice:'长文重开后正文与全部排版图像素按序一致'};await wait(250);}
   throw new SyncError('DRAFT_REOPEN_UNCONFIRMED','长文草稿已重开，字段或排版图片身份尚未完整匹配',false);
  }
  const read=await this.native(task,'read'),mediaHashes='mediaHashes' in read?read.mediaHashes:[];
  if(task.articlePlan.publicationSettings!==undefined&&read.publicationSettings!==task.articlePlan.publicationSettings||!read.mediaReady||read.uploadBusy||this.platform!=='xiaohongshu'&&(!read.coverReady||read.coverDialogOpen)||task.articlePlan.layoutPages!==undefined&&read.imageSources.length!==task.articlePlan.layoutPages||task.articlePlan.accountLabel&&read.accountLabel!==task.articlePlan.accountLabel||this.platform==='douyin'&&(task.snapshot.tags.some(tag=>!read.topicNames.includes(tag))||read.summary!==this.payload(task).summary)||!read.topicMatched||read.title!==task.snapshot.title||!read.bodyMatched||this.platform!=='xiaohongshu'&&read.formatSignature!==task.articlePlan.formatSignature||await hash(read.body)!==task.proof.bodyDigest||!sameMedia(mediaHashes,task.proof.mediaHashes)||!sameMedia(this.platform==='xiaohongshu'?read.imageSources.slice(0,1):read.coverIdentities,task.articlePlan.coverIdentities||[]))throw new SyncError('ARTICLE_CHANGED','文章正文、图片或封面变化，请核对原页，不重传',false);
  return {kind:'editor_readback',checkedAt:Date.now(),title:read.title,bodyMatched:true,formatMatched:true,mediaMatched:true,coverMatched:true,mediaCount:mediaHashes.length,url:safeUrl((await chrome.tabs.get(task.tabId!)).url!)};
 }
 async preparePublication(task:PublishTask){if(task.articlePlan?.route==='image_post')return this.post.preparePublication(await articlePostTask(task));await this.verifyDraft(task);if(task.articlePlan?.publicationSettings===undefined){const read=await this.native(task,'read');task=await updateTask(task.id,[task.status],{articlePlan:{...task.articlePlan!,publicationSettings:read.publicationSettings}});}return publicationProbe(task);}
 async publish(task:PublishTask){if(task.articlePlan?.route==='image_post')return this.post.publish(await articlePostTask(task));return submitPublication(task);}
 verifyPublication(task:PublishTask){return verifyArticlePublication(task);}
 async saveDraft(task:PublishTask):Promise<EditorObservation>{if(this.platform!=='xiaohongshu'||task.articlePlan?.route!=='native_article'||!task.tabId||!task.nativeDraftBaseline||!task.proof)throw new SyncError('NO_NATIVE_DRAFT','此文章尚未实现自动保存',false);await this.verifyDraft(task);await chrome.scripting.executeScript({target:{tabId:task.tabId},world:'MAIN',func:nativeXhsSuggestions,args:['dismiss']});const ready=(await chrome.scripting.executeScript({target:{tabId:task.tabId},world:'MAIN',func:nativeXhsSuggestions,args:['check']}))[0]?.result;if(!ready?.ready)throw new SyncError('DRAFT_NOT_READY','小红书话题浮层尚未关闭',false);const saved=(await chrome.scripting.executeScript({target:{tabId:task.tabId},world:'ISOLATED',func:nativeXhsDraft,args:['save',task.nativeDraftBaseline,'','article']}))[0]?.result;if(!saved||!('notice' in saved)||!saved.notice)throw new SyncError('SAVE_UNCONFIRMED','长文保存回执未确认',false);return {title:task.snapshot.title,bodyMatched:true,formatMatched:true,bodyDigest:task.proof.bodyDigest,mediaCount:task.proof.mediaHashes.length,mediaHashes:task.proof.mediaHashes,editorFound:true,login:'connected',notice:saved.notice};}
}

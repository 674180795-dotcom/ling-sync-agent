import {db,updateTask} from '../core/repository';
import {safeUrl,type PublishTask} from '../core/model';
import {SyncError} from '../core/protocol';
import {FillAdapter} from './fill-adapter';
import {nativeXhsDraft} from './native-xhs-draft';
import {nativeXhsSuggestions} from './native-post-entry';

export class XhsPostAdapter extends FillAdapter {
 constructor(){super('xiaohongshu');}
 override async openEditor(task:PublishTask){
  const tabId=await super.openEditor(task);
  if(task.operation==='save_draft'&&task.snapshot.type==='post'&&!task.nativeDraftBaseline){
   const result=(await chrome.scripting.executeScript({target:{tabId},world:'ISOLATED',func:nativeXhsDraft,args:['baseline']}))[0]?.result;
   if(!result||!('ids' in result)||!result.ids||!result.account)throw new SyncError('DRAFT_BASELINE_UNCONFIRMED',(result&&'error' in result&&result.error)||'无法核对小红书草稿箱',false);
   await updateTask(task.id,['preparing'],{nativeDraftBaseline:{ids:result.ids,account:result.account}});
  }
  return tabId;
 }
 override async saveDraft(task:PublishTask){
  if(task.snapshot.type!=='post'||!task.tabId||!task.proof||!task.nativeDraftBaseline)throw new SyncError('DRAFT_IDENTITY_MISSING','缺少小红书草稿基线或填写证明',false);
  const verified=await super.verifyDraft(task);
  await chrome.scripting.executeScript({target:{tabId:task.tabId},world:'MAIN',func:nativeXhsSuggestions,args:['dismiss']});
  const check=await chrome.scripting.executeScript({target:{tabId:task.tabId},world:'MAIN',func:nativeXhsSuggestions,args:['check']});
  if(!check[0]?.result?.ready)throw new SyncError('DRAFT_NOT_READY','小红书话题弹层尚未关闭',false);
  const saved=(await chrome.scripting.executeScript({target:{tabId:task.tabId},world:'ISOLATED',func:nativeXhsDraft,args:['save',task.nativeDraftBaseline]}))[0]?.result;
  if(!saved||!('notice' in saved)||!saved.notice)throw new SyncError('SAVE_UNCONFIRMED',(saved&&'error' in saved&&saved.error)||'小红书保存回执未确认',false);
  return {title:verified.title||'',bodyMatched:true,formatMatched:true,bodyDigest:task.proof.bodyDigest,mediaCount:task.snapshot.media.length,mediaHashes:task.proof.mediaHashes,editorFound:true,login:'connected' as const,notice:saved.notice};
 }
 override async verifyDraft(task:PublishTask){
  if(task.operation!=='save_draft')return super.verifyDraft(task);
  if(!task.tabId||!task.proof||!task.nativeDraftBaseline||!task.saveNotice)throw new SyncError('DRAFT_IDENTITY_MISSING','缺少保存回执、草稿基线或填写证明，请保留原页核对',false);
  const tab=await chrome.tabs.get(task.tabId);
  if(!tab.url||new URL(tab.url).origin!=='https://creator.xiaohongshu.com')throw new SyncError('PAGE_CHANGED','小红书原任务页已变化',false);
  const source=task.source?await chrome.tabs.get(task.source.tabId).catch(()=>undefined):undefined;
  const activate=!!source?.active&&source.windowId===tab.windowId;
  if(activate)await chrome.tabs.update(task.tabId,{active:true});
  try{
   let match=(await(await db()).get('tasks',task.id))?.nativeDraftMatch;
   if(!match){
    const opened=(await chrome.scripting.executeScript({target:{tabId:task.tabId},world:'ISOLATED',func:nativeXhsDraft,args:['reopen',task.nativeDraftBaseline,task.snapshot.title]}))[0]?.result;
    if(!opened||!('opened' in opened)||!opened.opened||!opened.id||!opened.account)throw new SyncError('DRAFT_REOPEN_UNCONFIRMED',(opened&&'error' in opened&&opened.error)||'小红书草稿未能唯一重开',false);
    match={id:opened.id,account:opened.account,coverDigest:opened.coverDigest||''};
    await updateTask(task.id,[task.status],{nativeDraftMatch:match});
   }
   if(match.account!==task.nativeDraftBaseline.account)throw new SyncError('DRAFT_ACCOUNT_CHANGED','小红书草稿账号变化',false);
   if(task.snapshot.media.length!==1)throw new SyncError('MULTI_IMAGE_IDENTITY_UNCONFIRMED','草稿已重开，但无法逐一确认多图身份与顺序，请保留待核对',false);
   const media=task.snapshot.media[0]!;
   const stored=await(await db()).get('media',media.id);
   if(!stored||task.proof.uploadedMediaIds?.length!==1||task.proof.uploadedMediaIds[0]!==media.id||task.proof.mediaHashes.length!==1)throw new SyncError('MEDIA_IDENTITY_UNCONFIRMED','缺少本次图片上传证明',false);
   const digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',await stored.blob.arrayBuffer()))].map(n=>n.toString(16).padStart(2,'0')).join('');
   if(!match.coverDigest||digest!==match.coverDigest)throw new SyncError('MEDIA_IDENTITY_UNCONFIRMED','草稿封面原件与本次图片不一致',false);
   let stable=0;
   for(let i=0;i<40;i++){
    await new Promise(resolve=>setTimeout(resolve,250));
    const read=await this.observe(task,task.tabId).catch(()=>undefined);
    if(read?.editorFound&&read.bodyMatched&&read.title===task.snapshot.title&&read.mediaCount===1&&(read.imageItems===undefined||read.imageItems===1)&&!read.uploadBusy){if(++stable>=2)return {kind:'editor_reload' as const,checkedAt:Date.now(),title:read.title,bodyMatched:true,mediaCount:1,mediaMatched:true,url:safeUrl((await chrome.tabs.get(task.tabId)).url!),notice:'唯一新增草稿的封面原件与本次图片字节一致，重开后正文和图片数量一致'};}else stable=0;
   }
   throw new SyncError('DRAFT_REOPEN_UNCONFIRMED','草稿已重开，但正文或图片数量尚未核对一致',false);
  }finally{
   if(activate&&source?.id!==undefined){const active=(await chrome.tabs.query({windowId:source.windowId,active:true}).catch(()=>[]))[0];if(active?.id===task.tabId)await chrome.tabs.update(source.id,{active:true}).catch(()=>{});}
  }
 }
}

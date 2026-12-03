import {fillProfile} from './fill-profiles';
import {SyncError} from '../core/protocol';
import type {PublishTask,VideoMetadata} from '../core/model';
import type {FillProfile} from './fill-profiles';
/** Read only public native upload UI. File selection / blob preview alone is insufficient. */
export function nativeVideoUpload(profile:FillProfile,name:string,expected:Partial<VideoMetadata>={}){
 if(location.origin!==new URL(profile.url).origin)throw new Error('上传页面来源变化');
 const roots:Array<Document|ShadowRoot>=[];
 const collect=(root:Document|ShadowRoot)=>{if(roots.includes(root))return;roots.push(root);for(const e of root.querySelectorAll('*')){if(e.shadowRoot)collect(e.shadowRoot);if(e.tagName==='IFRAME'){try{const d=(e as HTMLIFrameElement).contentDocument;if(d&&d.location.origin===location.origin)collect(d);}catch{}}}};collect(document);
 const visible=(e:Element)=>!!e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden';
 const preferred=profile.platform==='channels'?roots.filter(root=>'host' in root&&root.host.tagName==='WUJIE-APP'&&[...root.querySelectorAll(`.post-upload-wrap,.capture-video-container,.video-content,${profile.body}`)].some(visible)):[];
 const elements=(s:string)=>[...new Set((preferred.length?preferred:roots).flatMap(r=>[...r.querySelectorAll<HTMLElement>(s)]))];
 const all=(s:string)=>elements(s).filter(visible);
 const statusText=(e:HTMLElement)=>(e.innerText||e.textContent||'')+' '+(e.getAttribute('aria-label')||'');
 const asStatus=(text:string,progress:boolean,occupied:boolean,ownRow=false,localPreview=false)=>{
   const error=text.match(/(?:上传失败|文件过大|格式不支持|不支持.{0,12}格式|处理失败|Upload failed)[^\n]{0,100}/i)?.[0]?.trim();
   const complete=text.match(/(?:上传完成|上传成功|Uploaded)[^\n]{0,80}/i)?.[0]?.trim();
   const processing=text.match(/(?:正在转码|转码中|正在处理|处理中|Processing)[^\n]{0,80}/i)?.[0]?.trim();
   const uploading=text.match(/(?:正在上传|上传中|Uploading)[^\n]{0,80}/i)?.[0]?.trim();
   const stage=error?undefined:complete?'completed' as const:processing?'processing' as const:uploading||progress?'uploading' as const:undefined;
   const signal=error?'':complete||processing||uploading||(progress?'原生上传进度':'');
   return {ownRow,localPreview,attachmentReady:false,started:!!stage,completed:stage==='completed',stage,signal,error,occupied};
 };
 const hasProgress=(e:HTMLElement)=>e.getAttribute('role')==='progressbar'&&Number(e.getAttribute('aria-valuenow'))>0||/\b(?:[1-9]\d?|100)\s*%/.test(e.textContent||'');

 if(profile.platform==='bilibili'){
   const rows=all('.upload-queue .file-item');
   const title=rows[0]?.querySelector('.title-text')?.textContent?.trim();
   const ownRow=rows.length===1&&!!title&&(title===name||title===name.replace(/\.[^.]+$/,''));
   const statuses=ownRow?all('.upload-queue .file-item .file-item-content-status-text'):[];
   const progress=ownRow&&[...statuses,...all('.upload-queue .file-item [role=progressbar],.upload-queue .file-item [class*=progress],.upload-queue .file-item [class*=Progress]')].some(hasProgress);
   return asStatus(statuses.map(statusText).join('\n'),progress,rows.length>0||all('video').length>0,ownRow);
 }

 if(profile.platform==='channels'){
   if(preferred.length>1)return asStatus('',false,true);
   const currentVideos=(all('.video-content > video') as HTMLVideoElement[]).filter(video=>!!(video.currentSrc||video.src));
   const previews=elements('.capture-video-container video') as HTMLVideoElement[];
   const uploader='.post-upload-wrap,.capture-video-container,[class*="video-progress"],[class*="video-upload"]';
   const statusNodes=all(`${uploader},[role=status],[role=progressbar]`).filter(e=>!!e.closest(uploader)&&!e.closest('[contenteditable=true]'));
   const cancelButtons=all('button,[role=button],span,div').filter(e=>
     (!e.children.length||e.matches('button,[role=button]'))&&e.textContent?.trim()==='取消上传'&&!e.closest('[contenteditable=true]')&&
     (preferred.length===1||!!e.closest(uploader)||currentVideos.some(video=>video.getRootNode()===e.getRootNode())));
   const cancel=cancelButtons.filter(e=>!cancelButtons.some(child=>child!==e&&e.contains(child)));
   const remote=previews.filter(video=>{
     if(video.readyState<2||!Number.isFinite(video.duration)||video.duration<=0)return false;
     if(!visible(video)&&!currentVideos.some(current=>current.getRootNode()===video.getRootNode()&&current.readyState>=2))return false;
     try{const url=new URL(video.currentSrc||video.src);return url.origin==='https://finder.video.qq.com'&&!!url.searchParams.get('encfilekey');}catch{return false;}
   });
   const localPreview=[...currentVideos,...previews.filter(visible)].some(video=>(video.currentSrc||video.src).startsWith('blob:'));
   const text=statusNodes.filter(e=>!e.children.length||e.hasAttribute('role')||e.hasAttribute('aria-label')).map(statusText).join('\n');
   const progress=statusNodes.some(e=>e.matches('[role=progressbar],[class*="video-progress"]')&&hasProgress(e));
   const state=asStatus(text,progress,currentVideos.length>0||previews.some(visible)||cancel.length>0,false,localPreview);
   if(state.error)return state;
   if(cancel.length===1)return {...state,started:true,completed:false,stage:'uploading' as const,signal:'视频号正在上传'};
   if(cancel.length>1)return asStatus('',false,true,false,localPreview);
   if(remote.length===1&&(!state.started||state.completed))return {...state,started:true,completed:true,stage:'completed' as const,signal:'视频号正式视频已可播放'};
   return state;
 }

 if(profile.platform==='x'){
   const dialogs=all(profile.scope);
   const dialog=dialogs.length===1?dialogs[0]:undefined;
   const attachments=all('[data-testid="attachments"]').filter(node=>dialog?.contains(node));
   const attachment=attachments.length===1?attachments[0]:undefined;
   const videos=(all('video') as HTMLVideoElement[]).filter(video=>attachment?.contains(video));
   const notices=all('[role=status],[role=progressbar],[role=alert],[data-testid*="upload"]').filter(node=>
     attachment?.contains(node)||node.matches('[role=alert]')&&dialog?.contains(node));
   const state=asStatus(notices.map(statusText).join('\n'),notices.some(hasProgress),!!attachment?.childElementCount||attachments.length>1||dialogs.length>1);
   const video=videos.length===1?videos[0]:undefined;
   const src=video?.currentSrc||video?.src||'';
   const attachmentReady=!!video&&src.startsWith(`blob:${location.origin}/`)&&video.readyState>=2&&Number.isFinite(video.duration)&&video.duration>0&&
     (!expected.duration||Math.abs(video.duration-expected.duration)<=0.25)&&(!expected.width||video.videoWidth===expected.width)&&(!expected.height||video.videoHeight===expected.height);
   return {...state,attachmentReady:!state.error&&attachmentReady};
 }

 const scope=all(profile.scope)[0];
 const videoRegion=profile.platform==='kuaishou'?'[class*="_publish-container_"],[class*="video-progress"],[class*="video-upload"]':'';
 const uploadRegion='[class*=upload],[class*=Upload],[data-testid*=upload]'+(videoRegion?', '+videoRegion:'');
 const nodes=all(uploadRegion+', [role=status], [role=progressbar], [class*=progress], [class*=Progress]').filter(e=>(!scope||scope.contains(e)||e.getRootNode()!==document)&&!!e.closest(uploadRegion));
 const localPreview=profile.platform==='kuaishou'&&all('[class*="_preview-video_"]').some(e=>e.tagName==='VIDEO'&&((e as HTMLVideoElement).currentSrc||(e as HTMLVideoElement).src).startsWith('blob:'));
 const rows=all('.ant-upload-list-item').filter(row=>!!row.closest(uploadRegion));
 const ownRow=rows.length===1&&(rows[0]!.textContent||'').includes(name);
 return asStatus(nodes.map(statusText).join('\n'),nodes.some(hasProgress),(!!scope&&all('video').length>0)||rows.length>0||nodes.some(e=>/正在准备媒体|Preparing media/i.test(statusText(e))),ownRow,localPreview);
}

export async function readVideoUpload(task:PublishTask,tabId:number){
 const profile=fillProfile(task.platform,'video');
 const video=task.snapshot.media.find(m=>m.kind==='video');
 const tab=await chrome.tabs.get(tabId);
 if(!profile||!video||!tab.url||new URL(tab.url).origin!==new URL(profile.url).origin)
   throw new SyncError('PAGE_CHANGED','上传页面已变化',false);
 const metadata={duration:video.duration??0,width:video.width??0,height:video.height??0};
 const result=(await chrome.scripting.executeScript({target:{tabId},world:'MAIN',func:nativeVideoUpload,args:[profile,video.name,metadata]}))[0];
 if(!result?.result)throw new SyncError('UPLOAD_UNCONFIRMED','原生上传状态不可读取',false);
 return {...result.result,documentId:result.documentId};
}

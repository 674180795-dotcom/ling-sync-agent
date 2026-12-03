import {Blob as NativeBlob} from 'node:buffer';
import {afterEach,expect,it,vi} from 'vitest';
import {nativeVideoUpload} from '../src/platforms/native-video-upload';
import {fillProfile} from '../src/platforms/fill-profiles';
import {newDraft,transitionAllowed} from '../src/core/model';
import {syncOperation,batchSummary} from '../src/core/post-routing';
import {FillAdapter} from '../src/platforms/fill-adapter';
import {db,saveDraft,enqueue,claimNextTask} from '../src/core/repository';
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
it('B站只确认本次文件队列中的上传进度和完成回执',()=>{
 vi.stubGlobal('location',{origin:'https://member.bilibili.com'});vi.spyOn(HTMLElement.prototype,'getClientRects').mockReturnValue([{}] as any);
 const profile=fillProfile('bilibili','video')!;
 document.body.innerHTML='<input type=file><video src="blob:local"></video>';
 expect(nativeVideoUpload(profile,'test.mp4').started).toBe(false);
 document.body.insertAdjacentHTML('beforeend','<div class=video-upload-progress role=progressbar aria-valuenow=12>12%</div><div class=upload-queue><div class=file-item><span class=title-text>test</span><div class=file-item-content-status-text></div></div></div>');
 expect(nativeVideoUpload(profile,'test.mp4')).toMatchObject({ownRow:true,occupied:true,started:false,completed:false});
 const status=document.querySelector('.file-item-content-status-text')!;
 status.innerHTML='<span>正在转码</span>';
 expect(nativeVideoUpload(profile,'test.mp4')).toMatchObject({started:true,completed:false,stage:'processing'});
 status.innerHTML='<span class=success>上传完成</span>';
 expect(nativeVideoUpload(profile,'test.mp4')).toMatchObject({started:true,completed:true,stage:'completed'});
 expect(nativeVideoUpload(profile,'est.mp4')).toMatchObject({ownRow:false,occupied:true,started:false,completed:false});
 status.textContent='上传失败：格式不支持';
 expect(nativeVideoUpload(profile,'test.mp4')).toMatchObject({started:false,error:expect.stringContaining('上传失败')});
});
it('X 本次视频已在发帖框内可播放时可以交接，文本进度条与其他播放器不构成上传证据',()=>{
 vi.stubGlobal('location',{origin:'https://x.com'});vi.spyOn(HTMLElement.prototype,'getClientRects').mockReturnValue([{}] as any);
 const profile=fillProfile('x','video')!;const metadata={duration:16,width:1280,height:720};
 document.body.innerHTML='<video src="blob:https://x.com/timeline"></video><div role="dialog" aria-modal="true"><div role="progressbar" aria-valuenow="15"></div><div data-testid="attachments"><video src="blob:https://x.com/current"></video></div></div>';
 const video=document.querySelector('[data-testid=attachments] video')!;
 for(const [key,value] of Object.entries({readyState:4,videoWidth:1280,videoHeight:720,duration:16}))Object.defineProperty(video,key,{value,configurable:true});
 expect(nativeVideoUpload(profile,'test.mp4',metadata)).toMatchObject({occupied:true,attachmentReady:true,started:false});
 expect(nativeVideoUpload(profile,'test.mp4',{...metadata,duration:32}).attachmentReady).toBe(false);
 document.querySelector('[data-testid=attachments]')!.append(video.cloneNode());
 expect(nativeVideoUpload(profile,'test.mp4',metadata).attachmentReady).toBe(false);
 document.querySelector('[role=dialog]')!.remove();
 expect(nativeVideoUpload(profile,'test.mp4',metadata)).toMatchObject({occupied:false,attachmentReady:false,started:false});
});
it('视频号确认可见微前端的上传控件和正式视频播放，忽略镜像和本地预览',()=>{
 vi.stubGlobal('location',{origin:'https://channels.weixin.qq.com'});vi.spyOn(HTMLElement.prototype,'getClientRects').mockReturnValue([{}] as any);
 const profile=fillProfile('channels','video')!;
 document.body.innerHTML='<div class=post-upload-wrap><span>上传完成</span></div><wujie-app></wujie-app>';
 const live=document.querySelector('wujie-app')!.attachShadow({mode:'open'});
 live.innerHTML='<div class=capture-video-container><video src="blob:local"></video><span>取消上传</span></div>';
 const status=live.querySelector('span')!;
 expect(nativeVideoUpload(profile,'test.mp4')).toMatchObject({started:true,completed:false,stage:'uploading',localPreview:true});
 status.remove();
 expect(nativeVideoUpload(profile,'test.mp4')).toMatchObject({started:false,completed:false,localPreview:true});
 const video=live.querySelector('video')!;
 video.src='https://finder.video.qq.com/asset?encfilekey=asset-x&token=secret';
 expect(nativeVideoUpload(profile,'test.mp4').completed).toBe(false);
 Object.defineProperties(video,{readyState:{value:4},duration:{value:5}});
 const completed=nativeVideoUpload(profile,'test.mp4');
 expect(completed).toMatchObject({started:true,completed:true,stage:'completed'});
 expect(JSON.stringify(completed)).not.toContain('secret');
});
it('视频号同一编辑器可见视频与隐藏正式播放器同时就绪时才确认上传完成',()=>{
 vi.stubGlobal('location',{origin:'https://channels.weixin.qq.com'});vi.spyOn(HTMLElement.prototype,'getClientRects').mockReturnValue([{}] as any);
 const profile=fillProfile('channels','video')!;
 document.body.innerHTML='<div>取消上传</div><wujie-app></wujie-app>';
 const live=document.querySelector('wujie-app')!.attachShadow({mode:'open'});
 live.innerHTML='<div contenteditable=true data-placeholder="添加描述">取消上传</div><div class=video-content><video src="blob:local"></video></div><div class=capture-video-container><video src="https://finder.video.qq.com/asset?encfilekey=asset-x"></video></div>';
 const current=live.querySelector('video')!;
 const preview=live.querySelector<HTMLVideoElement>('.capture-video-container video')!;
 const ready=(video:HTMLVideoElement)=>Object.defineProperties(video,{readyState:{value:4},duration:{value:5}});
 const hide=(video:HTMLVideoElement)=>Object.defineProperty(video,'getClientRects',{value:()=>[]});
 ready(current);ready(preview);hide(preview);
 const cancel=document.createElement('button');cancel.innerHTML='<span>取消上传</span>';live.prepend(cancel);
 expect(nativeVideoUpload(profile,'test.mp4')).toMatchObject({started:true,completed:false,stage:'uploading'});
 cancel.remove();
 expect(nativeVideoUpload(profile,'test.mp4')).toMatchObject({started:true,completed:true,stage:'completed',localPreview:true});
 const duplicate=preview.cloneNode() as HTMLVideoElement;ready(duplicate);hide(duplicate);preview.after(duplicate);
 expect(nativeVideoUpload(profile,'test.mp4').completed).toBe(false);
 duplicate.remove();current.remove();
 expect(nativeVideoUpload(profile,'test.mp4').completed).toBe(false);
});
it('视频忽略直接发布设置，空标题正文允许上传，交接计为已处理',()=>{
 const draft={...newDraft('video'),media:[{id:crypto.randomUUID(),kind:'video' as const,mime:'video/mp4' as const,name:'test.mp4',bytes:100}]};
 expect(syncOperation('bilibili',draft,{zsxqGroupId:'',showPreview:true,directPublish:true})).toBe('upload');expect(()=>new FillAdapter('bilibili').validate(draft)).not.toThrow();
 expect(transitionAllowed('preparing','upload_started')).toBe(true);expect(batchSummary([{status:'upload_started'}])).toMatchObject({done:true,running:0,counts:{upload_started:1}});
});
it('旧fill已交付视频不能通过新upload操作再次入队',async()=>{
 const d=await db(),video={id:crypto.randomUUID(),kind:'video' as const,mime:'video/mp4' as const,name:'test.mp4',bytes:3};const draft=await saveDraft({...newDraft('video'),media:[video]},0);await d.put('media',{...video,draftId:draft.id,blob:new NativeBlob(['abc']) as unknown as Blob});const old=await enqueue(draft,'x','','old',false,'fill');await d.put('tasks',{...old,status:'filled',proof:{bodyDigest:'',mediaHashes:[],uploadedMediaIds:[video.id]}});expect((await enqueue(draft,'x','','new',true,'upload')).id).toBe(old.id);
});
it('长时间上传一旦开始就交接，字段未挂载列为待办且不轮询完成',async()=>{
 const d=await db(),video={id:crypto.randomUUID(),kind:'video' as const,mime:'video/mp4' as const,name:'test.mp4',bytes:3};const draft=await saveDraft({...newDraft('video'),title:'标题',markdown:'说明',media:[video]},0);await d.put('media',{...video,draftId:draft.id,blob:new NativeBlob(['abc']) as unknown as Blob});const q=await enqueue(draft,'bilibili','','new',true,'upload');const task=await claimNextTask();expect(task?.id).toBe(q.id);
 let probes=0;vi.stubGlobal('chrome',{tabs:{get:async()=>({url:'https://member.bilibili.com/platform/upload/video/frame'})},scripting:{executeScript:async()=>[{result:++probes===1?{started:false}:{started:true,signal:'正在上传 1%'}}]}});
 const a=new FillAdapter('bilibili');vi.spyOn(a as any,'native').mockResolvedValue({hasVideoMedia:false,body:'',title:'',editorFound:false});const upload=vi.spyOn(a as any,'upload').mockResolvedValue(undefined);
 const result=await a.uploadVideo(task!,123);expect(result.signal).toBe('正在上传 1%');expect(result.pendingFields).toEqual(expect.arrayContaining(['标题','简介及标签']));expect(upload).toHaveBeenCalledTimes(1);
});

it('全部六个平台实际注册的适配器都支持视频交接',async()=>{const {adapters}=await import('../src/platforms/adapters');for(const id of ['douyin','kuaishou','channels','bilibili','x','xiaohongshu'] as const)expect(typeof adapters[id].uploadVideo).toBe('function');});
it('已持久保存开始证据的任务在后台重启后保持交接，不退回重传',async()=>{
 const {recoverInterruptedTasks}=await import('../src/core/repository');const d=await db();const draft=await saveDraft({...newDraft('video'),title:'重启'},0);const q=await enqueue(draft,'x','','restart',false,'upload');await d.put('tasks',{...q,status:'preparing',videoUpload:{startedAt:1,signal:'Uploading',mediaId:'owned',pendingFields:['封面']}});await recoverInterruptedTasks();expect((await d.get('tasks',q.id))?.status).toBe('upload_started');
});
it('文件交付后15秒仍无开始证据会停止观察并禁止安全重传',async()=>{
 vi.useFakeTimers();try{
 const a=new FillAdapter('x');vi.spyOn(a as any,'native').mockResolvedValue({hasVideoMedia:false,body:'',title:''});vi.spyOn(a as any,'upload').mockResolvedValue(undefined);
 vi.stubGlobal('chrome',{tabs:{get:async()=>({url:'https://x.com/compose/post'})},scripting:{executeScript:async()=>[{result:{started:false}}]}});
 const draft={...newDraft('video'),media:[{id:crypto.randomUUID(),kind:'video' as const,mime:'video/mp4' as const,name:'slow.mp4',bytes:3}]};
 const t={id:'owned',snapshot:draft,platform:'x',proof:undefined} as any;
 const pending=expect(a.uploadVideo(t,123)).rejects.toMatchObject({code:'UPLOAD_UNCONFIRMED',retrySafe:false});await vi.advanceTimersByTimeAsync(15000);await pending;
 }finally{vi.useRealTimers();}
});
it('快手视频使用已观察到的正常拖放区，避免选择器清空后丢失文件',async()=>{
 const {nativeMediaInput}=await import('../src/platforms/media-input');vi.spyOn(HTMLElement.prototype,'getClientRects').mockReturnValue([{}] as any);document.body.innerHTML='<input type=file accept="video/*"><div class="_dragger-container_test"><button>上传视频</button></div>';
 expect(nativeMediaInput('kuaishou',{id:'test',kind:'video',mime:'video/mp4',name:'test.mp4',bytes:3}).className).toBe('_dragger-container_test');
});

it('三个站点选择现场核对的上传区域，视频号优先使用可见微前端',async()=>{
 const {nativeMediaInput}=await import('../src/platforms/media-input');
 vi.spyOn(HTMLElement.prototype,'getClientRects').mockReturnValue([{}] as any);
 const video={id:'sample',kind:'video' as const,mime:'video/mp4' as const,name:'sample.mp4',bytes:1};
 document.body.innerHTML='<input type="file" accept=".mp4"><div class="upload-wrp"><div class="bcc-upload-wrapper"><input id="bili" type="file" accept=".mp4"></div></div>';
 expect(nativeMediaInput('bilibili',video).id).toBe('bili');
 document.body.innerHTML='<input type="file" accept="video/*"><div class="ant-tabs-tabpane-active"><div class="_publish-container_sample"><input id="ks" type="file" accept="video/*"><div class="_dragger-container_sample"><button>上传视频</button></div></div></div>';
 expect(nativeMediaInput('kuaishou',video).id).toBe('ks');
 const form=(id:string)=>`<div class="post-upload-wrap"><div class="ant-upload-drag"><input id="${id}" type="file" accept="video/*"></div></div>`;
 document.body.innerHTML=form('duplicate')+'<wujie-app></wujie-app>';
 document.querySelector('wujie-app')!.attachShadow({mode:'open'}).innerHTML=form('live');
 expect(nativeMediaInput('channels',video).id).toBe('live');
});

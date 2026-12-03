import {pairCli,unpairCli,pollCli,invalidateCliWindow} from '../core/cli-bridge';
import {CliContentSchema,contentDigest,digestText,stableUuid} from '../core/cli-input';
import {Sha256Stream,blobSha256} from '../core/sha256-stream';
import {readVideoUpload} from '../platforms/native-video-upload';
import {openWorkbench} from '../core/workbench-open';
import {listTargets} from '../platforms/targets';
import {mergeTags,videoHandoffStatus,DraftSchema,MediaRefSchema} from '../core/model';
import {workspaceChanged} from '../core/changes';
import {restoreZsxqBackup,cancelZsxqPreparationForRestore} from '../platforms/zsxq-backup';
import {batchSummary,needsTextImages} from '../core/post-routing';
import {textImages} from '../core/text-images';
import {overflowPlatforms,postOverflow,cardSnapshot} from '../core/post-limits';
import {validatePublicationOptions} from '../platforms/video-options';
import {verifyPublication} from '../platforms/publication-result';
import {publicationFor,publicationProbe,submitPublication,readPublicationReceipt} from '../platforms/publication';
import { adapters, hasPermission } from '../platforms/adapters';
import { platforms, platformFor, capabilityFor, normaliseSettings, normaliseSelection, publicationAvailable,safeUrl,platformOrigins,type Account, type PublishTask, type Settings, type PlatformSelections } from '../core/model';
import {draftOperation,usesScheduleFallback,scheduleHandoff,deliveryFor,scheduleRequest} from '../core/draft-routing';
import { db, deleteDraft, enqueue, enqueueBatch, enqueueCliBatch, log, recoverInterruptedTasks, saveDraft, updateTask,claimNextTask,pruneHistory,protectedTask,taskSummary,HISTORY_LIMIT } from '../core/repository';
import { RequestSchema, SyncError, validateSyncTitle, errorValue, trustedUi, type Request } from '../core/protocol';

const defaults: Settings = { zsxqGroupId:'', showPreview:false };
export default defineBackground(() => {
  const recovery = recoverInterruptedTasks().then(pruneHistory).catch(error=>log('recovery_failed',errorValue(error).message,undefined,'error'));
  let activeTask: string | undefined;
  let settingsWrite:Promise<unknown>=Promise.resolve();
  let drainPromise:Promise<void>|undefined;let drainRequested=false;
  const pendingResults=new Set<string>();let lastSubmittedAt:number|undefined;
  function scheduleDrain(){
    drainRequested=true;if(drainPromise||activeTask)return;
    drainPromise=(async()=>{
      await recovery;
      do {
        drainRequested=false;
        for(;;){
          if(activeTask){drainRequested=true;return;}
          // Reserve this worker before awaiting the database claim, so manual verification
          // cannot interleave and strand a persisted preparing/saving task.
          activeTask='queue-claim';
          try {
            const claimed=await claimNextTask();if(!claimed)break;activeTask=claimed.id;const next:PublishTask=await updateTask(claimed.id,[claimed.status],{timings:{...claimed.timings,startedAt:Date.now(),...(lastSubmittedAt?{dispatchDelayMs:Date.now()-lastSubmittedAt}:{})}});lastSubmittedAt=undefined;
            if(next.snapshot.type==='video'&&next.operation!=='upload'&&!(next.operation==='save_draft'&&next.platform==='channels'&&next.draftBoxRequested)){await updateTask(next.id,[next.status],{status:next.proof?.uploadedMediaIds?.length||next.publicationAttemptedAt?'unknown':'failed',autoRun:false,error:{code:'VIDEO_UPLOAD_ONLY',message:'旧视频自动任务已停止，请核对原页',retrySafe:false}});}
            else if(next.status==='publishing')await publish(next.id,true,true);
            else if(next.status==='saving_draft')await confirm(next.id,true,true);
            else {const result=await prepare(next.id,true,true);if(result.status==='ready_for_confirmation'){if(result.operation==='publish')await publish(next.id,true);else await confirm(next.id,false,true);}}
            await announceBatch(next.batchId);
          } catch(error) {
            const id=activeTask;if(id!=='queue-claim'){const latest=await task(id);if(['preparing','saving_draft','publishing','ready_for_confirmation'].includes(latest.status)){const uncertain=latest.status!=='preparing'&&latest.status!=='ready_for_confirmation'||!!latest.proof?.uploadedMediaIds?.length;await updateTask(id,[latest.status],{status:uncertain?'unknown':'failed',progress:uncertain?'平台操作中断，结果待核对':'同步未完成，继续其他平台',error:{...errorValue(error),retrySafe:!uncertain}});}await log('queue_task_failed',errorValue(error).message,id,'error');await announceBatch(latest.batchId);}else throw error;
          } finally {activeTask=undefined;}
        }
      } while(drainRequested);
      for(const id of [...pendingResults]){pendingResults.delete(id);try{const current=await task(id);if(['submitted','unknown'].includes(current.status))await verify(id);}catch{await log('publication_verification_pending','发布结果尚未核对，不重复提交',id);}}
      await pruneHistory();
    })().catch(error=>log('queue_failed',errorValue(error).message,undefined,'error'))
      .then(()=>undefined).finally(()=>{drainPromise=undefined;if(drainRequested&&!activeTask)scheduleDrain();});
  }
  async function announceBatch(batchId:string){
    const jobs=(await(await db()).getAll('tasks')).filter(t=>t.batchId===batchId);const summary=batchSummary(jobs);
    try{if(chrome.action?.setBadgeText){await chrome.action.setBadgeText({text:summary.running?String(summary.running):summary.issues.length?'!':''});await chrome.action.setBadgeBackgroundColor({color:summary.issues.length?'#c34838':'#3869d7'});}}catch{}
    if(!summary.done||!summary.issues.length)return;
    const source=jobs.find(t=>t.source)?.source;if(!source)return;
    // Return to the visible result only when our batch owns the foreground tab.
    // Never steal focus from an unrelated user page.
    try{const active=(await chrome.tabs.query({windowId:source.windowId,active:true}))[0];if(active?.id===source.tabId||jobs.some(t=>t.tabId===active?.id))await chrome.tabs.update(source.tabId,{active:true});}catch{}
  }
  async function task(id:string) { const value=await (await db()).get('tasks',id); if(!value) throw new SyncError('TASK_MISSING','任务不存在'); return value; }
  async function exclusive<T>(id:string, run:()=>Promise<T>,owned=false) {
    await recovery;
    if(activeTask&&!owned) throw new SyncError('TASK_BUSY','另一个任务正在操作平台，请稍后再试');
    if(owned&&activeTask!==id)throw new Error('Queue ownership mismatch');
    activeTask=id;try{return await run();}finally{if(!owned){try{await pruneHistory();}catch{void log('history_cleanup_failed','同步记录暂未清理').catch(()=>{});}finally{activeTask=undefined;if(drainRequested)scheduleDrain();}}}
  }
  async function accounts() {
    const d=await db();const result:Account[]=[];
    for(const p of platforms) { const a=await adapters[p.id].detectSession();await d.put('accounts',a);result.push(a); } return result;
  }
  async function workspace() {
    const d=await db(); const [drafts,tasks,storedAccounts,logs,backups]=await Promise.all([d.getAll('drafts'),d.getAll('tasks'),d.getAll('accounts'),d.getAll('logs'),d.getAll('backups')]);
    const stored=await chrome.storage.local.get(['settings','platformSelection_post','platformSelection_article','platformSelection_video']);
    const settings = stored.settings as Settings | undefined;
    const platformSelections:PlatformSelections={post:normaliseSelection(stored.platformSelection_post,'post'),article:normaliseSelection(stored.platformSelection_article,'article'),video:normaliseSelection(stored.platformSelection_video,'video')};
    const accounts:Account[]=[];
    for(const p of platforms) { const existing=storedAccounts.find(a=>a.platform===p.id); accounts.push(await hasPermission(p.id) ? existing || {platform:p.id,status:'unknown',checkedAt:0,targetId:''} : {platform:p.id,status:'permission_required',checkedAt:Date.now(),targetId:''}); }
    return {drafts:drafts.sort((a,b)=>b.updatedAt-a.updatedAt),tasks:tasks.sort((a,b)=>b.createdAt-a.createdAt).map(taskSummary),backups:backups.filter(b=>b.state!=='restored').map(({text:_text,digest:_digest,accountKey:_account,...summary})=>summary),history:{limit:HISTORY_LIMIT,retained:tasks.filter(t=>!protectedTask(t,backups)).length,protected:tasks.filter(t=>protectedTask(t,backups)).length},accounts,settings:normaliseSettings(settings),platformSelections,logs:logs.sort((a,b)=>b.time-a.time)};
  }
  async function prepare(id:string,claimed=false,owned=false) { return exclusive(id,async()=>{
    const original=await task(id);
    if(original.status!==(claimed?'preparing':'queued')) throw new SyncError('TASK_STATE','此任务目前不能开始填写');
    let current=claimed?original:await updateTask(id,['queued'],{status:'preparing',progress:'正在打开平台编辑器',error:undefined});
    try {
      validateSyncTitle(current.snapshot.title);
      if(current.snapshot.type==='video'&&current.operation!=='upload'&&!(current.operation==='save_draft'&&current.platform==='channels'&&current.draftBoxRequested))throw new SyncError('VIDEO_UPLOAD_ONLY','旧视频任务已停止，请核对原页；当前仅支持上传',false);
      adapters[current.platform].validate(current.snapshot,current.targetId);
      let tabId:number;
      if(current.parentTaskId){if(current.tabId===undefined)throw new SyncError('PREPARED_PAGE_REQUIRED','原填写页已关闭，请保留历史并重新准备内容',false);await chrome.tabs.get(current.tabId);tabId=current.tabId;}else tabId=await adapters[current.platform].openEditor(current);
      current=await updateTask(id,['preparing'],{tabId,progress:current.parentTaskId?'正在核对并复用原填写页':'正在写入内容和附件',timings:{...current.timings,editorReadyAt:Date.now()}});
      if(current.snapshot.type==='video'&&current.operation==='upload'){
        const result=await adapters[current.platform].uploadVideo!(current,tabId);
        const status=videoHandoffStatus(result);
        const progress=status==='filled'?'视频已载入 X 编辑器，请保留原页':current.scheduleRequested?'已开始上传；'+scheduleHandoff(current.scheduleRequested):current.draftBoxRequested?'已开始上传，请保留平台页，上传完成后在平台手动保存草稿':'已开始上传，请保留平台页；上传完成后在平台补齐待办信息';
        return updateTask(id,['preparing'],{status,autoRun:false,videoUpload:result,progress,error:undefined});
      }
      let observed;
      if(current.parentTaskId){const checked=await adapters[current.platform].verifyDraft(current);current=await task(id);observed={bodyDigest:current.proof!.bodyDigest,mediaHashes:current.proof!.mediaHashes};await log('prepared_page_reused','只读核对并复用原填写页，未重传附件',id);}
      else observed=await adapters[current.platform].fillEditor(current,tabId);
      if(current.operation==='fill')return updateTask(id,['preparing'],{status:'filled',timings:{...current.timings,filledAt:Date.now()},progress:current.scheduleRequested?scheduleHandoff(current.scheduleRequested):current.draftBoxRequested?(current.platform==='channels'&&current.snapshot.type==='post'?'已填写；请在视频号清空并重新输入标题，再手动保存草稿并重开核对':'已填写，请在平台手动保存草稿'):'已填写，待发布',proof:{...((await task(id)).proof),bodyDigest:observed.bodyDigest,mediaHashes:observed.mediaHashes},error:undefined});
      await log('editor_prepared','字段填写及回读通过，正在继续目标操作',id);
      return updateTask(id,['preparing'],{status:'ready_for_confirmation',timings:{...current.timings,filledAt:Date.now()},progress:current.operation==='publish'?'已填写，正在检查发布条件':'已填写，正在继续保存草稿',proof:{...((await task(id)).proof),bodyDigest:observed.bodyDigest,mediaHashes:observed.mediaHashes}});
    } catch(error) {
      const detail=errorValue(error);await log(detail.code,detail.message,id,'error');
      const latest=await task(id);if(latest.status!=='preparing')return latest;
      if(['LOGIN_REQUIRED','VERIFICATION_REQUIRED'].includes(detail.code)&&latest.tabId)await chrome.tabs.update(latest.tabId,{active:true});
      const retrySafe=detail.retrySafe&&!latest.proof?.uploadedMediaIds?.length;
      if(latest.videoUpload){
        const status=videoHandoffStatus(latest.videoUpload);
        return updateTask(id,['preparing'],{status,autoRun:false,progress:status==='filled'?'视频已载入 X 编辑器，其他信息请在原页补齐':'视频已开始上传，其他信息请在平台补齐',error:undefined});
      }
      const stopped=await updateTask(id,['preparing'],{status:retrySafe?'failed':'unknown',progress:retrySafe?'填写未完成':'已操作平台，结果待核对',error:{...detail,retrySafe}});await restoreOriginal(stopped);return task(id);
    }
  },owned); }
  async function confirm(id:string,claimed=false,owned=false) {return exclusive(id,async()=>{
    const original=await task(id);
    if(original.status!==(claimed?'saving_draft':'ready_for_confirmation')) throw new SyncError('TASK_STATE','只有待确认任务可以保存草稿');
    // Commit uncertainty before any site-side save action. All subsequent failures are unknown.
    let current=claimed?original:await updateTask(id,['ready_for_confirmation'],{status:'saving_draft',progress:'正在保存草稿并重新打开核对'});
    try {
      const receipt=await adapters[current.platform].saveDraft(current);
      current=await updateTask(id,['saving_draft'],{saveNotice:receipt.notice});
      const evidence=await adapters[current.platform].verifyDraft(current);
      await log('draft_verified','平台页面重新打开后标题、正文和媒体数量核对通过',id);
      return updateTask(id,['saving_draft'],{status:'draft_saved',progress:'草稿已保存并通过重新打开核对',evidence,error:undefined});
    } catch(error) {
      const detail=errorValue(error);await log(detail.code,detail.message,id,'error');
      const latest=await task(id);if(latest.status!=='saving_draft')return latest;
      return updateTask(id,['saving_draft'],{status:'unknown',progress:'保存结果待核对，请检查平台草稿',error:{...detail,retrySafe:false}});
    }
  },owned);}
  async function publish(id:string,owned=false,claimed=false){return exclusive(id,async()=>{
    if((await task(id)).snapshot.type==='video')throw new SyncError('VIDEO_UPLOAD_ONLY','视频仅上传，请在平台页自行发布',false);
    let current=await task(id);
    if(current.status!==(claimed?'publishing':'ready_for_confirmation')||current.operation!=='publish')throw new SyncError('TASK_STATE','当前任务不能发布');
    // A queue claim is not a submit. Zsxq rebuilds use preparation states before the durable submit marker.
    if(claimed&&current.platform==='zsxq'&&current.snapshot.type==='post'&&!current.publicationAttemptedAt)current=await updateTask(id,['publishing'],{status:'ready_for_confirmation',progress:'正在检查发布条件，尚未提交'});
    try {
      validateSyncTitle(current.snapshot.title);
      // Full readback before side effects, then durable uncertainty before click.
      const a=adapters[current.platform];const guard=a.preparePublication?await a.preparePublication(current):(await a.verifyDraft(current),await publicationProbe(current));
      current=await updateTask(id,[current.status],{publicationGuard:guard});
    } catch(error){const detail=errorValue(error);const stopped=await updateTask(id,[current.status],{status:current.publicationAttemptedAt?'unknown':'failed',progress:'发布条件未满足，尚未提交',error:{...detail,retrySafe:false}});await restoreOriginal(stopped);return task(id);}
    current=await updateTask(id,[current.status],{status:'publishing',publicationAttemptedAt:Date.now(),progress:'正在发布，等待平台回执'});
    try {
      const a=adapters[current.platform];const evidence=await(a.publish?a.publish(current):submitPublication(current));
      current=await updateTask(id,['publishing'],{status:'submitted',timings:{...current.timings,submittedAt:Date.now()},progress:'平台已确认提交发布，待核对发布结果',evidence,error:undefined});
    } catch(error){const latest=await task(id);if(latest.status!=='publishing')return latest;if(errorValue(error).code==='VERIFICATION_REQUIRED'&&latest.tabId)await chrome.tabs.update(latest.tabId,{active:true});current=await updateTask(id,['publishing'],{status:'unknown',progress:'发布结果待核对，禁止重复发布',error:{...errorValue(error),retrySafe:false}});}
    if(current.status==='submitted')lastSubmittedAt=current.timings?.submittedAt;
    if(current.platform==='zsxq'&&(await(await db()).getAll('backups')).some(b=>b.taskId===id&&b.state!=='restored')){try{return await readPublication(current);}catch{await restoreOriginal(current);return task(id);}}
    pendingResults.add(id);if(!drainPromise)scheduleDrain();return current;

  },owned);}
  async function verify(id:string,source?:PublishTask['source']) {return exclusive(id,async()=>{
    const current=await task(id);
    if(current.status==='filled'&&current.operation==='fill'){try{const evidence=await adapters[current.platform].verifyDraft(current);return updateTask(id,['filled'],{evidence,progress:'已重新核对填写，待发布'});}catch(error){return updateTask(id,['filled'],{status:'unknown',progress:'原填写页内容或附件已变化，请人工核对，不重传',error:{code:'FILL_CHANGED',message:errorValue(error).message,retrySafe:false}});}}
    if(!['unknown','submitted','ready_for_confirmation'].includes(current.status)) throw new SyncError('TASK_STATE','当前任务无需核对');
    if(current.operation==='upload'){
      const media=current.snapshot.media.find(m=>m.kind==='video');
      if(current.status!=='unknown'||current.tabId===undefined||!current.videoUploadDocument||!media||!current.proof?.uploadedMediaIds?.includes(media.id))return current;
      const state=await readVideoUpload(current,current.tabId).catch(()=>undefined);
      if(!state?.started||!state.ownRow||state.documentId!==current.videoUploadDocument)return current;
      return updateTask(id,['unknown'],{status:'upload_started',autoRun:false,progress:'已核对上传开始，请保留平台页',error:undefined,videoUpload:{startedAt:Date.now(),signal:state.signal,mediaId:media.id,pendingFields:['请在平台核对标题、简介及封面']}});
    }
    if(current.operation==='publish')return readPublication(current,source);
    const evidence=await adapters[current.platform].verifyDraft({...current,source:source||current.source});
    if(current.status==='ready_for_confirmation') throw new SyncError('CONFIRM_REQUIRED','已重新打开核对，请通过确认保存流程完成任务');
    return updateTask(id,['unknown'],{status:current.operation==='fill'?'filled':'draft_saved',progress:current.operation==='fill'?'已填写，待发布':'平台草稿重新打开核对通过',evidence,error:undefined});
  });}
  async function restoreOriginal(current:PublishTask){
    if(current.platform!=='zsxq')return;
    for(const backup of await(await db()).getAll('backups'))if(backup.taskId===current.id&&backup.state!=='restored'){try{await restoreZsxqBackup(current,backup);}catch(error){await(await db()).put('backups',{...backup,state:'restore_pending',updatedAt:Date.now(),note:errorValue(error).message});workspaceChanged();}}
  }
  async function readPublication(current:PublishTask,source=current.source){
    if(!['unknown','submitted'].includes(current.status))return current;
    if(current.status==='unknown'){const receipt=await readPublicationReceipt(current);if(receipt){current=await updateTask(current.id,['unknown'],{status:'submitted',evidence:receipt,progress:'平台已确认发布，公开结果待核对',timings:{...current.timings,submittedAt:receipt.checkedAt},error:undefined});}}
    const a=adapters[current.platform],verificationTask={...current,source};let evidence;try{evidence=await(a.verifyPublication?a.verifyPublication(verificationTask):verifyPublication(verificationTask));}catch(error){if(current.status==='submitted'){await log('publication_result_pending',errorValue(error).message,current.id);return current;}throw error;}
    if(evidence.kind==='publication_receipt')return updateTask(current.id,[current.status],{status:'submitted',error:undefined,evidence,progress:evidence.notice||'已确认平台接收，内容完整性仍待核对',...(evidence.contentId?{publicationResult:{id:evidence.contentId,url:evidence.url,visibility:'public' as const,checkedAt:evidence.checkedAt}}:{})});
    const published=await updateTask(current.id,[current.status],{status:'published',timings:{...current.timings,verifiedAt:Date.now()},progress:'已发布并核对正文与媒体',evidence,publicationResult:{id:evidence.contentId!,url:evidence.url,visibility:'public',checkedAt:evidence.checkedAt},error:undefined});
    await restoreOriginal(published);return task(current.id);
  }
  async function executeCli(command:{requestId:string;digest:string;command:string;payload:unknown},windowId:number,media:(index:number,offset:number,size:number)=>Promise<Uint8Array>):Promise<unknown>{
    const d=await db();
    if(command.command==='capabilities')return {platforms:await Promise.all(platforms.map(async p=>({id:p.id,name:p.name,permission:await hasPermission(p.id),types:['post','video','article'].map(type=>{const capability=p.capabilities.find(c=>c.type===type&&c.operation!=='publish'),publication=p.capabilities.find(c=>c.type===type&&c.operation==='publish');const supported=!!capability&&capability.verification!=='unimplemented';const automatic=type==='article'&&['weixin','zsxq','xiaohongshu'].includes(p.id)||type==='post'&&['x','xiaohongshu'].includes(p.id)||type==='video'&&p.id==='channels';const verified=type==='article'&&['weixin','zsxq'].includes(p.id)||type==='post'&&p.id==='x'||type==='video'&&p.id==='channels';return {type,available:supported,draft:!supported?'unavailable':automatic?(verified?'verified':'pending'):type==='video'?'upload_handoff':'manual',publish:'unavailable',sitePublish:!publication||publication.verification==='unimplemented'?'unavailable':publication.verification,account:'unverified',publishNote:'CLI 尚未实现目标账号身份核对，暂不直接发布',...(p.id==='xiaohongshu'&&type==='post'?{note:'单图实测，多图身份仍待验证'}:{}),...(p.id==='x'&&type==='video'?{note:'当前账号无视频发布会员'}:{})};})})))};

    if(command.command==='doctor')return {windowId,accounts:await Promise.all(platforms.map(async p=>({platform:p.id,permission:await hasPermission(p.id)})))};
    if(command.command==='status'||command.command==='verify'){
      const id=(command.payload as {id?:unknown})?.id;if(typeof id!=='string'||id.length>128)throw new Error('CLI_INVALID_REQUEST');
      if(id.startsWith('request:')){const record=await d.get('cliRequests',id.slice(8));if(!record)throw new Error('CLI_REQUEST_NOT_FOUND');const tasks=await Promise.all(record.taskIds.map(x=>d.get('tasks',x)));return {requestId:record.id,tasks:tasks.filter((t):t is NonNullable<typeof t>=>!!t).map(taskSummary)};}
      const current=await d.get('tasks',id);if(!current)throw new Error('CLI_TASK_NOT_FOUND');if(command.command==='verify')await verify(id);return {task:taskSummary((await d.get('tasks',id))!)};
    }
    if(command.command!=='draft'&&command.command!=='publish')throw new Error('CLI_COMMAND_UNSUPPORTED');
    const parsed=CliContentSchema.safeParse(command.payload);if(!parsed.success)throw new Error('CLI_INVALID_REQUEST');const content=parsed.data;
    if(content.requestId!==command.requestId||content.digest!==command.digest||await contentDigest(content)!==command.digest)throw new Error('CLI_DIGEST_MISMATCH');
    const ledgerDigest=await digestText(command.command+':'+command.digest),prior=await d.get('cliRequests',content.requestId);
    if(prior){if(prior.digest!==ledgerDigest)throw new Error('CLI_REQUEST_CONFLICT');const tasks=await Promise.all(prior.taskIds.map(id=>d.get('tasks',id)));if(tasks.some(t=>!t))throw new Error('CLI_REQUEST_RECORD_MISSING');return {requestId:content.requestId,replayed:true,tasks:tasks.filter((t):t is NonNullable<typeof t>=>!!t).map(taskSummary)};}
    if(!content.title.trim()&&!content.markdown.trim()&&!content.attachments.length)throw new Error('CLI_EMPTY_CONTENT');
    const draftId=await stableUuid('draft:'+content.requestId+':'+content.digest);const refs=[];
    for(let index=0;index<content.attachments.length;index++){
      const item=content.attachments[index]!;const id=await stableUuid('media:'+content.requestId+':'+content.digest+':'+index);const chunks:Uint8Array<ArrayBuffer>[]=[],hasher=new Sha256Stream();
      for(let offset=0;offset<item.bytes;){const part=await media(index,offset,Math.min(768*1024,item.bytes-offset));if(!part.length||part.length>item.bytes-offset)throw new Error('CLI_MEDIA_INVALID');hasher.update(part);chunks.push(new Uint8Array(part));offset+=part.length;}
      if(hasher.hex()!==item.sha256)throw new Error('CLI_MEDIA_CHANGED');const blob=new Blob(chunks,{type:item.mime});const bytes=new Uint8Array(await blob.slice(0,16).arrayBuffer());
      const valid=item.mime==='image/png'?bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71:item.mime==='image/jpeg'?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:item.mime==='image/gif'?new TextDecoder().decode(bytes.slice(0,3))==='GIF':item.mime==='image/webp'?new TextDecoder().decode(bytes.slice(0,4))==='RIFF'&&new TextDecoder().decode(bytes.slice(8,12))==='WEBP':item.mime==='video/webm'?bytes[0]===26&&bytes[1]===69&&bytes[2]===223&&bytes[3]===163:['ftyp','moov','wide','mdat'].includes(new TextDecoder().decode(bytes.slice(4,8)));if(!valid)throw new Error('CLI_MEDIA_INVALID');
      const ref=MediaRefSchema.parse({id,name:item.name,kind:item.kind,mime:item.mime,bytes:item.bytes});const priorMedia=await d.get('media',id);if(priorMedia){const priorHash=await blobSha256(priorMedia.blob);if(priorHash!==item.sha256||priorMedia.draftId!==draftId||priorMedia.name!==item.name||priorMedia.kind!==item.kind)throw new Error('CLI_MEDIA_CONFLICT');}else await d.put('media',{...ref,draftId,blob});refs.push(ref);
    }
    const now=Date.now(),draft=DraftSchema.parse({id:draftId,revision:0,type:content.type,title:content.title,markdown:content.markdown,tags:content.tags,media:refs,createdAt:now,updatedAt:now,...(content.videoSource?{videoSource:content.videoSource}:{}),...(content.sourceUrl?{sourceUrl:content.sourceUrl}:{}),...(content.bilibiliCategory?{bilibiliCategory:content.bilibiliCategory}:{}),...(content.articleMode?{articleMode:content.articleMode}:{}),...(content.bilibiliArticleTopic?{bilibiliArticleTopic:content.bilibiliArticleTopic}:{}),...(content.articleOriginal!==undefined?{articleOriginal:content.articleOriginal}:{}),...(refs.find(m=>m.kind==='cover')?{coverMediaId:refs.find(m=>m.kind==='cover')!.id}:{})});
    const activeSource=(await chrome.tabs.query({windowId,active:true}))[0];if(activeSource?.id===undefined||activeSource.windowId!==windowId)throw new Error('CLI_WINDOW_UNBOUND');const source={windowId,tabId:activeSource.id};
    const existing=await d.get('drafts',draftId);if(existing){const contentOf=(value:typeof draft)=>JSON.stringify({type:value.type,title:value.title,markdown:value.markdown,tags:value.tags,media:value.media,videoSource:value.videoSource,sourceUrl:value.sourceUrl,bilibiliCategory:value.bilibiliCategory,articleMode:value.articleMode,bilibiliArticleTopic:value.bilibiliArticleTopic,articleOriginal:value.articleOriginal,coverMediaId:value.coverMediaId});if(contentOf(existing)!==contentOf(draft))throw new Error('CLI_DRAFT_CHANGED');}const stored=existing||await saveDraft(draft,0);const batch=crypto.randomUUID();const entries:Parameters<typeof enqueueCliBatch>[1]=[];
    const settings=normaliseSettings((await chrome.storage.local.get('settings')).settings as Partial<Settings>|undefined);
    let generated:Awaited<ReturnType<typeof textImages>>|undefined;
    for(const target of content.targets){
      const options=content.delivery??{direct:command.command==='publish',draft:command.command==='draft',scheduled:false,time:content.scheduleHours===undefined?{mode:'platform' as const}:{mode:'hours' as const,hours:content.scheduleHours}};
      const route=deliveryFor(target.platform,stored.type,options);
      let reason='',snapshot=stored;
      try{
        if(!['zsxq','jike'].includes(target.platform)&&target.targetId)throw new Error('此平台不接受目标 ID');
        if(!await hasPermission(target.platform,stored.type))throw new Error('站点权限未授予');
        if(route.kind==='draft'&&stored.type==='video'&&target.platform==='channels'&&(!stored.markdown.trim()||stored.media.length!==1||stored.media[0]?.kind!=='video'))throw new Error('视频号自动草稿需要一个视频和非空说明');
        if(route.kind==='direct'&&target.platform!=='jike'||command.command==='publish'&&!content.delivery)throw new Error('CLI 尚未实现目标账号身份核对，暂不直接发布');
        if(route.kind==='direct')validatePublicationOptions(target.platform,stored);
        if(postOverflow(stored,target.platform))throw new Error('正文或标签超限，请先调整内容');
        if(needsTextImages(stored,target.platform)){
          if(!settings.autoTextImages)throw new Error('已关闭自动文字图片，请开启后重新提交或提供图片');
          generated??=await textImages(stored);
          if(!generated.length)throw new Error('文字卡片未生成');
          snapshot={...stored,media:generated};
        }
        adapters[target.platform].validate(snapshot,target.targetId);
      }catch(error){reason=error instanceof Error?error.message:'目标不可用';}
      const operation=route.operation;
      const initial={cliWindowId:windowId,...(route.kind==='draft'?{draftBoxRequested:true as const}:route.kind==='scheduled'?{scheduleRequested:scheduleRequest(route.time)}:{}),...(reason?{status:'failed' as const,progress:'未开始',error:{code:'CLI_TARGET_UNAVAILABLE',message:reason,retrySafe:false}}:{})};
      entries.push([snapshot,target.platform,target.targetId,batch,!reason,operation,source,false,initial]);
    }
    const queued=await enqueueCliBatch({id:content.requestId,digest:ledgerDigest},entries);scheduleDrain();return {requestId:content.requestId,replayed:queued.replayed,tasks:queued.tasks.map(taskSummary)};
  }
  async function handle(r:Request):Promise<unknown> {
    await recovery; const d=await db();
    if('source' in r.payload&&r.payload.source){const originTab=await chrome.tabs.get(r.payload.source.tabId);if(originTab.windowId!==r.payload.source.windowId||(originTab.url!==undefined&&originTab.url.split(/[?#]/)[0]!==chrome.runtime.getURL('workbench.html')))throw new SyncError('SOURCE_WINDOW','来源编辑窗口已变化');}
    switch(r.action) {
      case 'LIST_TARGETS':return listTargets(r.payload.platform,r.payload.query,r.payload.refresh,r.payload.source);
      case 'WORKSPACE': return workspace();
      case 'EXPORT_BACKUP': {const backup=await d.get('backups',r.payload.id);if(!backup)throw new SyncError('BACKUP_MISSING','原稿备份不存在');return {text:backup.text,targetId:backup.targetId,createdAt:backup.createdAt};}
      case 'RESTORE_BACKUP': {const backup=await d.get('backups',r.payload.id);if(!backup)throw new SyncError('BACKUP_MISSING','原稿备份不存在');return exclusive(backup.taskId,async()=>{let current:PublishTask=await task(backup.taskId);current=await cancelZsxqPreparationForRestore(current,backup);return restoreZsxqBackup(current,backup);});}
      case 'SET_PLATFORM_SELECTION': {const selected=normaliseSelection(r.payload.platforms,r.payload.type);await chrome.storage.local.set({['platformSelection_'+r.payload.type]:selected});workspaceChanged();return selected;}
      case 'PREPARE_PUBLICATION':return exclusive(r.payload.id,async()=>{
        let current=await task(r.payload.id);
        const queued=current.status==='queued'&&current.operation==='fill'&&!current.autoRun&&!current.proof;
        if(!['post','article'].includes(current.snapshot.type)||!publicationAvailable(current.platform,current.snapshot.type)||!['queued','filled','failed','ready_for_confirmation'].includes(current.status)||current.status==='queued'&&!queued||current.publicationAttemptedAt||current.supersededByTaskId||current.error?.code==='CANCELLED_FOR_RESTORE'||!queued&&(!current.proof?.bodyDigest||current.tabId===undefined))throw new SyncError('NEEDS_PREPARATION','仅能准备未开始的手动任务或原页完整且从未提交的内容；未知任务只核对。',false);
        validateSyncTitle(current.snapshot.title);if(!queued)await chrome.tabs.get(current.tabId!);
        if(current.operation==='fill'){
          current=await enqueue(current.snapshot,current.platform,current.targetId,crypto.randomUUID(),false,'publish',r.payload.source||current.source,true);
          if(current.snapshot.type==='video'||current.operation!=='publish'||current.publicationAttemptedAt||!['queued','ready_for_confirmation','failed'].includes(current.status))throw new SyncError('UNSAFE_RECOVERY','关联任务已有不确定操作，不能重新准备',false);
          activeTask=current.id;
          if(current.status==='queued'){current=await prepare(current.id,false,true);if(current.status!=='ready_for_confirmation')return current;}
          else current=await updateTask(current.id,[current.status],{status:'ready_for_confirmation',autoRun:false,...(r.payload.source?{source:r.payload.source}:{})});
        }else current=await updateTask(current.id,[current.status],{status:'ready_for_confirmation',autoRun:false,...(r.payload.source?{source:r.payload.source}:{})});
        try{const a=adapters[current.platform];const guard=a.preparePublication?await a.preparePublication(current):(await a.verifyDraft(current),await publicationProbe(current));return updateTask(current.id,['ready_for_confirmation'],{publicationGuard:guard,autoRun:false,error:undefined,progress:'发布准备完成，等待用户验收；尚未提交'});}
        catch(error){await updateTask(current.id,['ready_for_confirmation'],{status:'failed',autoRun:false,error:{...errorValue(error),retrySafe:false},progress:'发布准备未完成，尚未提交'});throw error;}
      });
      case 'CHECK_PUBLICATION': return exclusive(r.payload.id,async()=>{const current=await task(r.payload.id);if(!['post','article'].includes(current.snapshot.type)||!publicationAvailable(current.platform,current.snapshot.type)||!['filled','failed','ready_for_confirmation'].includes(current.status)||current.supersededByTaskId||current.error?.code==='CANCELLED_FOR_RESTORE'||current.publicationAttemptedAt||!current.proof?.bodyDigest||current.tabId===undefined)throw new SyncError('NEEDS_PREPARATION','请先完成内容填写，再检查发布条件；已提交或未知任务仅核对结果。',false);validateSyncTitle(current.snapshot.title);await adapters[current.platform].verifyDraft(current,true);await publicationProbe(current);return {ready:true,checkedAt:Date.now()};});
      case 'SAVE_DRAFT': return saveDraft(r.payload.draft,r.payload.expectedRevision);
      case 'REMOVE_DRAFT': { const tasks=await d.getAll('tasks'); if(tasks.some(t=>t.snapshot.id===r.payload.id && !['draft_saved','filled','submitted','published','failed'].includes(t.status))) throw new SyncError('DRAFT_IN_USE','草稿仍有未结束任务，请保留其图片与正文'); return deleteDraft(r.payload.id); }
      case 'SETTINGS': {const pending=settingsWrite.then(async()=>{const prior=normaliseSettings((await chrome.storage.local.get('settings')).settings as Partial<Settings>|undefined),patch={...r.payload};if(patch.zsxqGroupId!==undefined&&patch.zsxqTargets===undefined&&patch.zsxqGroupId!==prior.zsxqGroupId)patch.zsxqTargets=patch.zsxqGroupId?[patch.zsxqGroupId]:[];const settings=normaliseSettings({...prior,...patch});await chrome.storage.local.set({settings});workspaceChanged();return settings;});settingsWrite=pending.catch(()=>undefined);return pending;}
      case 'REFRESH_ACCOUNTS': return accounts();
      case 'CONNECT': await chrome.tabs.create({url:platformFor(r.payload.platform).home,active:true}); return adapters[r.payload.platform].detectSession();
      case 'ENQUEUE': case 'START_SYNC': {
        const storedDraft=await d.get('drafts',r.payload.draftId); if(!storedDraft) throw new SyncError('DRAFT_MISSING','请先保存本地草稿');
        const settings=((await chrome.storage.local.get('settings')).settings||defaults) as Settings;
        const draft={...storedDraft,tags:mergeTags(settings.fixedTags,storedDraft.tags)};validateSyncTitle(draft.title);if(draft.tags.length>30)throw new SyncError('TAG_LIMIT','固定标签与普通标签合计最多30个'); const batch=crypto.randomUUID();const entries:Parameters<typeof enqueueBatch>[0]=[];
        const choices=((await chrome.storage.local.get('targetOptions')).targetOptions||{}) as Record<string,Array<{id:string;name:string}>>;
        let generated:Awaited<ReturnType<typeof textImages>>|undefined;
        const automatic=r.action==='START_SYNC';
        const delivery=r.action==='START_SYNC'?r.payload.delivery:undefined;
        const draftBox=automatic&&r.payload.draftBox===true;
        if(draftBox&&r.payload.publishPlatforms.length)throw new SyncError('DRAFT_MODE_CONFLICT','上传草稿箱不能同时直接发布');
        if((delivery?deliveryFor('channels',draft.type,delivery).kind==='draft':draftBox)&&draft.type==='video'&&r.payload.platforms.includes('channels')&&(!draft.markdown.trim()||draft.media.length!==1||draft.media[0]?.kind!=='video'))throw new SyncError('CHANNELS_DRAFT_CONTENT','视频号自动存稿需要一条视频和一段可核对的说明，请先补齐；封面可在平台调整');
        if(automatic&&overflowPlatforms(draft,r.payload.platforms).length&&!r.payload.overflow)throw new SyncError('OVERFLOW_CHOICE_REQUIRED','有平台正文与标签超限，请选择跳过或正文转图片。');
        if(r.action==='START_SYNC'&&draft.type!=='video')for(const platform of r.payload.publishPlatforms){validatePublicationOptions(platform,draft);if(!r.payload.platforms.includes(platform)||!publicationAvailable(platform,draft.type))throw new SyncError('PUBLISH_UNIMPLEMENTED','直接发布目标不在已实现的当前选择中');}
        if(!automatic)for(const platform of [...new Set(r.payload.platforms)]) { const targetId=platform==='zsxq'?settings.zsxqGroupId:''; adapters[platform].validate(draft,targetId);if(!await hasPermission(platform,draft.type))throw new SyncError('PERMISSION_REQUIRED',`请先连接${platformFor(platform).name}`); }
        for(const platform of [...new Set(r.payload.platforms)]){
         const targetIds=platform==='zsxq'?normaliseSettings(settings).zsxqTargets!:platform==='jike'?[settings.jikeCircle||'']:[''];
         if(!targetIds.length)throw new SyncError('TARGET_REQUIRED','请选择目标星球');
         for(const targetId of targetIds){
          const route=delivery?deliveryFor(platform,draft.type,delivery):undefined;
          const wantsPublish=route?.kind==='direct'||draft.type!=='video'&&r.action==='START_SYNC'&&r.payload.publishPlatforms.includes(platform);
          if(wantsPublish)validatePublicationOptions(platform,draft);
          if(wantsPublish&&!publicationAvailable(platform,draft.type))throw new SyncError('PUBLISH_UNIMPLEMENTED',`${platformFor(platform).name}此内容类型尚未开放直接发布`);
          const operation=route?.operation??(automatic&&platform==='jike'&&draft.type==='post'?'publish':draftBox?draftOperation(platform,draft.type):draft.type==='video'?'upload':wantsPublish?'publish':capabilityFor(platform,draft.type)?.operation||'fill');
          let snapshot=draft;
          let renderError:unknown;let skipReason='';
          const overflow=automatic?postOverflow(draft,platform):undefined;
          if(overflow){
            if(r.action==='START_SYNC'&&r.payload.overflow==='images'&&overflow.canConvert){try{generated??=await textImages(draft);snapshot=cardSnapshot(draft,generated,platform);}catch(error){skipReason=errorValue(error).message;}}
            else skipReason=overflow.canConvert?`正文和标签共${overflow.length}字符，超过${overflow.limit}上限；按本次选择跳过。`:`标签本身${overflow.tagsLength}字符，超过${overflow.limit}上限；请精简标签，已跳过。`;
          }else if(automatic&&normaliseSettings(settings).autoTextImages&&needsTextImages(draft,platform)){try{generated??=await textImages(draft);snapshot={...draft,media:generated};}catch(error){renderError=error;}}
          const targetName=platform==='zsxq'||platform==='jike'?choices[platform]?.find(o=>o.id===targetId)?.name||targetId:undefined;
          const initial=skipReason?{status:'failed' as const,progress:'已跳过，未打开平台',error:{code:'POST_LIMIT_SKIPPED',message:skipReason,retrySafe:false},targetName}
            :renderError?{status:'failed' as const,progress:'文字图片未生成，其他平台继续',error:{code:'TEXT_IMAGE_FAILED',message:errorValue(renderError).message,retrySafe:true},targetName}
            :{status:'queued' as const,targetName};
          entries.push([snapshot,platform,targetId,batch,automatic&&!skipReason&&!renderError,operation,r.payload.source,false,{...initial,...(route?route.kind==='draft'?{draftBoxRequested:true as const}:route.kind==='scheduled'?{scheduleRequested:scheduleRequest(route.time)}:{}:draftBox?{draftBoxRequested:true as const,...(usesScheduleFallback(platform)?{scheduleRequested:{hours:r.payload.scheduleHours}}:{})}:{})}]);
         }
        }
        const tasks=await enqueueBatch(entries);
        if(automatic)scheduleDrain();return tasks;
      }
      case 'CONTINUE_QUEUE': {for(const t of await d.getAll('tasks'))if(['queued','ready_for_confirmation'].includes(t.status)&&t.operation!=='publish')await updateTask(t.id,[t.status],{autoRun:true,source:r.payload.source||t.source});scheduleDrain();return;}
      case 'PREPARE': return prepare(r.payload.id);
      case 'CONFIRM_SAVE': return confirm(r.payload.id);
      case 'VERIFY': return verify(r.payload.id,r.payload.source);
      case 'RETRY': { const t=await task(r.payload.id);if(t.status!=='failed'||!t.error?.retrySafe||t.supersededByTaskId||t.publicationAttemptedAt||t.proof?.uploadedMediaIds?.length)throw new SyncError('UNSAFE_RETRY','此任务不能安全重试，请先核对平台结果',false);if(['bilibili','x'].includes(t.platform)&&t.error.code==='PAGE_LOAD_FAILED'){const linked=await enqueue(t.snapshot,t.platform,t.targetId,crypto.randomUUID(),true,t.operation,r.payload.source||t.source);scheduleDrain();return linked;}const retried=await updateTask(t.id,['failed'],{status:'queued',autoRun:true,attemptId:crypto.randomUUID(),progress:'等待自动重新填写',error:undefined,source:r.payload.source||t.source});scheduleDrain();return retried; }
      case 'RECOVER_FILL':return exclusive(r.payload.id,async()=>{const current=await task(r.payload.id);if(!['unknown','failed'].includes(current.status)||current.status==='failed'&&current.error?.code!=='FILL_UNCONFIRMED'||current.supersededByTaskId||!['fill','publish'].includes(current.operation||'')||current.publicationAttemptedAt||!adapters[current.platform].recoverEditor)throw new SyncError('UNSAFE_RECOVERY','此任务只能核对原结果',false);const result=await adapters[current.platform].recoverEditor!(current,r.payload.videoMetadata);return updateTask(current.id,['unknown','failed','preparing'],{status:current.operation==='publish'?'ready_for_confirmation':'filled',autoRun:false,progress:current.platform==='x'&&current.error?.code==='MEDIA_IDENTITY'?'原页正文、图片及顺序已只读核对；尚未发布':'原媒体已核对，空字段已补填；尚未发布',proof:result.proof,evidence:result.evidence,error:undefined});});
      case 'RESUME_PUBLICATION': {return exclusive(r.payload.id,async()=>{const current=await task(r.payload.id);if(current.snapshot.type==='video'||current.operation!=='publish'||!['failed','ready_for_confirmation'].includes(current.status)||current.publicationAttemptedAt||current.supersededByTaskId||current.error?.code==='CANCELLED_FOR_RESTORE')throw new SyncError('UNSAFE_RETRY','只有尚未点击发布的准备任务可以继续，已提交或未知结果不能重发',false);if(!current.proof?.bodyDigest||current.tabId===undefined)throw new SyncError('NEEDS_PREPARATION','此任务尚未完成填写，请重新准备后发布；原失败原因已保留',false);await updateTask(current.id,[current.status],{status:'ready_for_confirmation',error:undefined,source:r.payload.source||current.source,progress:'只读核对原页后继续发布'});return publish(current.id,true);});}
      case 'CONFIRM_PUBLICATION_RESULT': {
        const current=await task(r.payload.id);if(current.snapshot.type==='video'||current.operation!=='publish'||!['unknown','submitted','failed'].includes(current.status))throw new SyncError('TASK_STATE','当前任务无需人工发布结果确认');
        const result=new URL(r.payload.url);const origins=[platformFor(current.platform).origin,...(current.platform==='bilibili'?['https://t.bilibili.com','https://www.bilibili.com']:[]),...(current.platform==='xiaohongshu'?['https://www.xiaohongshu.com']:[]),...(current.platform==='douyin'?['https://www.douyin.com']:[]),...(current.platform==='kuaishou'?['https://www.kuaishou.com']:[])];
        if(!origins.includes(result.origin)||result.username||result.password)throw new SyncError('RESULT_ORIGIN','请填写此目标平台的正常结果链接');
        const id=current.platform==='weixin'?(result.pathname.match(/^\/s\/([A-Za-z0-9_-]+)$/)?.[1]||(result.pathname==='/s'&&result.searchParams.get('__biz')&&result.searchParams.get('mid')?[result.searchParams.get('__biz'),result.searchParams.get('mid'),result.searchParams.get('idx')||'1'].join(':'):'')):result.pathname.match(/\/(?:post|status|topic|topic_detail|opus|explore|discovery\/item|video|short-video|photo)\/([A-Za-z0-9_-]+)/)?.[1]||['id','topicId','noteId','feedId','objectId'].map(k=>result.searchParams.get(k)).find(Boolean);
        if(r.payload.visibility==='public'&&(!id||id.length<5||/\/(?:create|edit|publish|upload|draft)(?:[/?]|$)/i.test(result.pathname)||id===current.targetId))throw new SyncError('RESULT_ID','已公开需要具体内容的详情链接，不能使用平台首页');
        const url=safeUrl(result.href),checkedAt=Date.now();const confirmed=await updateTask(current.id,[current.status],{status:r.payload.visibility==='public'?'published':'submitted',progress:r.payload.visibility==='public'?'用户已人工核对发布内容与媒体':'用户确认平台已接收，审核或处理尚未完成',publicationResult:{id:id||'',url,visibility:r.payload.visibility,checkedAt},evidence:{kind:r.payload.visibility==='public'?'publication_result':'publication_receipt',checkedAt,...(r.payload.visibility==='public'?{title:current.snapshot.title,bodyMatched:true,mediaCount:current.snapshot.media.length,mediaMatched:true}:{}),url,contentId:id||'',verificationSource:'user',notice:'用户通过人工确认表单核对结果'},error:undefined});if(confirmed.status==='published')await restoreOriginal(confirmed);await pruneHistory();return confirmed;
      }
      case 'OPEN_TASK': {
        const t=await task(r.payload.id);
        if(t.tabId) {try{const tab=await chrome.tabs.get(t.tabId);if(tab.url&&platformOrigins(t.platform,t.snapshot.type).includes(new URL(tab.url).origin)){await chrome.tabs.update(t.tabId,{active:true});return;}}catch{}}
        const url=t.publicationResult?.url||(t.platform==='zsxq'?(t.snapshot.type==='post'?`https://wx.zsxq.com/group/${t.targetId}`:`https://wx.zsxq.com/article?groupId=${t.targetId}`):t.platform==='bilibili'&&t.snapshot.type==='post'?'https://t.bilibili.com/':t.platform==='xiaohongshu'?'https://creator.xiaohongshu.com/new/note-manager':platformFor(t.platform).home);
        await chrome.tabs.create({url,active:true});return;

      }
    }
  }
  chrome.runtime.onMessage.addListener((message,sender,reply)=>{
    if(message?.channel!=='ling-sync')return false;
    if(!trustedUi(sender,chrome.runtime.id)){reply({ok:false,error:{code:'UNTRUSTED_SENDER',message:'只允许灵同步页面发起操作'}});return false;}
    const parsed=RequestSchema.safeParse(message);if(!parsed.success){reply({ok:false,error:{code:'INVALID_MESSAGE',message:'请求格式无效'}});return false;}
    const call=parsed.data.action==='PAIR_CLI'?(sender.tab?.windowId===undefined?Promise.reject(new SyncError('CLI_WINDOW_INVALID','请从目标窗口的工作台配对')):pairCli(parsed.data.payload.code,sender.tab.windowId).then(value=>{void pollCli(executeCli);return value;})):parsed.data.action==='UNPAIR_CLI'?unpairCli():handle(parsed.data);
    call.then(value=>reply({ok:true,value}),error=>reply({ok:false,error:errorValue(error)}));return true;
  });
  chrome.action?.onClicked?.addListener(tab=>{if(tab.windowId!==undefined)void openWorkbench(tab.windowId).catch(error=>log('workbench_open_failed',errorValue(error).message));});
  chrome.runtime.onInstalled.addListener(()=>{
    void chrome.alarms.create('reconcile',{periodInMinutes:1});
  });
  chrome.runtime.onStartup.addListener(()=>{void chrome.alarms.create('reconcile',{periodInMinutes:1});void chrome.alarms.create('cli-bridge',{periodInMinutes:0.5});});
  chrome.alarms.onAlarm.addListener(alarm=>{if(alarm.name==='reconcile')scheduleDrain();if(alarm.name==='cli-bridge')void pollCli(executeCli);});
  void recovery.then(scheduleDrain);
  chrome.permissions.onRemoved.addListener(()=>{void log('permission_removed','用户取消站点访问；后续任务会重新检查权限');});
  chrome.windows.onRemoved.addListener(windowId=>{void invalidateCliWindow(windowId);});
  chrome.tabs.onRemoved.addListener(tabId=>{void (async()=>{
    await recovery;
    for(const t of await (await db()).getAll('tasks')) if(t.tabId===tabId) {
      const status=t.status==='preparing'&&t.videoUpload?videoHandoffStatus(t.videoUpload):t.status==='saving_draft'||t.status==='publishing'||t.status==='preparing'&&(t.snapshot.type==='video'||!!t.proof?.uploadedMediaIds?.length)?'unknown':['preparing','ready_for_confirmation'].includes(t.status)?'failed':t.status;
      // A terminal failure/unknown already has a meaningful cause. Closing its
      // page only removes the page reference; never turn it into a safe retry.
      const interrupted=status!==t.status;
      const handedOffProgress=t.videoUpload?.attachedAt!==undefined?'X 编辑页已关闭，已载入的视频请在平台核对':status==='upload_started'?'平台页已关闭，完整上传结果尚未核对；不会重传':undefined;
      await updateTask(t.id,[t.status],{tabId:undefined,status,...(handedOffProgress?{progress:handedOffProgress}:{}),...(interrupted&&!handedOffProgress?{progress:status==='unknown'?'任务页关闭，平台操作结果待核对':'任务页已关闭，可重新填写',error:{code:'TAB_CLOSED',message:'任务标签页被关闭',retrySafe:status==='failed'}}:{})}).then(restoreOriginal).catch(()=>{});
    }
  })().catch(()=>{});});
});

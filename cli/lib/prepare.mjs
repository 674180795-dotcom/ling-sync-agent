import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open, realpath, stat } from 'node:fs/promises';
import path from 'node:path';

const platforms = new Set(['weixin','zsxq','jike','douyin','kuaishou','channels','bilibili','x','xiaohongshu']);
const mimes = {'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif','.mp4':'video/mp4','.mov':'video/quicktime','.webm':'video/webm'};
export class CliError extends Error { constructor(code,message,retryable=false){super(message);this.code=code;this.retryable=retryable;} }
export const stable = value => Array.isArray(value) ? `[${value.map(stable).join(',')}]` : value&&typeof value==='object' ? `{${Object.keys(value).sort().map(k=>`${JSON.stringify(k)}:${stable(value[k])}`).join(',')}}` : JSON.stringify(value);
export const digest = value => createHash('sha256').update(stable(value)).digest('hex');
function rejectExtra(object,allowed){if(Object.keys(object).some(key=>!allowed.includes(key)))throw new CliError('UNKNOWN_FIELD','输入包含未识别字段，请检查拼写');}
async function fileHash(file){const h=createHash('sha256');for await(const chunk of createReadStream(file))h.update(chunk);return h.digest('hex');}
/** Resolve files and freeze all bytes/targets before preview or queueing. */
export async function prepare(input,{baseDir=process.cwd()}={}){
 if(!input||typeof input!=='object'||Array.isArray(input))throw new CliError('INVALID_INPUT','输入必须是 JSON 对象');
 rejectExtra(input,['requestId','type','title','markdown','tags','targets','attachments','delivery','scheduleHours','videoSource','sourceUrl','bilibiliCategory','articleMode','bilibiliArticleTopic','articleOriginal']);
 if(!/^[A-Za-z0-9._:-]{1,128}$/.test(input.requestId||'')||['__proto__','constructor','prototype'].includes(input.requestId))throw new CliError('INVALID_REQUEST_ID','requestId 须为 1–128 位字母、数字或 . _ : -');
 if(!['post','article','video'].includes(input.type))throw new CliError('INVALID_TYPE','type 必须是 post、article 或 video');
 if(typeof input.title!=='string'||input.title.length>20||typeof input.markdown!=='string'||input.markdown.length>500000)throw new CliError('INVALID_CONTENT','标题最多 20 字，正文须为字符串且最多 500000 字符');
 if(!Array.isArray(input.targets)||!input.targets.length||input.targets.length>100)throw new CliError('INVALID_TARGETS','必须明确提供目标平台及目标');
 const keys=new Set();const targets=input.targets.map(target=>{
  if(target&&typeof target==='object')rejectExtra(target,['platform','targetId']);
  if(!target||!platforms.has(target.platform)||typeof target.targetId!=='string'||target.targetId.length>100)throw new CliError('INVALID_TARGET','每个目标须指定有效 platform 和 targetId，默认目标可用空字符串');
  if(target.platform==='zsxq'&&!/^\d{5,30}$/.test(target.targetId))throw new CliError('INVALID_TARGET','知识星球须指定明确的星球 ID');
  const key=`${target.platform}\u0000${target.targetId}`;if(keys.has(key))throw new CliError('DUPLICATE_TARGET','目标重复');keys.add(key);return {platform:target.platform,targetId:target.targetId};
 });
 if(!Array.isArray(input.attachments)||input.attachments.length>50)throw new CliError('INVALID_ATTACHMENTS','attachments 须为有序数组，最多 50 个');
 const attachments=[];
 for(const a of input.attachments){
  if(a&&typeof a==='object')rejectExtra(a,['path','kind']);
  if(!a||typeof a.path!=='string'||!['image','video','cover'].includes(a.kind))throw new CliError('INVALID_ATTACHMENT','附件须包含 path 和 kind');
  let file,info;try{file=await realpath(path.resolve(baseDir,a.path));info=await stat(file);}catch{throw new CliError('FILE_NOT_FOUND',`附件不可读取：${a.path}`);}
  const mime=mimes[path.extname(file).toLowerCase()];if(path.basename(file).length>250)throw new CliError('INVALID_ATTACHMENT','附件名称过长');if(!info.isFile()||!mime||!(a.kind==='video'?mime.startsWith('video/'):mime.startsWith('image/')))throw new CliError('INVALID_ATTACHMENT','附件类型与扩展名不匹配');
  const max=a.kind==='video'?1024**3:15*1024**2;if(!info.size||info.size>max)throw new CliError('FILE_SIZE','图片最多 15 MiB，视频最多 1 GiB');
  const fd=await open(file,'r');let head;try{head=Buffer.alloc(16);await fd.read(head,0,16,0);}finally{await fd.close();}
  const valid=mime==='image/png'?head.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):mime==='image/jpeg'?head[0]===255&&head[1]===216&&head[2]===255:mime==='image/gif'?head.subarray(0,3).toString()==='GIF':mime==='image/webp'?head.subarray(0,4).toString()==='RIFF'&&head.subarray(8,12).toString()==='WEBP':mime==='video/webm'?head.subarray(0,4).equals(Buffer.from([26,69,223,163])):['ftyp','moov','wide','mdat'].includes(head.subarray(4,8).toString());
  if(!valid)throw new CliError('INVALID_ATTACHMENT','附件内容与声明类型不符');
  attachments.push({path:file,name:path.basename(file),kind:a.kind,mime,bytes:info.size,sha256:await fileHash(file)});
 }
 if(input.type==='video'&&attachments.filter(a=>a.kind==='video').length!==1)throw new CliError('VIDEO_REQUIRED','视频任务须提供且只提供一个视频');
 if(input.type!=='video'&&attachments.some(a=>a.kind==='video'))throw new CliError('INVALID_ATTACHMENT','非视频内容不能携带视频附件');
 const tags=input.tags??[];if(!Array.isArray(tags)||tags.length>30||tags.some(t=>typeof t!=='string'||t.length>100))throw new CliError('INVALID_TAGS','tags 须为不超过 30 个字符串的数组');
 const options={};
 if(input.delivery!==undefined){
  const delivery=input.delivery;
  if(input.scheduleHours!==undefined||!delivery||typeof delivery!=='object'||Array.isArray(delivery))throw new CliError('INVALID_OPTION','delivery 与 scheduleHours 只能选其一');
  rejectExtra(delivery,['direct','draft','scheduled','time'],'delivery');
  const {direct,draft,scheduled,time}=delivery;
  if([direct,draft,scheduled].some(value=>typeof value!=='boolean')||!(direct||draft||scheduled)||!time||typeof time!=='object'||Array.isArray(time))throw new CliError('INVALID_OPTION','delivery 需要三个发布选项和定时时间');
  const {mode,hours,time:clock}=time;
  if(mode==='platform')rejectExtra(time,['mode'],'delivery.time');
  else if(mode==='hours'&&Number.isInteger(hours)&&hours>=2&&hours<=720)rejectExtra(time,['mode','hours'],'delivery.time');
  else if(mode==='clock'&&typeof clock==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(clock))rejectExtra(time,['mode','time'],'delivery.time');
  else throw new CliError('INVALID_OPTION','定时须使用平台默认、2 到 720 小时或 HH:mm');
  options.delivery=delivery;
 }
 if(input.scheduleHours!==undefined){if(!Number.isInteger(input.scheduleHours)||input.scheduleHours<2||input.scheduleHours>720)throw new CliError('INVALID_OPTION','scheduleHours 须为 2 到 720 的整数');options.scheduleHours=input.scheduleHours;}for(const key of ['videoSource','sourceUrl','bilibiliCategory','articleMode','bilibiliArticleTopic'])if(input[key]!==undefined){if(typeof input[key]!=='string')throw new CliError('INVALID_OPTION',`${key} 须为字符串`);options[key]=input[key];}
 if(options.videoSource&&!['original','repost'].includes(options.videoSource)||options.articleMode&&!['auto','images'].includes(options.articleMode))throw new CliError('INVALID_OPTION','来源或文章模式不支持');
 if(input.articleOriginal!==undefined){if(typeof input.articleOriginal!=='boolean')throw new CliError('INVALID_OPTION','articleOriginal 须为布尔值');options.articleOriginal=input.articleOriginal;}
 const content={type:input.type,title:input.title,markdown:input.markdown,tags,targets,attachments,...options};return {requestId:input.requestId,digest:digest(content),...content};
}

import {createServer} from 'node:http';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {mkdir,open,readFile,rename,stat} from 'node:fs/promises';
import path from 'node:path';

const random=()=>randomBytes(32).toString('hex');
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
async function atomic(file,value){const tmp=`${file}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;const fd=await open(tmp,'wx',0o600);try{await fd.writeFile(JSON.stringify(value));await fd.sync();}finally{await fd.close();}await rename(tmp,file);const dir=await open(path.dirname(file),'r');try{await dir.sync();}finally{await dir.close();}}
async function readJson(file,fallback){try{return JSON.parse(await readFile(file,'utf8'));}catch(e){if(e.code==='ENOENT')return fallback;throw e;}}
/** HTTP is confined to IPv4 loopback; secrets are stored with user-only filesystem access. */
export async function createBridge({directory,port=37187}={}){
 if(!directory)throw new Error('directory required');await mkdir(directory,{recursive:true,mode:0o700});
 const credentialFile=path.join(directory,'credentials.json'),stateFile=path.join(directory,'requests.json');
 let credentials,state,initializationError;let initializedResolve;const initialized=new Promise(resolve=>{initializedResolve=resolve;});
 let pair;let serial=Promise.resolve();const mutate=fn=>{const op=serial.then(async()=>{const result=await fn();await atomic(stateFile,state);return result;});serial=op.catch(()=>{});return op;};
 const server=createServer(async(req,res)=>{
  await initialized;if(initializationError){res.writeHead(503);return res.end();}
  const origin=req.headers.origin;const pathname=new URL(req.url,'http://127.0.0.1').pathname;
  const json=(status,body)=>{res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff',...(origin&&origin===credentials.extensionOrigin?{'access-control-allow-origin':origin,'vary':'Origin'}:{})});res.end(JSON.stringify(body));};
  const fail=(status,code,message)=>json(status,{ok:false,error:{code,message,retryable:false}});
  if(req.socket.remoteAddress!=='127.0.0.1'&&req.socket.remoteAddress!=='::ffff:127.0.0.1')return fail(403,'LOOPBACK_REQUIRED','仅允许本机访问');
  if(req.method==='OPTIONS'){const pairing=pathname==='/v1/pair'&&origin&&/^chrome-extension:\/\/[a-p]{32}$/.test(origin);if(!origin||origin!==credentials.extensionOrigin&&!pairing)return fail(403,'ORIGIN_DENIED','来源未配对');res.writeHead(204,{'access-control-allow-origin':origin,'access-control-allow-methods':'GET, POST','access-control-allow-headers':'authorization, content-type','vary':'Origin'});return res.end();}
  let body={};if(req.method==='POST'){try{const chunks=[];let size=0;for await(const part of req){size+=part.length;if(size>1024*1024)throw new Error('too large');chunks.push(part);}body=JSON.parse(Buffer.concat(chunks).toString()||'{}');}catch{return fail(400,'INVALID_JSON','请求格式或大小不正确');}}
  const token=(req.headers.authorization||'').replace(/^Bearer /,'');const client=!origin&&equal(token,credentials.clientToken);const extension=origin===credentials.extensionOrigin&&equal(token,credentials.extensionToken);
  try{
   if(pathname==='/v1/pair'&&req.method==='POST'){
    if(!origin||!/^chrome-extension:\/\/[a-p]{32}$/.test(origin)||!pair||Date.now()>pair.expiresAt||!equal(body.code,pair.code)||!Number.isInteger(body.windowId)||body.windowId<0)return fail(403,'PAIR_DENIED','配对码无效或已过期');
    credentials={...credentials,extensionOrigin:origin,extensionToken:random(),windowId:body.windowId,bindingId:random()};pair=undefined;await atomic(credentialFile,credentials);res.writeHead(200,{'content-type':'application/json','cache-control':'no-store','access-control-allow-origin':origin,'vary':'Origin'});return res.end(JSON.stringify({ok:true,value:{token:credentials.extensionToken,windowId:credentials.windowId}}));
   }
   if(extension&&pathname==='/v1/unpair'&&req.method==='POST'){const oldOrigin=credentials.extensionOrigin;delete credentials.extensionOrigin;delete credentials.extensionToken;delete credentials.windowId;delete credentials.bindingId;await atomic(credentialFile,credentials);res.writeHead(200,{'content-type':'application/json','cache-control':'no-store','access-control-allow-origin':oldOrigin,'vary':'Origin'});return res.end(JSON.stringify({ok:true,value:true}));}
   if(client&&pathname==='/v1/pair-code'&&req.method==='POST'){pair={code:random(),expiresAt:Date.now()+5*60*1000};return json(200,{ok:true,value:{code:pair.code,expiresAt:pair.expiresAt}});}
   if(client&&pathname==='/v1/shutdown'&&req.method==='POST'){json(200,{ok:true,value:true});setImmediate(()=>server.close());return;}
   if(client&&pathname==='/v1/info'&&req.method==='GET')return json(200,{ok:true,value:{paired:!!credentials.extensionToken,windowId:credentials.windowId??null}});
   if(client&&pathname==='/v1/previews'&&req.method==='POST'){
    if(typeof body.requestId!=='string'||!/^[A-Za-z0-9._:-]{1,128}$/.test(body.requestId)||['__proto__','constructor','prototype'].includes(body.requestId)||typeof body.digest!=='string'||!/^[a-f0-9]{64}$/.test(body.digest))return fail(400,'INVALID_REQUEST','预览标识或摘要无效');
    const result=await mutate(()=>{const existing=state.requests[body.requestId];if(existing&&(existing.digest!==body.digest||existing.command!=='publish'))return false;state.previews[body.requestId]={digest:body.digest,bindingId:credentials.bindingId,expiresAt:Date.now()+24*60*60*1000};return true;});return result?json(200,{ok:true,value:true}):fail(409,'REQUEST_CONFLICT','请求标识已用于不同内容');
   }
   if(client&&pathname==='/v1/requests'&&req.method==='POST'){
    if(typeof body.requestId!=='string'||!/^[A-Za-z0-9._:-]{1,128}$/.test(body.requestId)||['__proto__','constructor','prototype'].includes(body.requestId)||typeof body.digest!=='string'||!/^[a-f0-9]{64}$/.test(body.digest)||!['draft','publish','status','verify','capabilities','doctor'].includes(body.command))return fail(400,'INVALID_REQUEST','请求标识、摘要或命令无效');
    if(!credentials.extensionToken||!credentials.bindingId)return fail(409,'NOT_PAIRED','请先配对目标窗口');
    const result=await mutate(()=>{const old=state.requests[body.requestId];if(old){if(old.digest!==body.digest||old.command!==body.command)return {conflict:true};return {item:old,replayed:true};}if(body.command==='publish'){const preview=state.previews[body.requestId];if(!preview||preview.digest!==body.digest||preview.bindingId!==credentials.bindingId||preview.expiresAt<Date.now())return {previewRequired:true};delete state.previews[body.requestId];}const item={requestId:body.requestId,digest:body.digest,command:body.command,payload:body.payload,bindingId:credentials.bindingId,state:'queued',createdAt:Date.now()};state.requests[item.requestId]=item;return {item,replayed:false};});
    if(result.conflict)return fail(409,'REQUEST_CONFLICT','请求标识已用于不同内容');if(result.previewRequired)return fail(409,'PREVIEW_REQUIRED','请先生成并确认当前内容的发布预览');return json(200,{ok:true,value:result});
   }
   if(client&&pathname.startsWith('/v1/requests/')&&req.method==='GET'){const id=decodeURIComponent(pathname.slice('/v1/requests/'.length));const item=state.requests[id];return item?json(200,{ok:true,value:item}):fail(404,'REQUEST_NOT_FOUND','请求不存在');}
   if(extension&&pathname.startsWith('/v1/media/')&&req.method==='GET'){
    const parts=pathname.slice('/v1/media/'.length).split('/');const id=decodeURIComponent(parts[0]||'');const index=Number(parts[1]);const url=new URL(req.url,'http://127.0.0.1');const offset=Number(url.searchParams.get('offset'));const size=Number(url.searchParams.get('size'));const item=state.requests[id];const media=item?.payload?.attachments?.[index];
    if(!item||item.state!=='dispatched'||!Number.isInteger(index)||!media||!Number.isInteger(offset)||offset<0||!Number.isInteger(size)||size<1||size>768*1024||offset>=media.bytes)return fail(400,'MEDIA_RANGE','附件范围无效');
    const info=await stat(media.path);if(!info.isFile()||info.size!==media.bytes)return fail(409,'MEDIA_CHANGED','附件已变化，不能继续');
    const file=await open(media.path,'r');try{const data=Buffer.alloc(Math.min(size,media.bytes-offset));const result=await file.read(data,0,data.length,offset);return json(200,{ok:true,value:{offset,bytes:result.bytesRead,data:data.subarray(0,result.bytesRead).toString('base64')}});}finally{await file.close();}
   }
   if(extension&&pathname==='/v1/poll'&&req.method==='POST'){
    if(body.windowId!==credentials.windowId)return fail(409,'WINDOW_CHANGED','窗口绑定已变化，请重新配对');
    const item=await mutate(()=>{let item;for(const candidate of Object.values(state.requests)){if(candidate.state!=='queued')continue;if(candidate.bindingId!==credentials.bindingId){candidate.state='failed';candidate.error={code:'WINDOW_BINDING_CHANGED',message:'原窗口绑定已变化，请核对后使用新请求',retryable:false};candidate.completedAt=Date.now();continue;}item=candidate;break;}if(item){item.state='dispatched';item.dispatchedAt=Date.now();}return item||null;});return json(200,{ok:true,value:item});
   }
   if(extension&&pathname==='/v1/complete'&&req.method==='POST'){
    const result=await mutate(()=>{const item=state.requests[body.requestId];if(!item||item.state!=='dispatched'||item.digest!==body.digest)return false;item.state=body.ok?'completed':'failed';item.result=body.result;item.error=body.error;item.completedAt=Date.now();return true;});return result?json(200,{ok:true,value:true}):fail(409,'REQUEST_STATE','任务状态或摘要不匹配');
   }
   return fail(403,'AUTH_REQUIRED','桥接未授权');
  }catch{return fail(500,'BRIDGE_ERROR','桥接处理失败');}
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
 try{
  credentials=await readJson(credentialFile,null);if(!credentials){credentials={clientToken:random()};await atomic(credentialFile,credentials);}
  state=await readJson(stateFile,{requests:{}});state.requests=Object.assign(Object.create(null),state.requests);state.previews=Object.assign(Object.create(null),state.previews||{});for(const item of Object.values(state.requests))if(item.state==='dispatched'){item.state='unknown';item.error={code:'BRIDGE_INTERRUPTED',message:'桥接中断，请按原任务核对，禁止重发',retryable:false};}await atomic(stateFile,state);
 }catch(error){initializationError=error;server.close();throw error;}finally{initializedResolve();}
 return {server,address:server.address(),clientToken:credentials.clientToken,close:()=>new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()))};
}

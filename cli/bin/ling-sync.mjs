#!/usr/bin/env node
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import os from 'node:os';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {prepare,digest,CliError} from '../lib/prepare.mjs';import {createBridge} from '../lib/bridge.mjs';
const directory=process.env.LING_SYNC_HOME||path.join(os.homedir(),'.ling-sync');const root='http://127.0.0.1:37187';const argv=process.argv.slice(2);const command=argv.shift();
const output=(value,exit=0)=>{process.stdout.write(JSON.stringify(value)+'\n');process.exitCode=exit;};
async function credentials(){try{return JSON.parse(await readFile(path.join(directory,'credentials.json'),'utf8'));}catch{throw new CliError('BRIDGE_NOT_RUNNING','请先运行 ling-sync bridge start',true);}}
async function call(route,{method='GET',body}={}){const {clientToken}=await credentials();let response;try{response=await fetch(root+route,{method,headers:{authorization:`Bearer ${clientToken}`,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(3000)});}catch{throw new CliError('BRIDGE_NOT_RUNNING','本机桥接未运行，请运行 ling-sync bridge start',true);}const result=await response.json();if(!result.ok)throw new CliError(result.error.code,result.error.message,result.error.retryable);return result.value;}
async function inputFile(file){let raw;if(file==='-'||!file){const chunks=[];let size=0;for await(const b of process.stdin){size+=b.length;if(size>2*1024*1024)throw new CliError('INPUT_TOO_LARGE','JSON 输入超过 2 MiB');chunks.push(b);}raw=Buffer.concat(chunks).toString();}else{raw=await readFile(file,'utf8');if(Buffer.byteLength(raw)>2*1024*1024)throw new CliError('INPUT_TOO_LARGE','JSON 输入超过 2 MiB');}try{return JSON.parse(raw);}catch{throw new CliError('INVALID_JSON','输入不是有效 JSON');}}
async function enqueue(command,payload,requestId,hash){const result=await call('/v1/requests',{method:'POST',body:{requestId,digest:hash,command,payload}});return result;}
async function waitFor(id,ms=45000){const deadline=Date.now()+ms;do{const item=await call('/v1/requests/'+encodeURIComponent(id));if(['completed','failed','unknown'].includes(item.state))return item;await new Promise(r=>setTimeout(r,500));}while(Date.now()<deadline);return await call('/v1/requests/'+encodeURIComponent(id));}
async function remote(command,payload={}){const info=await call('/v1/info');if(!info.paired)throw new CliError('NOT_PAIRED','请先从目标 Ego 窗口完成配对');const id=randomUUID();await enqueue(command,payload,id,digest({command,payload}));const item=await waitFor(id);if(item.state!=='completed')throw new CliError(item.error?.code||'EXTENSION_UNAVAILABLE',item.error?.message||'扩展未及时响应，请核对窗口与配对状态',true);return item.result;}
try{
 if(command==='__serve'){await createBridge({directory});}
 else if(command==='bridge'&&argv[0]==='start'){
  try{const info=await call('/v1/info');output({ok:true,value:{running:true,...info}});}catch(e){if(e.code!=='BRIDGE_NOT_RUNNING')throw e;const child=spawn(process.execPath,[fileURLToPath(import.meta.url),'__serve'],{detached:true,stdio:'ignore',env:process.env});child.unref();let info;for(let i=0;i<40;i++){await new Promise(r=>setTimeout(r,100));try{info=await call('/v1/info');break;}catch{}}if(!info)throw new CliError('BRIDGE_START_FAILED','本机桥接未能启动');output({ok:true,value:{running:true,...info}});}
 }
 else if(command==='bridge'&&argv[0]==='stop'){await call('/v1/shutdown',{method:'POST',body:{}});output({ok:true,value:{running:false}});}
 else if(command==='pair'){const value=await call('/v1/pair-code',{method:'POST',body:{}});output({ok:true,value:{...value,instruction:'在所选 Ego 窗口的灵同步设置中输入配对码'}});}
 else if(command==='draft'||command==='publish'){
  const file=argv.find(a=>!a.startsWith('--'));const confirmIndex=argv.indexOf('--confirm');const confirmation=confirmIndex>=0?argv[confirmIndex+1]:undefined;const input=await inputFile(file);const content=await prepare(input,{baseDir:file&&file!=='-'?path.dirname(path.resolve(file)):process.cwd()});
  if(command==='publish'&&!confirmation){const capabilities=await remote('capabilities');const availability=content.targets.map(t=>{const platform=capabilities.platforms.find(p=>p.id===t.platform);return {...t,permission:!!platform?.permission,...(platform?.types.find(x=>x.type===content.type)||{available:false,publish:'unavailable'})};});await call('/v1/previews',{method:'POST',body:{requestId:content.requestId,digest:content.digest}});output({ok:true,value:{stage:'preview',...content,availability,confirmation:content.digest}});}
  else {const info=await call('/v1/info');if(!info.paired)throw new CliError('NOT_PAIRED','请先从目标 Ego 窗口完成配对');if(command==='publish'&&confirmation!==content.digest)throw new CliError('CONFIRMATION_MISMATCH','确认摘要与当前内容、媒体或目标不一致');const result=await enqueue(command,content,content.requestId,content.digest);const state=await waitFor(content.requestId);output({ok:true,value:{replayed:result.replayed,...state}});}
 }
 else if(command==='status'||command==='verify'||command==='capabilities'||command==='doctor'){
  const target=argv[0];if(['status','verify'].includes(command)&&!target)throw new CliError('ARGUMENT_REQUIRED','请提供任务 ID 或请求 ID');
  if(command==='verify'&&target?.startsWith('request:'))throw new CliError('TASK_ID_REQUIRED','核对请提供具体平台任务 ID');
  const payload=target?{id:target}:{};output({ok:true,value:await remote(command,payload)});
 }
 else throw new CliError('USAGE','用法：ling-sync bridge start|stop | pair | doctor | capabilities | draft FILE|- | publish FILE|- [--confirm 摘要] | status ID | verify ID');
}catch(e){output({ok:false,error:{code:e.code||'OPERATION_FAILED',message:e instanceof Error?e.message:'操作失败',retryable:!!e.retryable}},1);}

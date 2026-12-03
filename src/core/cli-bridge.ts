/** Local CLI transport. Pairing is initiated only from the extension's own workbench. */
const root='http://127.0.0.1:37187';
type Pair={token:string;windowId:number};
type Command={requestId:string;digest:string;command:string;payload:unknown};
type Executor=(command:Command,windowId:number,media:(index:number,offset:number,size:number)=>Promise<Uint8Array>)=>Promise<unknown>;
let active:Promise<void>|undefined;
async function json(url:string,options:RequestInit={}){
 const response=await fetch(root+url,{...options,cache:'no-store',signal:AbortSignal.timeout(15000)});const value=await response.json();if(!response.ok||!value?.ok)throw new Error(value?.error?.code||'CLI_BRIDGE_UNAVAILABLE');return value.value;
}
export async function pairCli(code:string,windowId:number){
 if(!/^[a-f0-9]{64}$/.test(code)||!Number.isInteger(windowId)||windowId<0)throw new Error('CLI_PAIR_INVALID');
 const window=await chrome.windows.get(windowId);if(window.id!==windowId)throw new Error('CLI_WINDOW_INVALID');
 const result=await json('/v1/pair',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({code,windowId})}) as Pair;
 if(!/^[a-f0-9]{64}$/.test(result.token)||result.windowId!==windowId)throw new Error('CLI_PAIR_INVALID');
 await chrome.storage.local.set({cliPair:result});await chrome.storage.session.set({cliBoundWindow:windowId});await chrome.alarms.create('cli-bridge',{periodInMinutes:0.5});return {paired:true,windowId};
}
export async function unpairCli(){const pair=(await chrome.storage.local.get('cliPair')).cliPair as Pair|undefined;if(pair){try{await json('/v1/unpair',{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${pair.token}`},body:'{}'});}catch{/* Local unpair still invalidates the browser credential. */}}await chrome.storage.local.remove('cliPair');await chrome.storage.session.remove('cliBoundWindow');await chrome.alarms.clear('cli-bridge');}
export function pollCli(execute:Executor){
 if(active)return active;
 active=(async()=>{
  const pair=(await chrome.storage.local.get('cliPair')).cliPair as Pair|undefined;if(!pair)return;
  const headers={'content-type':'application/json',authorization:`Bearer ${pair.token}`};
  for(let count=0;count<5;count++){
  const request=await json('/v1/poll',{method:'POST',headers,body:JSON.stringify({windowId:pair.windowId})}) as Command|null;if(!request)return;
  let result:unknown,error:{code:string;message:string;retryable:boolean}|undefined;
  try{
   const bound=(await chrome.storage.session.get('cliBoundWindow')).cliBoundWindow;
   if(bound!==pair.windowId)throw new Error('CLI_WINDOW_UNBOUND');
   const window=await chrome.windows.get(pair.windowId).catch(()=>undefined);if(window?.id!==pair.windowId)throw new Error('CLI_WINDOW_UNBOUND');
   const media=async(index:number,offset:number,size:number)=>{const chunk=await json(`/v1/media/${encodeURIComponent(request.requestId)}/${index}?offset=${offset}&size=${size}`,{headers:{authorization:`Bearer ${pair.token}`}}) as {offset:number;bytes:number;data:string};if(chunk.offset!==offset||chunk.bytes<1||chunk.bytes>size)throw new Error('CLI_MEDIA_INVALID');const binary=atob(chunk.data);if(binary.length!==chunk.bytes)throw new Error('CLI_MEDIA_INVALID');return Uint8Array.from(binary,c=>c.charCodeAt(0));};
   result=await execute(request,pair.windowId,media);
  }catch(e){const code=e instanceof Error&&/^CLI_[A-Z_]+$/.test(e.message)?e.message:'CLI_COMMAND_FAILED';error={code,message:code==='CLI_WINDOW_UNBOUND'?'绑定窗口已失效，请从目标窗口重新配对':'扩展未能完成请求，请核对原任务，避免重复操作',retryable:false};}
  await json('/v1/complete',{method:'POST',headers,body:JSON.stringify({requestId:request.requestId,digest:request.digest,ok:!error,...(error?{error}:{result})})});
  }
 })().catch(()=>{}).finally(()=>{active=undefined;});return active;
}
export async function requireCliWindow(windowId:number){const bound=(await chrome.storage.session.get('cliBoundWindow')).cliBoundWindow;const pair=(await chrome.storage.local.get('cliPair')).cliPair as Pair|undefined;const window=await chrome.windows.get(windowId).catch(()=>undefined);if(bound!==windowId||pair?.windowId!==windowId||window?.id!==windowId)throw new Error('CLI_WINDOW_UNBOUND');}
export async function invalidateCliWindow(windowId:number){const bound=(await chrome.storage.session.get('cliBoundWindow')).cliBoundWindow;if(bound===windowId)await chrome.storage.session.remove('cliBoundWindow');}

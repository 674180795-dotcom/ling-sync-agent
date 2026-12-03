import {useState} from 'react';
import {ChevronDown, X} from 'lucide-react';
import {batchSummary} from '../core/post-routing';
import {platformFor, type TaskSummary} from '../core/model';

export function BatchNotice({tasks,busy,onOpen}:{tasks:TaskSummary[];busy:boolean;onOpen:(id:string)=>void}) {
  const [expanded,setExpanded]=useState<string[]>([]),[dismissed,setDismissed]=useState<string[]>(()=>{try{return (()=>{const value=JSON.parse(localStorage.getItem('ling-sync-dismissed-batches')||'[]');return Array.isArray(value)?value.filter((id):id is string=>typeof id==='string').slice(-50):[];})();}catch{return [];}});
  if(!tasks.length)return null;
  const id=tasks[0]!.batchId;if(dismissed.includes(id))return null;
  const batch=batchSummary(tasks),open=expanded.includes(id);
  const paused=!batch.done&&tasks.filter(t=>['queued','preparing','ready_for_confirmation','saving_draft','publishing'].includes(t.status)).every(t=>!t.autoRun);
  return <section className={`notice batch-notice ${batch.issues.length?'notice-error':''}`} aria-label="同步提醒">
    <div className="batch-summary-row"><button className="batch-toggle" aria-expanded={open} onClick={()=>setExpanded(old=>open?old.filter(x=>x!==id):[...old,id])}>
      <span role="status">{batch.done?'同步已结束':paused?'等待继续执行':'同步进行中'} · 已处理 {batch.completed}/{tasks.length}</span>
      <span className="batch-counts">已开始上传 {batch.counts.upload_started} · 已填写 {batch.counts.filled} · 已提交 {batch.counts.submitted} · 已发布 {batch.counts.published} · 失败 {batch.counts.failed} · 待核对 {batch.counts.unknown}</span>
      <ChevronDown size={15} className={open?'rotated':''}/>
    </button><button className="icon-button" aria-label="关闭同步提醒" onClick={()=>setDismissed(old=>{const next=[...old,id].slice(-50);try{localStorage.setItem('ling-sync-dismissed-batches',JSON.stringify(next));}catch{/* Keep the current notice dismissed even if storage is unavailable. */}return next;})}><X size={14}/></button></div>
    {open&&<div className="batch-details">{batch.issues.map(t=><div key={t.id}>{platformFor(t.platform).name}：{t.error?.message||t.progress}<button className="text-button" disabled={busy} onClick={()=>onOpen(t.id)}>打开原任务</button></div>)}{!batch.done&&<p>{tasks.find(t=>['preparing','publishing','saving_draft'].includes(t.status))?.progress||'等待逐站执行'}</p>}</div>}
  </section>;
}

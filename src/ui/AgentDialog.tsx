import {useEffect,useRef,useState} from 'react';
import {Check,Copy,TerminalSquare,X} from 'lucide-react';
import {useScrollLock} from './useScrollLock';

const install = 'npm install -g https://github.com/674180795-dotcom/ling-sync-agent/raw/main/downloads/ling-sync-cli-0.1.3.tgz\nling-sync bridge start\nling-sync pair';
const prompt = `请帮我安装并连接灵同步 CLI。要求 Node.js 24.11–24.x。请执行以下命令，然后提示我在 Ego 中打开灵同步的「设置与账号 → 本地 CLI 配对」，输入一次性配对码：\n\n${install}\n\n配对后运行 ling-sync doctor 和 ling-sync capabilities，先展示支持情况。发布前请让我确认内容和目标；不要重试状态未知的任务。`;
const browserPrompt = '请帮我安装灵同步浏览器扩展：从 https://github.com/674180795-dotcom/ling-sync-agent 下载 downloads/ling-sync-0.3.5.zip，解压到长期保留的目录；打开 Ego 的扩展管理页面，开启开发者模式，选择“加载已解压的扩展程序”，选择解压目录。需要我操作的步骤请提示我，安装后确认灵同步版本为 0.3.5。不要删除安装目录。';
export function AgentDialog({onClose}:{onClose:()=>void}){
 const dialog=useRef<HTMLDivElement>(null);const [copied,setCopied]=useState('');const [error,setError]=useState('');useScrollLock(true);
 useEffect(()=>{const previous=document.activeElement as HTMLElement|null;dialog.current?.querySelector<HTMLButtonElement>('button')?.focus();const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();onClose();}if(e.key==='Tab'){const all=[...dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href]')||[]];if(e.shiftKey&&document.activeElement===all[0]){e.preventDefault();all.at(-1)?.focus();}else if(!e.shiftKey&&document.activeElement===all.at(-1)){e.preventDefault();all[0]?.focus();}}};document.addEventListener('keydown',key);return()=>{document.removeEventListener('keydown',key);previous?.focus();};},[]);
 const copy=async(text:string,name:string)=>{try{await navigator.clipboard.writeText(text);setCopied(name);setError('');}catch{setError('复制失败，请手动选择上方文字复制。');}};
 return <div className="agent-layer"><div className="agent-backdrop" onClick={onClose}/><div ref={dialog} className="agent-dialog" role="dialog" aria-modal="true" aria-labelledby="agent-title">
  <header className="agent-heading"><div className="agent-heading-icon"><TerminalSquare size={21}/></div><div><span>LOCAL AGENT</span><h2 id="agent-title">让 Agent 调用灵同步</h2></div><button className="icon-button" aria-label="关闭 Agent 安装指引" onClick={onClose}><X size={19}/></button></header>
  <div className="agent-body"><div className="agent-step"><span>1</span><div><h3>安装并连接 CLI</h3><p>将安装指令发给你的 Agent，或在终端依次运行。需要 Node.js 24.11–24.x。</p></div></div>
   <pre className="agent-command"><code>{install}</code></pre><div className="agent-copy-row"><button className="secondary" onClick={()=>void copy(install,'命令')}>{copied==='命令'?<Check size={15}/>:<Copy size={15}/>}复制命令</button><button className="primary" onClick={()=>void copy(prompt,'提示词')}>{copied==='提示词'?<Check size={15}/>:<Copy size={15}/>}复制安装提示词给 Agent</button></div>
   <div className="agent-step"><span>2</span><div><h3>在当前窗口配对</h3><p>打开「设置与账号 → 本地 CLI 配对」，输入命令返回的一次性配对码。浏览器重启后需重新配对。</p></div></div>
   <div className="agent-example"><strong>试着告诉 Agent</strong><p>“请用灵同步查看支持的平台，把这段内容准备为小红书草稿。”</p></div>
   <p className="agent-note">CLI 为开发候选；直接发布目前受账号核验限制，视频仅交接上传。平台能力以实际任务结果为准。</p>
   <div className="agent-browser"><div><strong>还没有安装浏览器扩展？</strong><p>下载解压后，在 Ego 扩展管理页加载已解压的扩展程序。</p></div><button className="text-button" onClick={()=>void copy(browserPrompt,'浏览器提示词')}>{copied==='浏览器提示词'?<Check size={14}/>:<Copy size={14}/>}复制安装扩展提示词</button></div>
   <div role="status" aria-live="polite" className="agent-feedback">{error|| (copied?`已复制${copied}`:'')}</div>
  </div></div></div>;
}

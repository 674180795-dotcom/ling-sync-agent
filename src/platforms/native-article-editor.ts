import type {PlatformId} from '../core/model';
export type ArticlePayload={title?:string;html?:string;text?:string;imageId?:string;imageIndex?:number;name?:string;mime?:string;bytes?:number[];base64?:string;slot?:'body'|'head'|'cover';tag?:string;caption?:string;topic?:string;summary?:string;attemptKey?:string;formatVersion?:'counts'|'detailed';capturePixels?:boolean;};
/** Normal rendered UI only. Each mutation has a separate read-back in the adapter. */
export async function nativeArticleEditor(platform:PlatformId,action:'read'|'enter'|'fill'|'remove_marker'|'upload'|'cover_confirm'|'layout'|'next'|'cover_open'|'final_fields'|'tag'|'original',payload:ArticlePayload={}){
 try{
 const specs={douyin:{origin:'https://creator.douyin.com',title:'input[placeholder="请输入文章标题，最多不超过30个字"]'},xiaohongshu:{origin:'https://creator.xiaohongshu.com',title:'textarea[placeholder="输入标题"]:not(.d-textarea-shadow)'},bilibili:{origin:'https://member.bilibili.com',title:'textarea.title-input__inner'}};
 if(platform!=='douyin'&&platform!=='xiaohongshu'&&platform!=='bilibili')throw new Error('文章平台未实现');const spec=specs[platform];if(location.origin!==spec.origin)throw new Error('文章编辑页来源变化');
 const visible=(e:Element)=>!!e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden'&&!e.closest('[aria-hidden="true"]');
 const roots:Array<Document|ShadowRoot>=[document];for(let i=0;i<roots.length;i++)for(const e of roots[i]!.querySelectorAll('*'))if(e.shadowRoot)roots.push(e.shadowRoot);
 const find=(selector:string)=>roots.flatMap(root=>[...root.querySelectorAll<HTMLElement>(selector)]).filter(visible);
 const norm=(value:string)=>value.replace(/\u00a0/g,' ').replace(/[\u200b\ufeff]/g,'').replace(/\s+/g,' ').trim();
 const exact=(label:string,selector='button,span,div,label')=>find(selector).filter(e=>e.textContent?.trim()===label&&!findWithin(e,selector).some(child=>child.textContent?.trim()===label));
 const findWithin=(element:Element,selector:string)=>[...element.querySelectorAll<HTMLElement>(selector)].filter(visible);
 const editor=()=>{const list=find('.tiptap.ProseMirror[contenteditable="true"]');if(list.length!==1)throw new Error('原生文章正文未就绪或不唯一');return list[0]!;};
 const inputs=()=>find(spec.title) as Array<HTMLInputElement|HTMLTextAreaElement>;
 const identities=(elements:HTMLImageElement[])=>elements.map(img=>{try{const url=new URL(img.currentSrc||img.src,location.href);return url.protocol==='https:'?url.origin+url.pathname:'';}catch{return '';}});
 const bodyText=(e:HTMLElement)=>{const copy=e.cloneNode(true) as HTMLElement;for(const placeholder of copy.querySelectorAll('button,input,textarea,.eva3-image-caption.is-placeholder[data-empty="true"]'))placeholder.remove();for(const pre of copy.querySelectorAll('pre'))pre.replaceWith(document.createTextNode(pre.querySelector('code')?.textContent||pre.textContent||''));for(const block of copy.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,blockquote'))block.append(document.createTextNode('\n'));for(const leaf of [...copy.querySelectorAll('*')])if(!leaf.children.length&&leaf.textContent?.trim()==='•')leaf.remove();return norm(copy.textContent||'').replace(/\[灵同步图片 [a-f0-9-]+(?::\d+)?\]/g,'').replace(/\s+/g,' ').trim();};
 const signature=(root:ParentNode)=>{const tags=['h1','h2','h3','h4','h5','h6','strong','em','blockquote',...(payload.formatVersion==='detailed'?['ul','ol']:[]),'li','table','pre','code','a'];return tags.map(tag=>{const selector=tag==='strong'?'strong,b,span[style*="font-weight: bold"],span[style*="font-weight: 700"]':tag==='em'?'em,i':tag;const elements=[...root.querySelectorAll<HTMLElement>(selector)];return payload.formatVersion==='detailed'?JSON.stringify([tag,elements.map(e=>[bodyText(e),tag==='a'?e.getAttribute('href'):''])]):`${tag}:${elements.length}`;}).join('|');};
 
 const slotImages=(label:string)=>{const labels=find('span[class^="title-content-"]').filter(e=>e.textContent?.trim()===label);if(labels.length!==1)return [];return [...(labels[0]!.parentElement?.parentElement?.parentElement?.querySelectorAll<HTMLImageElement>('img')||[])];};
 const read=()=>{
  const editors=find('.tiptap.ProseMirror[contenteditable="true"]'),title=inputs();const body=editors.length===1?editors[0]:undefined;
  const mainText=document.body.innerText||'';const entryUnavailable=find('[role="alert"],[class*="permission"],[class*="empty"]').filter(e=>!e.closest('[contenteditable]')).some(e=>/(?:账号|创作者).*(?:未开放|无.{0,5}权限).*(?:文章|长文)|(?:文章|长文).*(?:未开放|无权限|暂不支持)/.test(e.textContent||''));const count=platform==='xiaohongshu'?mainText.match(/字数[：:]\s*(\d+)/):mainText.match(platform==='douyin'?/(\d+)\s*\/\s*20000/:/(\d+)\s*\/\s*100000/);
  const final=platform==='xiaohongshu'&&!!find('input[placeholder="填写标题会有更多赞哦"]').length;
  const bodyImages=final?find('.content-center-image-container img.preivew-image') as HTMLImageElement[]:body?[...body.querySelectorAll<HTMLImageElement>('img')]:[];
  const coverContainers=platform==='bilibili'?find('label').filter(e=>e.textContent?.trim()==='自定义封面').map(e=>e.parentElement!):platform==='xiaohongshu'?find('[class*="cover"]'):[];
  const coverImages=platform==='douyin'?[...slotImages('文章头图'),...slotImages('封面设置')]:[...new Set(coverContainers.flatMap(e=>[...e.querySelectorAll<HTMLImageElement>('img')]))].filter(img=>!body?.contains(img));
  const tracked=find('[data-ling-sync-article-cover-key]').find(e=>e.dataset.lingSyncArticleCoverKey===payload.attemptKey);const trackedImages=tracked?[...tracked.querySelectorAll<HTMLImageElement>('img')]:[];const originalCover=tracked?.dataset.lingSyncArticleCoverOriginal;const sourceCover=trackedImages.length===1?trackedImages[0]!.currentSrc||trackedImages[0]!.src:'';
  const html=payload.html?new DOMParser().parseFromString(payload.html,'text/html'):undefined;
  return {publicationSettings:JSON.stringify([...new Set(roots.flatMap(root=>[...root.querySelectorAll<HTMLInputElement>('input[type="radio"],input[type="checkbox"]')]))].filter(input=>platform!=='xiaohongshu'||!!input.closest('.publish-page')).map(input=>[input.type,input.value,input.checked,input.disabled,norm(input.closest('label')?.textContent||'')])),entryUnavailable,accountLabel:platform==='douyin'?find('[class^="user-name-"]')[0]?.textContent?.trim().replace(/^@/,''):platform==='xiaohongshu'?find('.user-info .name-box,.top-nickname')[0]?.textContent?.trim():find('.nickname')[0]?.textContent?.trim(),summary:(find('input[placeholder^="添加内容摘要"]')[0] as HTMLInputElement|undefined)?.value||'',topicNames:[...new Set(find('[class^="topicText-"]').map(e=>e.textContent?.trim().replace(/^#\s*/,'').trim()||'').filter(Boolean))],topicMatched:!payload.topic||find('label').filter(e=>e.textContent?.trim()==='话题').some(e=>[...e.parentElement!.querySelectorAll('*')].some(node=>node.textContent?.trim().replace(/^#\s*/,'').trim()===payload.topic)),stage:final?'final' as const:title.length?'source' as const:platform==='xiaohongshu'&&exact('下一步','button').length===1&&(find('img[src*="aigc_cover_images"]') as HTMLImageElement[]).some(img=>img.complete&&img.naturalWidth>0)?'layout' as const:'loading' as const,editorFound:!!body&&(title.length===1||final),title:final?(find('input[placeholder="填写标题会有更多赞哦"]')[0] as HTMLInputElement)?.value||'':title[0]?.value||'',body:body?bodyText(body):'',bodyMatched:!!body&&bodyText(body)===norm(final?payload.caption||'':payload.text||''),formatMatched:!!body&&(!html||signature(body)===signature(html.body)),formatSignature:body?signature(body):'',nativeCharacters:count?Number(count[1]):undefined,layoutPages:platform==='xiaohongshu'?Number(mainText.match(/共\s*(\d+)\s*张/)?.[1])||undefined:undefined,imageSources:bodyImages.map(img=>img.currentSrc||img.src),mediaIdentities:identities(bodyImages),coverIdentities:identities(coverImages),coverFrame:(()=>{const cover=find('[data-dom-type="cover"]')[0];if(!cover)return undefined;const r=cover.getBoundingClientRect();return {width:r.width,height:r.height};})(),sourceCoverChanged:!!sourceCover&&sourceCover!==originalCover,sourceCover,headReady:platform==='douyin'&&slotImages('文章头图').length===1&&slotImages('文章头图').every(img=>img.complete&&img.naturalWidth>0),headDialogOpen:platform==='douyin'&&exact('图片编辑').length>0,coverReady:platform==='douyin'?slotImages('文章头图').length===1&&slotImages('封面设置').length===1&&coverImages.every(img=>img.complete&&img.naturalWidth>0):platform==='bilibili'?coverImages.length===1&&coverImages[0]!.complete&&coverImages[0]!.naturalWidth>0:!!sourceCover&&sourceCover!==originalCover,coverDialogOpen:platform==='douyin'&&find('button').some(e=>e.textContent?.trim().endsWith('替换封面'))&&exact('完成','button').length>0||find('[role="dialog"],.bcc-dialog,.vui_dialog,.vui_dialog--content').some(e=>/封面|裁剪/.test(e.textContent||'')),pendingMarkers:body?(body.textContent?.match(/\[灵同步图片 /g)||[]).length:0,mediaReady:bodyImages.every(img=>img.complete&&img.naturalWidth>0),uploadBusy:find('[aria-busy="true"],[role="progressbar"],[class*="uploading"]:not(input)').length>0,login:/扫码登录|验证码登录/.test(mainText)?'logged_out' as const:'connected' as const};
 };
 const openXhsCover=async()=>{
  if(exact('从本地上传').length===1)return;
  const tabs=exact('封面设置','.tab');if(tabs.length!==1)throw new Error('长文封面设置面板未就绪');if(!tabs[0]!.classList.contains('active')){tabs[0]!.click();await new Promise(r=>setTimeout(r,100));}
  const images=find('[data-dom-type="cover"] img');if(images.length!==1)throw new Error('长文封面图片入口未就绪');const root=images[0]!.parentElement!;
  if(root.dataset.lingSyncArticleCoverKey!==payload.attemptKey){root.dataset.lingSyncArticleCoverKey=payload.attemptKey||'';root.dataset.lingSyncArticleCoverOriginal=(images[0] as HTMLImageElement).currentSrc||(images[0] as HTMLImageElement).src;}
  const image=images[0]!,rect=image.getBoundingClientRect(),event={bubbles:true,cancelable:true,composed:true,clientX:rect.x+rect.width*.8,clientY:rect.y+rect.height*.7};for(const type of ['mouseover','mouseenter','mousemove'])image.dispatchEvent(new MouseEvent(type,event));await new Promise(r=>setTimeout(r,100));image.dispatchEvent(new MouseEvent('click',{...event,detail:1,button:0}));for(let i=0;i<20;i++){if(exact('从本地上传').length===1)return;await new Promise(r=>setTimeout(r,100));}throw new Error('封面本地上传菜单未就绪');
 };
 if(action==='read'){const state=read();const mediaHashes:string[]=[],mediaPixelHashes:string[]=[];for(const src of state.imageSources){const imageIndex=mediaHashes.length;mediaPixelHashes.push('');if(!src||!/^(https?:|blob:|data:image\/)/.test(src)){mediaHashes.push('');continue;}try{const response=await fetch(src,{signal:AbortSignal.timeout(15000)});if(!response.ok)throw new Error('图片读取失败');const blob=await response.blob();if(blob.size>32*1024*1024)throw new Error('图片过大');mediaHashes.push([...new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()))].map(v=>v.toString(16).padStart(2,'0')).join(''));if(payload.capturePixels){try{const bitmap=await createImageBitmap(blob,{colorSpaceConversion:'none',premultiplyAlpha:'none'});try{if(bitmap.width*bitmap.height>32_000_000)throw new Error('图片过大');const canvas=new OffscreenCanvas(bitmap.width,bitmap.height),ctx=canvas.getContext('2d')!;ctx.drawImage(bitmap,0,0);mediaPixelHashes[imageIndex]='pixels-sha256:'+bitmap.width+':'+bitmap.height+':'+[...new Uint8Array(await crypto.subtle.digest('SHA-256',ctx.getImageData(0,0,bitmap.width,bitmap.height).data))].map(v=>v.toString(16).padStart(2,'0')).join('');}finally{bitmap.close();}}catch{mediaPixelHashes[imageIndex]='';}}}catch{
    try{const image=(state.stage==='final'?find('.content-center-image-container img.preivew-image'):find('.tiptap.ProseMirror[contenteditable="true"] img')).find(e=>(e as HTMLImageElement).currentSrc===src||(e as HTMLImageElement).src===src) as HTMLImageElement|undefined;if(!image||!image.complete||!image.naturalWidth||image.naturalWidth*image.naturalHeight>32_000_000)throw new Error('图片尚未解码');const canvas=document.createElement('canvas');canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;const ctx=canvas.getContext('2d')!;ctx.drawImage(image,0,0);const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;mediaHashes.push('pixels-sha256:'+canvas.width+':'+canvas.height+':'+[...new Uint8Array(await crypto.subtle.digest('SHA-256',pixels))].map(v=>v.toString(16).padStart(2,'0')).join(''));}catch{mediaHashes.push('');}
   }}const coverHashes:string[]=[];if(payload.capturePixels&&platform==='bilibili')for(const source of state.coverIdentities){try{const u=new URL(source);if(u.protocol!=='https:'||!/^i\d+\.hdslb\.com$/.test(u.hostname)||!u.pathname.startsWith('/bfs/new_dyn/'))throw new Error('封面资源来源变化');u.pathname=u.pathname.replace(/\.(png|jpe?g|webp)@[^/]+$/i,'.$1');const response=await fetch(u.href,{signal:AbortSignal.timeout(10000)});if(!response.ok)throw new Error('封面读取失败');const bytes=await response.arrayBuffer();if(bytes.byteLength>32*1024*1024)throw new Error('封面过大');coverHashes.push([...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join(''));}catch{coverHashes.push('');}}return {...state,mediaHashes,mediaPixelHashes,coverHashes};}
 if(/请完成安全验证|访问过于频繁|异常访问/.test(document.body.innerText))throw new Error('平台要求安全验证');
 if(action==='enter'){
  if(read().editorFound)return read();const label=platform==='xiaohongshu'?'新的创作':platform==='douyin'?'我要发文':'';
  const buttons=exact(label,'button');if(buttons.length===1){buttons[0]!.click();return read();}throw new Error('原生长文入口不可用');
 }
 if(action==='fill'){
  const before=read();if(!before.editorFound)throw new Error('文章编辑器尚未就绪');
  if(before.title&&before.title!==payload.title||before.body&&before.body!==norm(payload.text||'')||before.mediaIdentities.length)throw new Error('文章编辑器恢复了已有稿件，本次未覆盖');
  if(!before.title){const input=inputs()[0]!;input.focus();const proto=input.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value')!.set!.call(input,payload.title||'');input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));await new Promise(r=>setTimeout(r,150));}
  if(platform==='douyin'&&payload.summary!==undefined){const summary=find('input[placeholder^="添加内容摘要"]')[0] as HTMLInputElement|undefined;if(!summary)throw new Error('文章摘要字段未就绪');if(summary.value&&summary.value!==payload.summary)throw new Error('文章摘要已有其他内容');if(!summary.value){Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(summary,payload.summary);summary.dispatchEvent(new Event('input',{bubbles:true}));}}
  if(!read().body){const body=editor();body.focus();const range=document.createRange();range.selectNodeContents(body);const selection=document.getSelection();selection?.removeAllRanges();selection?.addRange(range);const data=new DataTransfer();data.setData('text/html',platform==='xiaohongshu'?(payload.html||'').replace(/<p>\[灵同步图片 [a-f0-9-]+(?::\d+)?\]<\/p>/g,'<p><br></p>'):payload.html||'');data.setData('text/plain',payload.text||'');body.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));}
  return read();
 }
 if(action==='remove_marker'){
  const body=editor(),marker=`[灵同步图片 ${payload.imageId}${payload.imageIndex===undefined?'':':'+payload.imageIndex}]`,matches=findWithin(body,'p').filter(p=>p.textContent?.trim()===marker);if(!matches.length){if(!body.textContent?.includes(payload.imageId!))return read();throw new Error('正文图片标记已变化');}body.focus();const range=document.createRange();range.selectNodeContents(matches[0]!);const selection=document.getSelection();selection?.removeAllRanges();selection?.addRange(range);document.dispatchEvent(new Event('selectionchange'));await new Promise(r=>setTimeout(r,100));if(document.getSelection()?.toString()!==marker)throw new Error('原生图片标记选区未同步');if(!document.execCommand('delete',false))throw new Error('原生编辑器未删除图片标记');return read();
 }
 if(action==='layout'){
  if(platform!=='xiaohongshu')throw new Error('此平台没有长文一键排版步骤');
  const buttons=exact('一键排版','button');if(buttons.length!==1)throw new Error('长文排版按钮未就绪');buttons[0]!.click();return read();
 }
 if(action==='next'){const buttons=exact('下一步','button');if(buttons.length!==1||(buttons[0] as HTMLButtonElement).disabled)throw new Error('长文下一步未就绪');buttons[0]!.click();return read();}
 if(action==='cover_open'){
  if(platform==='xiaohongshu'){await openXhsCover();return read();}
  if(platform==='bilibili'){const settings=exact('发布设置','button');if(settings.length===1)settings[0]!.click();return read();}return read();
 }
 if(action==='final_fields'){
  if(platform!=='xiaohongshu'||read().stage!=='final')throw new Error('小红书最终发布页未就绪');const body=editor();const text=bodyText(body);if(text&&text!==norm(payload.caption||''))throw new Error('最终发布描述已有其他内容');if(!text&&payload.caption){body.focus();const data=new DataTransfer();data.setData('text/plain',payload.caption);body.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));}return read();
 }
 if(action==='original'){
  if(platform!=='bilibili')throw new Error('此平台原创声明需人工处理');
  const labels=find('label').filter(e=>e.textContent?.includes('声明此文章为原创，未经授权禁止转载'));
  if(labels.length!==1)throw new Error('B站原创声明控件不唯一');
  const box=labels[0]!.querySelector<HTMLInputElement>('input[type="checkbox"]');
  if(!box||box.disabled)throw new Error('B站原创声明控件不可用');
  if(!box.checked)box.click();
  await new Promise(r=>setTimeout(r,100));
  if(!box.checked)throw new Error('B站原创声明未确认');
  return read();
 }
 if(action==='tag'){
  if(!payload.tag)throw new Error('话题不能为空');if(platform==='douyin'&&read().topicNames.includes(payload.tag))return read();
  const selector=platform==='douyin'?'input[placeholder="搜索或输入你想添加的话题"]':'input[placeholder="搜索话题"]';
  if(!find(selector).length){const entries=platform==='douyin'?[...exact('点击添加话题'),...exact('修改话题')]:exact('添加话题','button');if(entries.length!==1)throw new Error('话题入口缺失或不唯一');entries[0]!.click();await new Promise(r=>setTimeout(r,150));}
  const fields=find(selector) as HTMLInputElement[];if(fields.length!==1)throw new Error('话题输入未就绪');const field=fields[0]!,rect=field.getBoundingClientRect(),point={bubbles:true,cancelable:true,clientX:rect.x+rect.width/2,clientY:rect.y+rect.height/2};for(const type of ['mouseover','mouseenter','mousemove'])field.dispatchEvent(new MouseEvent(type,point));field.dispatchEvent(new MouseEvent('click',{...point,detail:1}));field.focus();field.select();if(!document.execCommand('insertText',false,payload.tag))throw new Error('原生话题搜索输入未接受');
  let selected=false;for(let i=0;i<60;i++){
   if(platform==='douyin'){const candidates=[...new Set(find('span[class^="topicName-"]').filter(e=>e.textContent?.trim().replace(/^#\s*/,'').trim()===payload.tag).map(e=>e.closest<HTMLElement>('[class^="dropdownItem-"]')).filter((e):e is HTMLElement=>!!e&&visible(e)))];if(candidates.length===1){candidates[0]!.click();selected=true;break;}}
   else{const candidates=find('label').filter(e=>!!e.querySelector('input[type="radio"]')&&findWithin(e,'div,span').some(node=>node.textContent?.trim().replace(/^#\s*/,'').trim()===payload.tag));if(candidates.length===1){candidates[0]!.click();selected=true;break;}}
   await new Promise(r=>setTimeout(r,250));
  }
  if(!selected)throw new Error('没有唯一匹配的话题，请在原生页面确认，未发布');
  const buttons=platform==='douyin'?find('button').filter(e=>e.textContent?.trim().endsWith('确认添加')):exact('确认','button');if(buttons.length!==1||(buttons[0] as HTMLButtonElement).disabled)throw new Error('话题确认未就绪');buttons[0]!.click();for(let i=0;i<50;i++){await new Promise(r=>setTimeout(r,100));const state=read();if(!find(selector).length&&(platform==='douyin'?state.topicNames.includes(payload.tag):state.topicMatched))return state;}throw new Error('原生话题确认尚未完成，未发布');
 }
 if(action==='cover_confirm'){
  if(read().uploadBusy)throw new Error('封面仍在上传，尚不能确认');
  if(platform==='douyin'&&payload.slot==='head'){const headings=exact('图片编辑');if(headings.length!==1)throw new Error('文章头图裁剪框未就绪');let root:HTMLElement|null=headings[0]!;for(let i=0;root&&i<6;i++,root=root.parentElement){const buttons=findWithin(root,'button').filter(e=>e.textContent?.trim()==='确定'&&!(e as HTMLButtonElement).disabled);if(buttons.length===1){buttons[0]!.click();return read();}}throw new Error('文章头图裁剪确认未就绪');}

  const dialogs=find('[role="dialog"],.vui_dialog,.vui_dialog--content,.bcc-dialog,.semi-modal-content,.d-modal');const roots=dialogs.filter(e=>!dialogs.some(other=>other!==e&&e.contains(other)));
  const candidates=roots.flatMap(root=>findWithin(root,'button').filter(e=>['完成','确认','确定'].includes(e.textContent?.trim()||'')&&!(e as HTMLButtonElement).disabled));
  if(platform==='douyin'&&!candidates.length&&exact('编辑封面').length)candidates.push(...exact('完成','button').filter(e=>!(e as HTMLButtonElement).disabled));
  if(candidates.length!==1)throw new Error('封面确认入口缺失或不唯一');candidates[0]!.click();return read();
 }
 if(action==='upload'){
  const bytes=payload.base64?Uint8Array.from(atob(payload.base64),c=>c.charCodeAt(0)):new Uint8Array(payload.bytes||[]);
  if(!bytes.length||bytes.length>15*1024*1024||!/^image\/(png|jpeg|webp|gif)$/.test(payload.mime||''))throw new Error('文章图片数据无效');
  const deliver=(input:HTMLInputElement)=>{const data=new DataTransfer();data.items.add(new File([bytes],payload.name||'image.png',{type:payload.mime}));input.files=data.files;input.dispatchEvent(new Event('change',{bubbles:true}));};
  let trigger:HTMLElement|undefined;
  if(payload.slot==='body'){
   const body=editor(),marker=`[灵同步图片 ${payload.imageId}${payload.imageIndex===undefined?'':':'+payload.imageIndex}]`;let paragraphs=findWithin(body,'p').filter(e=>e.textContent?.trim()===marker);
   if(platform==='xiaohongshu'){
    const expected=new DOMParser().parseFromString(payload.html||'','text/html');const anchor=[...expected.querySelectorAll('p')].find(p=>p.textContent?.trim()===marker);if(!anchor)throw new Error('文章图片位置计划缺失');
    const preceding=(root:HTMLElement,node:Element)=>{const range=document.createRange();range.selectNodeContents(root);range.setEndBefore(node);const copy=document.createElement('div');copy.append(range.cloneContents());return bodyText(copy);};const prefix=preceding(expected.body,anchor);
    paragraphs=findWithin(body,'p').filter(p=>!p.textContent?.trim()&&!p.querySelector('img')&&preceding(body,p)===prefix).slice(-1);
   }
   if(!paragraphs.length)throw new Error('正文图片插入位置缺失或不唯一');body.focus();const range=document.createRange();range.selectNodeContents(paragraphs[0]!);if(platform==='xiaohongshu')range.collapse(false);const selection=document.getSelection();selection?.removeAllRanges();selection?.addRange(range);document.dispatchEvent(new Event('selectionchange'));await new Promise(r=>setTimeout(r,100));if(platform!=='xiaohongshu'&&document.getSelection()?.toString()!==marker)throw new Error('原生正文插图选区未同步');
   // ProseMirror's ordinary image-paste handler uploads and replaces the selected marker.
   if(platform==='xiaohongshu'){
    const buttons=find('button.menu-item').filter(e=>!!e.querySelector('svg path[d^="M6.91635"]'));if(buttons.length!==1)throw new Error('原生长文图片工具未唯一定位');
    let picked=false;const original=HTMLInputElement.prototype.click;HTMLInputElement.prototype.click=function(){if(this.type!=='file')return original.call(this);if(picked)throw new Error('图片选择器重复触发');picked=true;deliver(this);};
    try{buttons[0]!.click();await Promise.resolve();}finally{HTMLInputElement.prototype.click=original;}if(!picked)throw new Error('原生长文图片工具未接受文件');return read();
   }
   const transfer=new DataTransfer();transfer.items.add(new File([bytes],payload.name||'image.png',{type:payload.mime}));body.dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true}));return read();
  }
  if(platform==='douyin'){const label=payload.slot==='head'?'点击上传图片':'点击上传封面图';const matches=exact(label,'span');if(matches.length!==1)throw new Error('文章头图或封面入口未就绪');trigger=matches[0]!;}
  if(platform==='bilibili'){
   const switches=find('input.vui_switch-input'); // Cover has a normal labelled switch in the publishing settings.
   const labels=find('label').filter(e=>e.textContent?.trim()==='自定义封面');const row=labels[0]?.parentElement;
   const toggle=row?.querySelector<HTMLInputElement>('input[type="checkbox"]');if(toggle&&!toggle.checked){toggle.click();await new Promise(r=>setTimeout(r,100));}
   const fileInputs=[...(row?.querySelectorAll<HTMLInputElement>('input[type="file"]')||[])].filter(input=>/image|png|jpe?g/.test(input.accept));if(fileInputs.length===1){deliver(fileInputs[0]!);return {...read(),fileAccepted:true};}
   const existingLocal=exact('本地上传','.select-option');if(existingLocal.length===1)trigger=existingLocal[0];
   const coverButtons=find('[class*="cover"] button,[class*="cover"] [class*="upload"],[class*="cover"] [role="button"]');const add=exact('添加封面');if(!trigger&&add.length===1)trigger=add[0]!.parentElement!;else if(!trigger&&coverButtons.length===1)trigger=coverButtons[0];void switches;
  }
  if(platform==='xiaohongshu'){
   await openXhsCover();const local=exact('从本地上传');if(local.length===1)trigger=local[0];
   const fileInputs=[...document.querySelectorAll<HTMLInputElement>('[role="dialog"] input[type="file"],.d-modal input[type="file"]')].filter(input=>/image|png|jpe?g/.test(input.accept));if(fileInputs.length===1){deliver(fileInputs[0]!);return {...read(),fileAccepted:true};}
   const choices=exact('编辑封面').concat(exact('设置封面'));if(!trigger&&choices.length===1)trigger=choices[0];
  }
  if(!trigger)throw new Error('文章封面上传入口尚未核对，未忽略封面');
  let picked=false;const original=HTMLInputElement.prototype.click;
  HTMLInputElement.prototype.click=function(){if(this.type!=='file'||!!this.accept&&!/image|png|jpe?g|webp/.test(this.accept))return original.call(this);if(picked)throw new Error('图片选择器重复触发');picked=true;deliver(this);};
  try{trigger.click();await Promise.resolve();if(platform==='bilibili'&&!picked){const local=exact('本地上传','.select-option');if(local.length===1){local[0]!.click();await Promise.resolve();}}}finally{HTMLInputElement.prototype.click=original;}
  return {...read(),fileAccepted:picked};
 }
 return read();
 }catch(error){return {uiError:error instanceof Error?error.message:'原生文章操作未完成'};}
}

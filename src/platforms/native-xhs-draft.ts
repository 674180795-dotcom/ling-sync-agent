/** Use the normal creator-page drawer and save control; never call platform APIs. */
export async function nativeXhsDraft(action:'baseline'|'save'|'reopen', baseline?:{ids:string[];account:string}|null, title='', kind:'post'|'article'='post') {
 try {
  if(location.origin!=='https://creator.xiaohongshu.com')throw new Error('小红书页面来源变化');
  const pause=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
  const visible=(element:Element)=>!!element.getClientRects().length&&getComputedStyle(element).visibility!=='hidden';
  const all=(selector:string)=>{
   const roots:Array<Document|ShadowRoot>=[];
   const collect=(root:Document|ShadowRoot)=>{
    if(roots.includes(root))return;
    roots.push(root);
    for(const element of root.querySelectorAll('*')){
     const shadow=element.shadowRoot||(typeof chrome!=='undefined'&&chrome.dom&&element instanceof HTMLElement?chrome.dom.openOrClosedShadowRoot(element):null);
     if(shadow)collect(shadow);
    }
   };
   collect(document);
   return [...new Set(roots.flatMap(root=>[...root.querySelectorAll<HTMLElement>(selector)]))];
  };
  const account=()=>all('.name-box').filter(visible).map(e=>e.textContent?.trim()||'').filter(Boolean);
  const accounts=account();
  if(accounts.length!==1)throw new Error('小红书当前账号未唯一识别');
  if(baseline&&accounts[0]!==baseline.account)throw new Error('小红书账号已变化');
  if(action==='save'){
   const buttons=all('button').filter(e=>visible(e)&&e.textContent?.trim()==='暂存离开'&&!(e as HTMLButtonElement).disabled);
   if(buttons.length!==1)throw new Error('小红书暂存按钮缺失或不唯一');
   let acknowledged=false;
   const notice=()=>all('[role="alert"],[role="status"],[class*="toast"],[class*="Toast"],[class*="message"]')
    .filter(visible).some(e=>/保存成功|草稿已保存/.test(e.textContent||''));
   const before=notice();
   const observer=new MutationObserver(()=>{if(!before&&notice())acknowledged=true;});
   observer.observe(document,{subtree:true,childList:true,characterData:true,attributes:true});
   try{
    buttons[0]!.click();
    for(let i=0;i<80&&!acknowledged;i++){await pause(250);if(!before&&notice())acknowledged=true;}
   }finally{observer.disconnect();}
   if(!acknowledged)throw new Error('小红书暂存回执未确认，请先核对草稿箱');
   return {notice:'小红书已确认保存草稿'};
  }
  let drawers=all('.draft-drawer').filter(visible);
  if(!drawers.length){
   const triggers=all('.draft-title-box').filter(visible);
   if(triggers.length!==1)throw new Error('小红书草稿箱入口缺失或不唯一');
   triggers[0]!.click();
   for(let i=0;i<40&&!drawers.length;i++){await pause(250);drawers=all('.draft-drawer').filter(visible);}
  }
  if(drawers.length!==1)throw new Error('小红书草稿箱未唯一打开');
  const drawer=drawers[0]!;
  const tabs=[...drawer.querySelectorAll<HTMLElement>('.tab-item')].filter(e=>visible(e)&&(kind==='article'?/^长文笔记\s*[（(]/:/^图文笔记\s*[（(]/).test(e.textContent?.trim()||''));
  if(tabs.length!==1)throw new Error('小红书草稿类型入口缺失或不唯一');
  if(!tabs[0]!.classList.contains('active'))tabs[0]!.click();
  let rows:HTMLElement[]=[];let expectedCount=-1;let stable=0;let prior='';
  for(let i=0;i<60;i++){
   await pause(250);
   const match=tabs[0]!.textContent?.match(/[（(](\d+)[）)]/);
   expectedCount=match?Number(match[1]):-1;
   rows=[...drawer.querySelectorAll<HTMLElement>('.draft-item')].filter(visible);
   const ids=rows.map(row=>row.getAttribute('data-draft-id')||'');
   const stamp=JSON.stringify(ids);
   stable=tabs[0]!.classList.contains('active')&&expectedCount===rows.length&&ids.every(Boolean)&&new Set(ids).size===ids.length&&stamp===prior?stable+1:0;
   prior=stamp;
   if(stable>=2)break;
  }
  if(stable<2)throw new Error('小红书草稿列表未完整加载');
  const ids=rows.map(row=>row.getAttribute('data-draft-id')!);
  if(action==='baseline'){
   if(expectedCount>=100)throw new Error('小红书草稿箱已满，暂存会覆盖最旧草稿');
   const close=[...drawer.querySelectorAll<HTMLElement>('.d-drawer-close')].filter(visible);
   if(close.length!==1)throw new Error('小红书草稿箱关闭入口缺失或不唯一');
   close[0]!.click();
   return {ids,account:accounts[0]};
  }
  if(!baseline)throw new Error('小红书草稿基线缺失');
  if(baseline.ids.some(id=>!ids.includes(id)))throw new Error('小红书原有草稿列表已变化，无法确认新增草稿');
  const added=rows.filter(row=>!baseline.ids.includes(row.getAttribute('data-draft-id')||''));
  if(added.length!==1)throw new Error('小红书新增草稿无法唯一识别');
  const row=added[0]!;
  if(title&&row.querySelector('.draft-title-text')?.textContent?.replace(/\s+/g,'')!==title.replace(/\s+/g,''))throw new Error('小红书新增草稿标题不匹配');
  const images=[...row.querySelectorAll<HTMLImageElement>('.draft-cover img')].filter(visible);
  let coverDigest='';
  if(images.length===1){
   const response=await fetch(images[0]!.src);
   const blob=await response.blob();
   if(response.ok&&blob.size>0&&blob.size<=15*1024*1024){
    const bytes=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
    coverDigest=[...new Uint8Array(bytes)].map(value=>value.toString(16).padStart(2,'0')).join('');
   }
  }
  const edits=[...row.querySelectorAll<HTMLElement>('.btn')].filter(e=>visible(e)&&e.textContent?.trim()==='编辑');
  if(edits.length!==1)throw new Error('小红书新增草稿编辑入口缺失或不唯一');
  edits[0]!.click();
  return {opened:true,id:row.getAttribute('data-draft-id')!,account:accounts[0],coverDigest};
 }catch(error){return {error:error instanceof Error?error.message:'小红书草稿操作未完成'};}
}

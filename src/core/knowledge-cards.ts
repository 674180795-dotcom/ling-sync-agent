import {withTimeout} from './timeout';
import {toSvg} from 'html-to-image';
import {articleDocument,escapeHtml} from './article-document';
import {CardStyleSchema,type CardStyle} from './card-renderer';
import type {ContentDraft} from './model';

export const knowledgeCSS=`
.knowledge-card{box-sizing:border-box;width:1080px;height:1440px;position:relative;overflow:hidden;color:var(--ink);background:var(--paper);padding:var(--pad);font:var(--size)/var(--leading) var(--family);letter-spacing:var(--tracking);text-align:var(--align)}
.knowledge-content{height:calc(1440px - var(--pad)*2 - 64px);overflow:visible;display:flow-root;overflow-wrap:anywhere}
.knowledge-content>*:first-child{margin-top:0}.knowledge-content p{margin:.1em 0 .65em}.knowledge-content h1{font-size:1.55em;line-height:1.3;letter-spacing:-.025em;margin:0 0 .65em;font-weight:650}.knowledge-content h2{font-size:1.24em;line-height:1.4;margin:.8em 0 .4em}.knowledge-content h3,.knowledge-content h4,.knowledge-content h5,.knowledge-content h6{font-size:1.08em;line-height:1.45;margin:.7em 0 .3em}.knowledge-content strong{font-weight:650;color:#245c49}.knowledge-content a{color:#245c49;text-decoration:underline}.knowledge-content ul,.knowledge-content ol{margin:.25em 0 .65em;padding-left:1.25em}.knowledge-content li{padding-left:.15em;margin:.2em 0}.knowledge-content blockquote{margin:.5em 0 .75em;padding:.45em .7em;background:#edf0e8;color:#394d42}.knowledge-content pre{font: .76em/1.5 "SFMono-Regular",Menlo,monospace;white-space:pre-wrap;overflow-wrap:anywhere;background:#eeeee8;padding:.65em;margin:.6em 0;border-radius:6px}.knowledge-content code{font-family:"SFMono-Regular",Menlo,monospace;font-size:.83em;background:#eeeee8;padding:.05em .15em}.knowledge-content pre code{font-size:inherit;padding:0;background:none}.knowledge-content table{width:100%;border-collapse:collapse;font-size:.78em;line-height:1.45;margin:.5em 0;table-layout:fixed}.knowledge-content td,.knowledge-content th{border-bottom:1px solid #cbd1c7;padding:.4em .35em;text-align:left;overflow-wrap:anywhere}.knowledge-content th{background:#e9eee5;font-weight:600}.knowledge-content img{display:block;max-width:100%;max-height:1000px;object-fit:contain;margin:.5em auto}.knowledge-content figure{margin:.5em 0 .65em}.knowledge-content figure img{margin:0 auto}.knowledge-content figcaption{font-size:.65em;line-height:1.4;text-align:center;color:#69776b;margin-top:.35em}.knowledge-content hr{border:0;border-top:1px solid #cbd1c7;margin:.8em 0}.knowledge-page{position:absolute;bottom:var(--pad);left:var(--pad);right:var(--pad);font-size:22px;letter-spacing:2px;color:#7a8278;display:flex;justify-content:space-between}.knowledge-title{border-bottom:2px solid #245c49;padding-bottom:.4em}.knowledge-continuation{font-size:22px;color:#69776b;margin-bottom:12px}
`;
export function cardVariables(style:CardStyle){const background=style.background==='linear'?`linear-gradient(${style.angle}deg,${style.color1},${style.color2})`:style.background==='radial'?`radial-gradient(at 35% 25%,${style.color1},${style.color2})`:style.color1;const family=style.font==='serif'?'"Songti SC",serif':style.font==='mono'?'Menlo,monospace':'"PingFang SC","Microsoft YaHei",sans-serif';return `--family:${family};--paper:${background};--ink:${style.textColor};--pad:${style.padding}px;--size:${style.fontSize}px;--leading:${style.lineHeight};--tracking:${style.letterSpacing}px;--align:${style.align}`;}
export function cardElement(style:CardStyle){const card=document.createElement('article');card.className='knowledge-card';card.setAttribute('style',cardVariables(style));card.innerHTML='<div class="knowledge-content"></div><footer class="knowledge-page"></footer>';return card;}

/** Real DOM measurement, including the exact continuation fragments exported below. */
export async function knowledgePages(draft:ContentDraft,urls:Record<string,string>,host:HTMLElement,separateCover=false):Promise<HTMLElement[]> {
 const parsed=articleDocument(draft.markdown,draft.media);if(parsed.diagnostics.length)throw new Error(parsed.diagnostics.join('；'));
 const style=CardStyleSchema.parse(draft.cardStyle||{});const stylesheet=document.createElement('style');stylesheet.textContent=knowledgeCSS;host.replaceChildren(stylesheet);
 const source=document.createElement('div');const duplicateTitle=parsed.blocks[0]?.kind==='heading'&&/^<h1[ >]/.test(parsed.blocks[0].html)&&parsed.blocks[0].text===draft.title;source.innerHTML=(draft.title&&!duplicateTitle&&!separateCover?`<h1 class="knowledge-title">${escapeHtml(draft.title)}</h1>`:'')+parsed.html;
 const referenced=new Set(parsed.imageIds);for(const ref of draft.media.filter(m=>draft.type==='article'&&m.kind==='image'&&!referenced.has(m.id))){const img=document.createElement('img');img.dataset.mediaId=ref.id;img.alt=ref.name;source.append(img);}
 if(separateCover&&draft.title.trim()){
   if(duplicateTitle)source.firstElementChild?.remove();
   const cover=document.createElement('h1');cover.className='knowledge-title';cover.textContent=draft.title;
   const boundary=document.createElement('div');boundary.dataset.pageBreak='';
   source.prepend(cover,boundary);
 }
 if(draft.tags.length){const tags=document.createElement('p');tags.className='knowledge-tags';tags.textContent=draft.tags.map(t=>'#'+t).join(' ');source.append(tags);}
 for(const img of source.querySelectorAll('img')){const url=urls[img.dataset.mediaId||''];if(!url)throw new Error('正文图片无法读取，请重新绑定本地图片');await withTimeout(new Promise<void>((resolve,reject)=>{img.onload=()=>img.naturalWidth>0?resolve():reject(new Error('图片尺寸无效'));img.onerror=()=>reject(new Error('正文图片无法解码'));img.src=url;if(img.complete&&img.naturalWidth>0)resolve();}),15000,'图片加载超时');}
 if(document.fonts)await withTimeout(document.fonts.ready,15000,'字体未就绪，未生成卡片');
 const pages:HTMLElement[]=[];let page!:HTMLElement,content!:HTMLElement;
 const next=()=>{if(pages.length>=50)throw new Error('文字图片超过50页，请精简内容');page=cardElement(style);host.append(page);content=page.firstElementChild as HTMLElement;pages.push(page);};next();
 const fits=()=>content.scrollHeight<=content.clientHeight+1;
 const append=(node:Element)=>{content.append(node);if(fits())return true;node.remove();return false;};
 const hasContent=()=>!!content.children.length;
 const split=(node:HTMLElement)=>{
   if(node.tagName==='TABLE'){
    const rows=[...node.querySelectorAll('tbody tr')];const header=node.querySelector('thead')?.cloneNode(true);if(!rows.length)throw new Error('表格无法分页');
    let table!:HTMLTableElement,body!:HTMLTableSectionElement;
    const make=()=>{table=document.createElement('table');if(header)table.append(header.cloneNode(true));body=document.createElement('tbody');table.append(body);content.append(table);};make();
    for(const row of rows){body.append(row);if(!fits()){row.remove();if(!body.children.length)throw new Error('单个表格行超过一页，请拆分该行');next();make();body.append(row);if(!fits())throw new Error('单个表格行超过一页，请拆分该行');}}return;
   }
   if(node.tagName==='PRE'){
    const lines=(node.textContent||'').split('\n');let pre=document.createElement('pre'),code=document.createElement('code');pre.append(code);content.append(pre);let current:string[]=[];
    for(const line of lines){code.textContent=[...current,line].join('\n');if(!fits()){code.textContent=current.join('\n');if(!current.length)throw new Error('单行代码超过一页');next();pre=document.createElement('pre');code=document.createElement('code');pre.append(code);content.append(pre);current=[];code.textContent=line;if(!fits())throw new Error('单行代码超过一页');}current.push(line);}return;
   }
   if(['UL','OL','BLOCKQUOTE'].includes(node.tagName)){
    let wrapper=node.cloneNode(false) as HTMLElement;content.append(wrapper);let offset=Number(node.getAttribute('start')||1);
    for(const child of [...node.children]){wrapper.append(child);if(!fits()){child.remove();if(!wrapper.children.length)wrapper.remove();if(hasContent())next();wrapper=node.cloneNode(false) as HTMLElement;if(node.tagName==='OL')wrapper.setAttribute('start',String(offset));content.append(wrapper);wrapper.append(child);if(!fits()){child.remove();split(child as HTMLElement);}}offset++;}return;
   }
   if(node.tagName==='FIGURE'){const image=node.querySelector('img')!;content.append(node);const caption=node.querySelector('figcaption');const reserve=(caption?.getBoundingClientRect().height||0)+48;image.style.maxHeight=`${Math.max(1,content.clientHeight-(node.getBoundingClientRect().top-content.getBoundingClientRect().top)-reserve)}px`;if(!fits())throw new Error('图片及图注超出卡片安全区，请精简图注');return;}
   if(node.tagName==='IMG'){node.style.maxHeight=`${content.clientHeight-24}px`;if(!append(node))throw new Error('图片仍超出卡片安全区');return;}
   if(node.tagName==='P'){
    // Split along actual DOM text positions so emphasis and links survive continuation.
    const original=node.cloneNode(true) as HTMLElement;let total=(original.textContent||'').length,start=0;
    const fragment=(from:number,to:number)=>{const walker=document.createTreeWalker(original,NodeFilter.SHOW_TEXT);const texts:Text[]=[];while(walker.nextNode())texts.push(walker.currentNode as Text);const range=document.createRange();let pos=0;let began=false;for(const text of texts){const end=pos+text.length;if(!began&&from<=end){range.setStart(text,Math.max(0,from-pos));began=true;}if(began&&to<=end){range.setEnd(text,Math.max(0,to-pos));break;}pos=end;}const p=original.cloneNode(false) as HTMLElement;p.append(range.cloneContents());return p;};
    while(start<total){let low=start+1,high=total,best=start;while(low<=high){const mid=Math.floor((low+high)/2),test=fragment(start,mid);if(append(test)){best=mid;test.remove();low=mid+1;}else high=mid-1;}if(best===start)throw new Error('段落无法放入卡片安全区');const boundaries=[...new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(original.textContent!)].map(part=>part.index+part.segment.length);best=boundaries.filter(end=>end<=best).at(-1)??start;if(best<=start)throw new Error('字符超出卡片宽度');append(fragment(start,best));start=best;if(start<total)next();}return;
   }
   throw new Error(`内容块 ${node.tagName} 超过一页，请拆分内容`);
 };
 // Lift inline images into indivisible image blocks while retaining surrounding inline marks.
 for(const paragraph of [...source.querySelectorAll(':scope > p')]){const images=[...paragraph.querySelectorAll('img')];if(!images.length)continue;const replacement=document.createDocumentFragment();let previous:HTMLImageElement|undefined;for(const image of images){const range=document.createRange();if(previous)range.setStartAfter(previous);else range.setStart(paragraph,0);range.setEndBefore(image);const part=paragraph.cloneNode(false) as HTMLElement;part.append(range.cloneContents());if(part.textContent?.trim())replacement.append(part);replacement.append(image.cloneNode(true));previous=image;}const range=document.createRange();range.setStartAfter(previous!);range.setEnd(paragraph,paragraph.childNodes.length);const tail=paragraph.cloneNode(false) as HTMLElement;tail.append(range.cloneContents());if(tail.textContent?.trim())replacement.append(tail);paragraph.replaceWith(replacement);}
 for(const image of [...source.querySelectorAll(':scope > img')]){const figure=document.createElement('figure');image.replaceWith(figure);figure.append(image);const alt=(image as HTMLImageElement).alt.trim();if(alt){const caption=document.createElement('figcaption');caption.textContent=alt;figure.append(caption);}}
 const nodes=[...source.children] as HTMLElement[];
 for(let i=0;i<nodes.length;i++){const node=nodes[i]!;if(node.matches('[data-page-break]')){if(hasContent())next();continue;}
   if(/^H[1-6]$/.test(node.tagName)&&nodes[i+1]&&!nodes[i+1]!.matches('[data-page-break]')){const following=nodes[i+1]!.cloneNode(true) as HTMLElement;content.append(node,following);const ok=fits();following.remove();node.remove();if(!ok&&hasContent())next();}
   if(append(node))continue;if(hasContent()){const heading=content.lastElementChild;if(heading&&/^H[1-6]$/.test(heading.tagName)){heading.remove();if(hasContent())next();content.append(heading);if(!append(node))split(node);continue;}next();}if(!append(node))split(node);
 }
 for(let i=pages.length-1;i>=0;i--)if(!pages[i]!.firstElementChild!.children.length){pages[i]!.remove();pages.splice(i,1);}
 if(!pages.length)throw new Error('请先填写文章内容');
 pages.forEach((card,index)=>{card.lastElementChild!.innerHTML=`<span></span><span>${String(index+1).padStart(2,'0')} / ${String(pages.length).padStart(2,'0')}</span>`;if((card.firstElementChild as HTMLElement).scrollHeight>(card.firstElementChild as HTMLElement).clientHeight+1)throw new Error(`第${index+1}页内容溢出，未导出`);});return pages;
}
export async function knowledgeBlobs(pages:HTMLElement[],variant:'cards'|'fragment'='cards'){const blobs:Blob[]=[];for(const page of pages){if(variant==='fragment'){const content=page.firstElementChild as HTMLElement;const last=content.lastElementChild;if(!last)throw new Error('格式图片内容为空');const height=Math.min(1440,Math.ceil(last.getBoundingClientRect().bottom-page.getBoundingClientRect().top+parseFloat(getComputedStyle(page).paddingBottom)));page.lastElementChild!.remove();content.style.height='auto';page.style.height=height+'px';}
 const height=Math.round(page.getBoundingClientRect().height);const blob=await withTimeout((async()=>{const svg=await toSvg(page,{pixelRatio:1,cacheBust:false,skipFonts:true,width:1080,height});const image=new Image();image.src=svg;await image.decode();const canvas=document.createElement('canvas');canvas.width=1080;canvas.height=height;const ctx=canvas.getContext('2d');if(!ctx)throw new Error('本地画布不可用');ctx.drawImage(image,0,0);return new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/png'));})(),15000,'单页图片导出超时，请重试本地排版');if(!blob||blob.type!=='image/png')throw new Error('未生成有效PNG');const head=new Uint8Array(await blob.slice(0,8).arrayBuffer());if(![137,80,78,71,13,10,26,10].every((n,i)=>head[i]===n))throw new Error('PNG文件头不完整');blobs.push(blob);await new Promise(r=>setTimeout(r,0));}return blobs;}

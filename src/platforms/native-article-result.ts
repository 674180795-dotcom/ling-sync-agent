/** Normal public DOM and exact ordered image bytes; cloned carousel slides are excluded. */
export async function nativeArticleResult(expected:{title:string;text:string;owner:string;hashes:string[];pixelHashes?:string[];covers:string[];coverHashes?:string[];imagePost:boolean;formatSignature?:string;detailed:boolean}){
    const norm=(text:string)=>text.replace(/\u00a0/g,' ').replace(/[\u200b\ufeff]/g,'').replace(/\s+/g,' ').trim();const visible=(e:Element)=>!!e.getClientRects().length;
    let root:HTMLElement;let images:HTMLImageElement[];
    if(location.origin==='https://www.xiaohongshu.com'){
     const roots=[...document.querySelectorAll<HTMLElement>('.note-container')].filter(visible).filter(e=>norm(e.querySelector('#detail-title')?.textContent||'')===expected.title&&norm(e.querySelector('#detail-desc')?.textContent||'')===expected.text&&[...e.querySelectorAll('.author-container .name,.author-wrapper .name,.info .name')].some(owner=>norm(owner.textContent||'')===expected.owner));
     if(roots.length!==1||!expected.imagePost)return;root=roots[0]!;
     const slides=[...root.querySelectorAll<HTMLElement>('.swiper-slide:not(.swiper-slide-duplicate)')].sort((a,b)=>Number(a.dataset.swiperSlideIndex)-Number(b.dataset.swiperSlideIndex));
     if(slides.length!==expected.hashes.length||slides.some((slide,index)=>slide.dataset.swiperSlideIndex!==String(index)))return;
     images=[];for(const slide of slides){const list=[...slide.querySelectorAll<HTMLImageElement>('.note-slider-img img')];if(list.length!==1)return;images.push(list[0]!);}
    }else if(location.origin==='https://www.bilibili.com'){
     const containers=[...document.querySelectorAll<HTMLElement>('.bili-opus-view')].filter(visible).filter(e=>norm(e.querySelector('.opus-module-author__name')?.textContent||'')===expected.owner&&norm(e.querySelector('.opus-module-title__text')?.textContent||'')===expected.title);
     if(containers.length!==1)return;const bodies=[...containers[0]!.querySelectorAll<HTMLElement>('.opus-module-content')];if(bodies.length!==1)return;root=bodies[0]!;
     const copy=root.cloneNode(true) as HTMLElement;for(const block of copy.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,blockquote,pre'))block.append(document.createTextNode('\n'));if(norm(copy.textContent||'')!==expected.text)return;
     images=[...root.querySelectorAll<HTMLImageElement>('img')];
    }else{
    const owners=[...document.querySelectorAll<HTMLElement>('.author-name,.username,.nickname,[class*="author-name"],[class*="user-name"]')].filter(visible).filter(e=>norm(e.textContent||'')===expected.owner);if(!owners.length)return;
    const titles=[...document.querySelectorAll('h1,[class*="title"]')].filter(visible).filter(e=>norm(e.textContent||'')===expected.title);if(!titles.length)return;
    const candidates=[...document.querySelectorAll<HTMLElement>('article,.article-holder,.opus-module-content,.note-content,[class*="article-content"]')].filter(visible);
    const matches=candidates.filter(root=>{const copy=root.cloneNode(true) as HTMLElement;for(const node of copy.querySelectorAll('h1'))if(norm(node.textContent||'')===expected.title)node.remove();for(const node of copy.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,blockquote,pre'))node.append(document.createTextNode('\n'));return norm(copy.textContent||'')===expected.text;});
    const minimal=matches.filter(root=>!matches.some(other=>other!==root&&root.contains(other)));if(minimal.length!==1)return;
    root=minimal[0]!;
    images=[...root.querySelectorAll<HTMLImageElement>('img')];
    }
    if(!expected.imagePost){
     if(!expected.formatSignature)return;
     const bodyText=(e:HTMLElement)=>{const copy=e.cloneNode(true) as HTMLElement;for(const placeholder of copy.querySelectorAll('button,input,textarea,.eva3-image-caption.is-placeholder[data-empty="true"]'))placeholder.remove();for(const pre of copy.querySelectorAll('pre'))pre.replaceWith(document.createTextNode(pre.querySelector('code')?.textContent||pre.textContent||''));for(const block of copy.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,blockquote'))block.append(document.createTextNode('\n'));for(const leaf of [...copy.querySelectorAll('*')])if(!leaf.children.length&&leaf.textContent?.trim()==='•')leaf.remove();return norm(copy.textContent||'');};
     const tags=['h1','h2','h3','h4','h5','h6','strong','em','blockquote',...(expected.detailed?['ul','ol']:[]),'li','table','pre','code','a'];
     const signature=tags.map(tag=>{const selector=tag==='strong'?'strong,b,span[style*="font-weight: bold"],span[style*="font-weight: 700"]':tag==='em'?'em,i':tag;const elements=[...root.querySelectorAll<HTMLElement>(selector)];return expected.detailed?JSON.stringify([tag,elements.map(e=>[bodyText(e),tag==='a'?e.getAttribute('href'):''])]):`${tag}:${elements.length}`;}).join('|');
     if(signature!==expected.formatSignature)return;
    }
    const originalImage=(source:string)=>{const u=new URL(source,location.href);if(location.origin==='https://www.bilibili.com'&&/^i\d+\.hdslb\.com$/.test(u.hostname)&&/^\/bfs\/(?:new_dyn|article)\//.test(u.pathname))u.pathname=u.pathname.replace(/\.(png|jpe?g|webp)@[^/]+$/i,'.$1');return u;};
    if(images.length!==expected.hashes.length)return;
    for(let index=0;index<images.length;index++){try{
     const image=images[index]!,u=originalImage(image.currentSrc||image.src);if(u.protocol!=='https:')return;
     const response=await fetch(u.href,{signal:AbortSignal.timeout(10000)});if(!response.ok)return;const bytes=await response.arrayBuffer();if(bytes.byteLength>32*1024*1024)return;
     const sha=async(data:BufferSource)=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',data))].map(v=>v.toString(16).padStart(2,'0')).join('');
     if(await sha(bytes)===expected.hashes[index])continue;
     const pixels=expected.hashes[index]?.startsWith('pixels-sha256:')?expected.hashes[index]:expected.pixelHashes?.[index];if(!pixels)return;
     const bitmap=await createImageBitmap(new Blob([bytes]),{colorSpaceConversion:'none',premultiplyAlpha:'none'});
     try{if(bitmap.width*bitmap.height>32_000_000)return;const canvas=new OffscreenCanvas(bitmap.width,bitmap.height),ctx=canvas.getContext('2d');if(!ctx)return;ctx.drawImage(bitmap,0,0);if('pixels-sha256:'+bitmap.width+':'+bitmap.height+':'+await sha(ctx.getImageData(0,0,bitmap.width,bitmap.height).data)!==pixels)return;}finally{bitmap.close();}
    }catch{return;}}
    if(!expected.imagePost&&expected.coverHashes?.length){
     const coverImages=[...document.querySelectorAll<HTMLImageElement>('.bili-opus-view .opus-module-top__album__cover img')];if(coverImages.length!==expected.coverHashes.length)return;
     for(let index=0;index<coverImages.length;index++){try{const response=await fetch(originalImage(coverImages[index]!.currentSrc||coverImages[index]!.src).href,{signal:AbortSignal.timeout(10000)});if(!response.ok)return;const bytes=await response.arrayBuffer();if(bytes.byteLength>32*1024*1024)return;const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');if(hash!==expected.coverHashes[index])return;}catch{return;}}
    }
    const allImages=[...document.querySelectorAll<HTMLImageElement>('img')].map(img=>{try{const u=new URL(img.currentSrc||img.src);return u.origin+u.pathname;}catch{return '';}});
    if(!expected.imagePost&&!expected.coverHashes?.length&&expected.covers.some(cover=>!allImages.includes(cover)))return;
    return {url:location.href,id:location.pathname.split('/').filter(Boolean).at(-1)!,mediaCount:images.length};
   }

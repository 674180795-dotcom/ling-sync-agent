import {verifyArticlePublication} from '../src/platforms/article-result';
import {newDraft,type PublishTask} from '../src/core/model';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {webcrypto} from 'node:crypto';
import {nativeArticleResult} from '../src/platforms/native-article-result';
const bytes=[new Uint8Array([1,2,3]),new Uint8Array([4,5,6]),new Uint8Array([7,8,9])];
const sha=async(data:Uint8Array)=>Buffer.from(await webcrypto.subtle.digest('SHA-256',new Uint8Array(data).buffer)).toString('hex');
const expected=async()=>({title:'阅读练习',text:'#测试作者 #AI',owner:'测试作者',hashes:await Promise.all(bytes.map(sha)),covers:[],imagePost:true,detailed:true});
beforeEach(()=>{
 vi.stubGlobal('location',new URL('https://www.xiaohongshu.com/explore/123456abcdef'));
 vi.stubGlobal('crypto',webcrypto);
 vi.spyOn(HTMLElement.prototype,'getClientRects').mockReturnValue({length:1} as DOMRectList);
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>({ok:true,arrayBuffer:async()=>bytes[Number(url.match(/(\d)\.png/)![1])]!.slice().buffer})));
 document.body.innerHTML='<div class="note-container"><div class="info"><a class="name">测试作者</a></div><div class="note-content"><h1 id="detail-title">阅读练习</h1><div id="detail-desc">#测试作者 #AI</div><span>3分钟前 辽宁</span></div><div class="swiper-slide swiper-slide-duplicate" data-swiper-slide-index="2"><div class="note-slider-img"><img src="https://cdn.example.com/2.png"></div></div>'+[0,1,2].map(i=>'<div class="swiper-slide" data-swiper-slide-index="'+i+'"><div class="note-slider-img"><img src="https://cdn.example.com/'+i+'.png"></div></div>').join('')+'</div>';
});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
it('小红书正常公开轮播排除克隆页，按原生页序核对全部图片及描述',async()=>{
 expect(await nativeArticleResult(await expected())).toMatchObject({id:'123456abcdef',mediaCount:3});expect(fetch).toHaveBeenCalledTimes(3);
});
it('相同数量但图片或图一封面字节变化时不通过',async()=>{
 document.querySelector<HTMLImageElement>('.swiper-slide:not(.swiper-slide-duplicate) img')!.src='https://cdn.example.com/1.png';expect(await nativeArticleResult(await expected())).toBeUndefined();
});
it('作者、描述和连续页序分别核对，不把管理记录当公开证明',async()=>{
 document.querySelector('.name')!.textContent='其他账号';expect(await nativeArticleResult(await expected())).toBeUndefined();document.querySelector('.name')!.textContent='测试作者';
 document.querySelector('#detail-desc')!.textContent='#AI';expect(await nativeArticleResult(await expected())).toBeUndefined();document.querySelector('#detail-desc')!.textContent='#测试作者 #AI';
 document.querySelector<HTMLElement>('.swiper-slide:not(.swiper-slide-duplicate)')!.dataset.swiperSlideIndex='1';expect(await nativeArticleResult(await expected())).toBeUndefined();
});
it('B站按正常DOM原始资源核对正文图片和独立封面，不按AVIF缩略图或CDN主机名放行',async()=>{
 vi.stubGlobal('location',new URL('https://www.bilibili.com/opus/123456789'));
 document.body.innerHTML='<div class="bili-opus-view"><span class="opus-module-title__text">阅读练习</span><div class="opus-module-author__name">测试作者</div><div class="opus-module-top__album__cover"><img src="https://i2.hdslb.com/bfs/new_dyn/0.png@1416w_798h_1c.webp"></div><div class="opus-module-content"><p>正文</p>'+[0,1,2].map(i=>'<img src="https://i2.hdslb.com/bfs/new_dyn/'+i+'.png@1192w.avif">').join('')+'</div></div>';
 const formatSignature=['h1','h2','h3','h4','h5','h6','strong','em','blockquote','ul','ol','li','table','pre','code','a'].map(tag=>JSON.stringify([tag,[]])).join('|');
 const proof={...await expected(),text:'正文',imagePost:false,formatSignature,coverHashes:[await sha(bytes[0]!)]};
 expect(await nativeArticleResult(proof)).toMatchObject({mediaCount:3,id:'123456789'});
 expect(fetch).toHaveBeenCalledWith('https://i2.hdslb.com/bfs/new_dyn/0.png',expect.anything());
 document.querySelector<HTMLImageElement>('.opus-module-top__album__cover img')!.src='https://i2.hdslb.com/bfs/new_dyn/1.png@1416w_798h_1c.webp';
 expect(await nativeArticleResult(proof)).toBeUndefined();
});
it('编码不同只允许原尺寸全部RGBA一致，不以缩放或相似图替代',async()=>{
 let width=3;
 vi.stubGlobal('createImageBitmap',vi.fn(async(blob:Blob)=>({width,height:1,values:new Uint8Array(await blob.arrayBuffer()),close:vi.fn()})));
 vi.stubGlobal('OffscreenCanvas',class {
  image:{values:Uint8Array}|undefined;constructor(public width:number,public height:number){}
  getContext(){const canvas=this;return{drawImage(image:{values:Uint8Array}){canvas.image=image;},getImageData(){const data=new Uint8ClampedArray(canvas.width*4);canvas.image!.values.forEach((v,i)=>{data[i*4]=v;data[i*4+3]=255;});return{data};}};}
 });
 const pixels=await Promise.all(bytes.map(data=>sha(new Uint8Array([...data].flatMap(n=>[n,0,0,255])))));
 const proof={...await expected(),hashes:['preview-0','preview-1','preview-2'],pixelHashes:pixels.map(hash=>'pixels-sha256:3:1:'+hash)};
 expect(await nativeArticleResult(proof)).toMatchObject({mediaCount:3});
 width=4;expect(await nativeArticleResult(proof)).toBeUndefined();
 width=3;proof.pixelHashes[1]='pixels-sha256:3:1:'+await sha(new Uint8Array([4,0,0,255,5,0,0,255,0,0,0,255]));expect(await nativeArticleResult(proof)).toBeUndefined();
});

it.each([true,false])('原编辑页关闭后只在本工作台窗口寻找唯一普通结果页：matching=%s',async matching=>{
 const title='阅读练习';const task:PublishTask={id:crypto.randomUUID(),batchId:crypto.randomUUID(),platform:'bilibili',targetId:'',snapshot:{...newDraft('article'),title,markdown:'正文'},status:'unknown',operation:'publish',progress:'结果待核对',createdAt:1,updatedAt:1,attemptId:crypto.randomUUID(),publicationAttemptedAt:1,source:{windowId:6,tabId:1},proof:{bodyDigest:'frozen',mediaHashes:['image']},articlePlan:{route:'native_article',rendererVersion:'knowledge-2',bodyMediaIds:['image'],prepared:true,accountLabel:'测试作者'}};
 const execute=vi.fn();const query=vi.fn(async()=>[{id:2,url:'https://www.bilibili.com/opus/123456789',title:matching?title+' - 哔哩哔哩':'另一篇文章'}]);
 vi.stubGlobal('chrome',{tabs:{query},scripting:{executeScript:execute},permissions:{contains:vi.fn().mockResolvedValueOnce(true).mockResolvedValue(false)}});
 await expect(verifyArticlePublication(task)).rejects.toMatchObject({code:matching?'PERMISSION_REQUIRED':'ARTICLE_RESULT_PENDING'});expect(query).toHaveBeenCalledWith({windowId:6});expect(execute).not.toHaveBeenCalled();
});

it('结果主站未授权时先明确请求连接，不把隐藏的标签URL误报为无结果',async()=>{
 const task={publicationAttemptedAt:1,platform:'bilibili',articlePlan:{prepared:true},proof:{bodyDigest:'frozen',mediaHashes:[]}} as unknown as PublishTask;
 const query=vi.fn();vi.stubGlobal('chrome',{permissions:{contains:async()=>false},tabs:{query}});
 await expect(verifyArticlePublication(task)).rejects.toMatchObject({code:'PERMISSION_REQUIRED'});expect(query).not.toHaveBeenCalled();
});

import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {nativeArticleEditor} from '../src/platforms/native-article-editor';
beforeEach(()=>{document.body.innerHTML='';Object.defineProperty(document.body,'innerText',{configurable:true,get(){return this.textContent||'';}});vi.spyOn(Element.prototype,'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();document.body.innerHTML='';});
it('B站图片控件和空注释提示不进入正文证明，真实注释继续核对',async()=>{
 vi.stubGlobal('location',{origin:'https://member.bilibili.com'});
 document.body.innerHTML='<textarea class="title-input__inner">标题</textarea><div class="tiptap ProseMirror" contenteditable="true"><h2>阅读</h2><p>正文</p><button>编辑图片</button><div class="eva3-image-caption is-placeholder" data-empty="true">点此添加图片注释，最多100字（可选）</div><p>真实图注</p></div><p>10/100000</p>';
 const read=await nativeArticleEditor('bilibili','read',{text:'阅读 正文 真实图注',html:'<h2>阅读</h2><p>正文</p><p>真实图注</p>'});
 expect('bodyMatched' in read&&read.bodyMatched).toBe(true);expect('body' in read&&read.body).not.toContain('编辑图片');expect('nativeCharacters' in read&&read.nativeCharacters).toBe(10);
});
it('抖音带加号的替换封面按钮仍识别为待确认裁剪框',async()=>{
 vi.stubGlobal('location',{origin:'https://creator.douyin.com'});
 document.body.innerHTML='<input placeholder="请输入文章标题，最多不超过30个字"><div class="tiptap ProseMirror" contenteditable="true"></div><button><span>+</span>替换封面</button><button>完成</button>';
 const read=await nativeArticleEditor('douyin','read');expect('coverDialogOpen' in read&&read.coverDialogOpen).toBe(true);
});
it('B站没有标准dialog角色的裁剪框通过实际作用域确认一次',async()=>{
 vi.stubGlobal('location',{origin:'https://member.bilibili.com'});
 document.body.innerHTML='<div class="vui_dialog--content">选择封面的截取位置<button>取消</button><button id="confirm">确定</button></div>';
 const confirm=vi.fn();document.querySelector('#confirm')!.addEventListener('click',confirm);
 await nativeArticleEditor('bilibili','cover_confirm');expect(confirm).toHaveBeenCalledTimes(1);
});
it('图片插入选区未同步时停止，不能落到其他段落',async()=>{
 vi.stubGlobal('location',{origin:'https://creator.douyin.com'});const id=crypto.randomUUID();
 document.body.innerHTML=`<textarea placeholder="输入标题"></textarea><div class="tiptap ProseMirror" contenteditable="true"><p>[灵同步图片 ${id}]</p></div>`;
 vi.spyOn(document,'getSelection').mockReturnValue({removeAllRanges(){},addRange(){},toString(){return '';}} as unknown as Selection);
 expect((await nativeArticleEditor('douyin','upload',{slot:'body',imageId:id,mime:'image/png',bytes:[137,80]}))).toEqual({uiError:'原生正文插图选区未同步'});
});
it('半个图片标记同样阻止后续排版，不会隐藏为无待处理图片',async()=>{
 vi.stubGlobal('location',{origin:'https://creator.xiaohongshu.com'});
 document.body.innerHTML='<textarea placeholder="输入标题"></textarea><div class="tiptap ProseMirror" contenteditable="true"><p>[灵同步图片 abc</p></div>';
 const read=await nativeArticleEditor('xiaohongshu','read');expect('pendingMarkers' in read&&read.pendingMarkers).toBe(1);
});
it('格式标签数量相同但强调落在不同正文时仍拒绝',async()=>{
 vi.stubGlobal('location',{origin:'https://member.bilibili.com'});
 document.body.innerHTML='<textarea class="title-input__inner">标题</textarea><div class="tiptap ProseMirror" contenteditable="true"><p>第一与<strong>第二</strong></p></div>';
 const read=await nativeArticleEditor('bilibili','read',{text:'第一与第二',html:'<p><strong>第一</strong>与第二</p>',formatVersion:'detailed'});
 expect('bodyMatched' in read&&read.bodyMatched).toBe(true);expect('formatMatched' in read&&read.formatMatched).toBe(false);
});
it('小红书下一步出现但封面图片未完成时继续等待排版',async()=>{
 vi.stubGlobal('location',{origin:'https://creator.xiaohongshu.com'});
 document.body.innerHTML='<button>下一步</button><img src="https://example.com/aigc_cover_images/test">';
 const read=await nativeArticleEditor('xiaohongshu','read');expect('stage' in read&&read.stage).toBe('loading');
});
it('原生话题搜索使用普通文字输入，不发送会误确认旧选择的Enter',async()=>{
 vi.stubGlobal('location',{origin:'https://creator.douyin.com'});
 document.body.innerHTML='<div><span class="topicText-test">#测试作者</span></div><button id="open">修改话题</button><div id="modal"></div>';
 const modal=document.querySelector('#modal')!;document.querySelector('#open')!.addEventListener('click',()=>{modal.innerHTML='<input placeholder="搜索或输入你想添加的话题"><div id="results"></div><button id="confirm">1/5 确认添加</button>';modal.querySelector('#confirm')!.addEventListener('click',()=>{document.body.insertAdjacentHTML('beforeend','<span class="topicText-test">#AI</span>');modal.replaceChildren();});});
 const enter=vi.fn();document.addEventListener('keydown',enter);
 const command=vi.fn((_name:string,_ui:boolean,text:string)=>{const input=modal.querySelector('input')!;input.value=text;input.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:text}));modal.querySelector('#results')!.innerHTML='<div class="dropdownItem-test"><span class="topicName-test">#AI</span></div>';return true;});
 Object.defineProperty(document,'execCommand',{configurable:true,value:command});
 try{const read=await nativeArticleEditor('douyin','tag',{tag:'AI'});expect(command).toHaveBeenCalledWith('insertText',false,'AI');expect(enter).not.toHaveBeenCalled();expect('topicNames' in read&&read.topicNames).toEqual(['测试作者','AI']);}
 finally{document.removeEventListener('keydown',enter);delete (document as unknown as {execCommand?:unknown}).execCommand;}
});
it('封面入口先完成普通悬停，才能打开本地上传菜单',async()=>{
 vi.stubGlobal('location',{origin:'https://creator.xiaohongshu.com'});
 document.body.innerHTML='<div class="tab active">封面设置</div><div data-dom-type="cover"><div><img src="https://example.com/aigc_cover_images/test"></div></div>';
 const image=document.querySelector('img')!;let hovered=false;image.addEventListener('mousemove',()=>{hovered=true;});image.addEventListener('click',()=>{if(hovered)document.body.insertAdjacentHTML('beforeend','<div class="menu-item"><div class="text">从本地上传</div></div>');});
 const read=await nativeArticleEditor('xiaohongshu','cover_open',{attemptKey:'test'});expect('uiError' in read).toBe(false);expect(hovered).toBe(true);expect(document.querySelector('[data-ling-sync-article-cover-key="test"]')).not.toBeNull();
});

it('发布设置独立记录，公开范围或评论及声明改变时可识别',async()=>{
 vi.stubGlobal('location',{origin:'https://member.bilibili.com'});
 document.body.innerHTML='<label>所有人可见<input type="radio" value="2" checked></label><label>AI辅助创作<input type="checkbox"></label>';
 const first=await nativeArticleEditor('bilibili','read');expect('publicationSettings' in first).toBe(true);
 document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked=true;
 const second=await nativeArticleEditor('bilibili','read');expect('publicationSettings' in second&&'publicationSettings' in first&&second.publicationSettings!==first.publicationSettings).toBe(true);
 vi.unstubAllGlobals();
});
it('小红书发布设置只核对发布表单，排除页面外控件且保留表单变化',async()=>{
 vi.stubGlobal('location',{origin:'https://creator.xiaohongshu.com'});
 document.body.innerHTML='<div class="publish-page"><label>允许复制<input type="checkbox" checked></label></div><div id="other"><input type="checkbox"></div>';
 const first=await nativeArticleEditor('xiaohongshu','read');
 document.querySelector('#other')!.remove();
 const second=await nativeArticleEditor('xiaohongshu','read');
 expect('publicationSettings' in first&&'publicationSettings' in second&&second.publicationSettings).toBe('publicationSettings' in first&&first.publicationSettings);
 document.querySelector<HTMLInputElement>('.publish-page input')!.checked=false;
 const third=await nativeArticleEditor('xiaohongshu','read');
 expect('publicationSettings' in second&&'publicationSettings' in third&&third.publicationSettings).not.toBe('publicationSettings' in second&&second.publicationSettings);
});

it('B站专栏只在明确请求时勾选唯一原创声明，并核对状态',async()=>{
 vi.stubGlobal('location',{origin:'https://member.bilibili.com'});
 document.body.innerHTML='<label><span>声明此文章为原创，未经授权禁止转载</span><input type="checkbox"></label>';
 for(const e of document.querySelectorAll<HTMLElement>('*'))e.getClientRects=()=>({length:1}) as DOMRectList;
 const {nativeArticleEditor}=await import('../src/platforms/native-article-editor');
 const result=await nativeArticleEditor('bilibili','original');expect(result).not.toHaveProperty('uiError');expect(document.querySelector('input')!.checked).toBe(true);
 document.body.insertAdjacentHTML('beforeend','<label>声明此文章为原创，未经授权禁止转载<input type="checkbox"></label>');
 for(const e of document.querySelectorAll<HTMLElement>('*'))e.getClientRects=()=>({length:1}) as DOMRectList;
 expect(await nativeArticleEditor('bilibili','original')).toHaveProperty('uiError');expect(document.querySelectorAll('input')[1]!.checked).toBe(false);
});

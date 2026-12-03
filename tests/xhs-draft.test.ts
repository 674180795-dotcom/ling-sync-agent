import {afterEach,expect,it,vi} from 'vitest';
import {nativeXhsDraft} from '../src/platforms/native-xhs-draft';

afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();document.body.innerHTML='';});
function setup(count:number,ids:string[]){
 vi.stubGlobal('location',{origin:'https://creator.xiaohongshu.com'});
 document.body.innerHTML=`<div class="name-box">测试账号</div><div class="draft-drawer"><div class="tab-item active">图文笔记(${count})</div>${ids.map(id=>`<div class="draft-item" data-draft-id="${id}"><div class="draft-title-text">标题</div><div class="btn">编辑</div></div>`).join('')}<button class="d-drawer-close">关闭</button></div>`;
 for(const e of document.querySelectorAll<HTMLElement>('*'))e.getClientRects=()=>({length:1}) as DOMRectList;
}
it('refuses a full draft box before saving',async()=>{
 setup(100,Array.from({length:100},(_,i)=>String(i)));
 expect(await nativeXhsDraft('baseline')).toMatchObject({error:expect.stringContaining('已满')});
});
it('refuses to open a draft if an old entry disappeared',async()=>{
 setup(1,['new']);
 expect(await nativeXhsDraft('reopen',{ids:['old'],account:'测试账号'},'标题')).toMatchObject({error:expect.stringContaining('原有草稿列表已变化')});
});
it('refuses a different account without touching the draft',async()=>{
 setup(1,['new']);const edit=vi.fn();document.querySelector('.btn')!.addEventListener('click',edit);
 expect(await nativeXhsDraft('reopen',{ids:[],account:'其他账号'},'标题')).toMatchObject({error:expect.stringContaining('账号已变化')});
 expect(edit).not.toHaveBeenCalled();
});
it('selects the long-article draft list and opens only the uniquely added title',async()=>{
 setup(1,['old']);
 const tab=document.querySelector('.tab-item')!;tab.textContent='长文笔记(2)';
 const drawer=document.querySelector('.draft-drawer')!;
 drawer.insertAdjacentHTML('beforeend','<div class="draft-item" data-draft-id="new"><div class="draft-title-text">独立文章</div><div class="btn">编辑</div></div>');
 for(const e of document.querySelectorAll<HTMLElement>('*'))e.getClientRects=()=>({length:1}) as DOMRectList;
 const edit=vi.fn();drawer.querySelectorAll('.btn')[1]!.addEventListener('click',edit);
 expect(await nativeXhsDraft('reopen',{ids:['old'],account:'测试账号'},'独立文章','article')).toMatchObject({opened:true,id:'new'});
 expect(edit).toHaveBeenCalledOnce();
});

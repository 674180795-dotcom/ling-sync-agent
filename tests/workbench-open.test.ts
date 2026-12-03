import {afterEach,expect,it,vi} from 'vitest';
import {openWorkbench} from '../src/core/workbench-open';
afterEach(()=>vi.unstubAllGlobals());
it('同窗口连续点击只创建一个工作台，其他窗口独立',async()=>{
 const create=vi.fn(async()=>({id:99}));vi.stubGlobal('chrome',{runtime:{getURL:()=> 'chrome-extension://test/workbench.html'},tabs:{query:vi.fn(async()=>[]),create,update:vi.fn()}});
 await Promise.all([openWorkbench(4),openWorkbench(4),openWorkbench(5)]);expect(create.mock.calls).toHaveLength(2);expect(create).toHaveBeenCalledWith({windowId:4,url:'chrome-extension://test/workbench.html',active:true});
});
it('激活已有工作台不导航、不刷新、不误用其他扩展页面',async()=>{
 const update=vi.fn(),create=vi.fn();vi.stubGlobal('chrome',{runtime:{getURL:()=> 'chrome-extension://test/workbench.html'},tabs:{query:vi.fn(async()=>[{id:10,url:'chrome-extension://test/options.html'},{id:11,url:'chrome-extension://test/workbench.html#editing'}]),create,update}});
 await openWorkbench(4);expect(update).toHaveBeenCalledExactlyOnceWith(11,{active:true});expect(create).not.toHaveBeenCalled();
});

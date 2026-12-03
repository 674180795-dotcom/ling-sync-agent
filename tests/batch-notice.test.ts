import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {BatchNotice} from '../src/ui/BatchNotice';
import {newDraft,type TaskSummary} from '../src/core/model';
let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
const task=(batchId='batch',status:TaskSummary['status']='failed'):TaskSummary=>({id:'task',batchId,platform:'douyin',targetId:'',snapshot:newDraft('article'),status,createdAt:1,updatedAt:1,attemptId:'attempt',progress:'等待核对',error:{code:'READBACK_FAILED',message:'正文尚未通过核对',retrySafe:false}});
const render=async(tasks:TaskSummary[])=>act(async()=>root.render(createElement(BatchNotice,{tasks,busy:false,onOpen:vi.fn()})));
beforeEach(()=>{localStorage.clear();host=document.createElement('div');document.body.append(host);root=createRoot(host);});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();});
it('状态刷新不自动展开错误详情，用户展开后刷新仍保持展开',async()=>{
 await render([task()]);expect(host.textContent).not.toContain('正文尚未通过核对');expect(host.textContent).toContain('失败 1');
 await render([task('batch','unknown')]);expect(host.querySelector('.batch-details')).toBeNull();expect(host.textContent).toContain('待核对 1');
 await act(async()=>host.querySelector<HTMLButtonElement>('.batch-toggle')!.click());await render([task()]);expect(host.textContent).toContain('正文尚未通过核对');expect(host.textContent).toContain('打开原任务');
});
it('关闭按批次持久保存，工作台重新挂载不重新弹出，下一批默认折叠',async()=>{
 await render([task()]);await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="关闭同步提醒"]')!.click());expect(host.textContent).toBe('');
 await act(async()=>root.unmount());root=createRoot(host);await render([task()]);expect(host.textContent).toBe('');await render([task('next')]);expect(host.querySelector('.batch-toggle')?.getAttribute('aria-expanded')).toBe('false');
});
it('存储不可用仍能关闭本批通知',async()=>{
 await render([task()]);vi.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw new Error('storage unavailable');});await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="关闭同步提醒"]')!.click());expect(host.textContent).toBe('');
});

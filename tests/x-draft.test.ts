import { afterEach, expect, it, vi } from 'vitest';
import { nativeXDraft } from '../src/platforms/native-x-draft';
import { XPostAdapter } from '../src/platforms/x-post-adapter';
import { FillAdapter } from '../src/platforms/fill-adapter';
import { newDraft } from '../src/core/model';

function showElements() {
  for (const element of document.querySelectorAll<HTMLElement>('*')) {
    element.getClientRects = () => ({ length: 1 }) as DOMRectList;
  }
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.innerHTML = ''; });

it('saves through the confirmation dialog without pressing publish', async () => {
  vi.stubGlobal('location', { origin: 'https://x.com' });
  document.body.innerHTML = '<button data-testid="app-bar-close">close</button><button id="publish">发布</button>';
  showElements();
  const publish = vi.fn();
  const save = vi.fn(() => {
    document.body.insertAdjacentHTML('beforeend', '<div role="alert">你的草稿已保存。</div>');
    showElements();
  });
  document.querySelector('#publish')!.addEventListener('click', publish);
  document.querySelector('[data-testid="app-bar-close"]')!.addEventListener('click', () => {
    document.body.insertAdjacentHTML('beforeend', '<div role="alertdialog"><button>保存</button><button>放弃</button></div>');
    showElements();
    document.querySelector('[role="alertdialog"] button')!.addEventListener('click', save);
  });
  expect(await nativeXDraft('save')).toMatchObject({ notice: expect.stringContaining('保存') });
  expect(save).toHaveBeenCalledTimes(1);
  expect(publish).not.toHaveBeenCalled();
});

it('reopens the draft in the source window and restores focus after verification', async () => {
  const evidence = { kind: 'editor_readback' as const, checkedAt: 1, url: 'https://x.com/' };
  vi.spyOn(FillAdapter.prototype, 'verifyDraft').mockResolvedValue(evidence);
  const get = vi.fn(async (id: number) => id === 10
    ? { id, active: true, windowId: 1, url: 'chrome-extension://test/workbench.html' }
    : { id, active: false, windowId: 1, url: 'https://x.com/compose/post' });
  const update = vi.fn(async () => ({}));
  vi.stubGlobal('chrome', {
    tabs: { get, update, query: vi.fn(async () => [{ id: 20 }]) },
    scripting: { executeScript: vi.fn(async () => [{ result: { opened: true } }]) },
  });
  const task = {
    id: 'task', platform: 'x', operation: 'save_draft', tabId: 20,
    source: { tabId: 10, windowId: 1 }, snapshot: newDraft('post'),
    proof: { bodyDigest: 'a'.repeat(64), mediaHashes: [] },
  } as any;
  const result = await new XPostAdapter().verifyDraft(task);
  expect(result.kind).toBe('editor_reload');
  expect(update).toHaveBeenNthCalledWith(1, 20, { url: 'https://x.com/compose/post/unsent/drafts', active: true });
  expect(update).toHaveBeenNthCalledWith(2, 10, { active: true });
});

it('opens only one draft matching the complete text', async () => {
  vi.stubGlobal('location', { origin: 'https://x.com' });
  document.body.innerHTML = '<div role="dialog"><div role="dialog"><button>测试内容 #标签</button><button>其他内容</button></div></div>';
  showElements();
  const open = vi.fn();
  document.querySelector('button')!.addEventListener('click', open);
  expect(await nativeXDraft('reopen', '测试内容\n\n#标签')).toEqual({ opened: true });
  expect(open).toHaveBeenCalledTimes(1);
  document.querySelector('[role="dialog"]')!.insertAdjacentHTML('beforeend', '<button>测试内容 #标签</button>');
  showElements();
  await expect(nativeXDraft('reopen', '测试内容 #标签')).resolves.toEqual({ ambiguous: true });
  expect(open).toHaveBeenCalledTimes(1);
});

import { afterEach, expect, it, vi } from 'vitest';
import { legacyArticleLayout, legacyArticlePlan } from '../src/core/legacy-article';
import { adapters } from '../src/platforms/adapters';
import { newDraft } from '../src/core/model';
import { uploadZsxqImage } from '../src/platforms/native-image-picker';

afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ''; });

const image = (id: string, name: string) => ({ id, name, kind: 'image' as const, mime: 'image/png' as const, bytes: 10 });

it('keeps inline image occurrences in document order and appends unreferenced attachments', () => {
  const first = image('11111111-1111-4111-8111-111111111111', 'first.png');
  const second = image('22222222-2222-4222-8222-222222222222', 'second.png');
  const plan = legacyArticlePlan(`开头\n\n![二](ling-media://${second.id})\n\n中间\n\n![二](ling-media://${second.id})\n\n结尾`, [first, second]);
  expect(plan.markers.map(item => item.id)).toEqual([second.id, second.id, first.id]);
  expect(plan.html.indexOf(plan.markers[0]!.marker)).toBeLessThan(plan.html.indexOf('中间'));
  expect(plan.html.indexOf(plan.markers[1]!.marker)).toBeGreaterThan(plan.html.indexOf('中间'));
  expect(plan.html.indexOf(plan.markers[2]!.marker)).toBeGreaterThan(plan.html.indexOf('结尾'));
  expect(plan.html).not.toContain('图片未绑定');
});

it('rejects missing image bindings before interacting with a platform', () => {
  expect(() => legacyArticlePlan('![缺图](missing.png)', [])).toThrow('图片未绑定');
});

it('checks the position of a native image after its marker is replaced', () => {
  const marker = '[灵同步图片 11111111-1111-4111-8111-111111111111:0]';
  const root = (html: string) => new DOMParser().parseFromString(html, 'text/html').body;
  const expected = legacyArticleLayout(root(`<p>前文${marker}后文</p>`), [marker]);
  const correct = legacyArticleLayout(root('<p>前文<img src="https://example.com/image.png"><img class="ProseMirror-separator" alt="">后文</p>'), [marker]);
  const moved = legacyArticleLayout(root('<p>前文后文<img src="https://example.com/image.png"></p>'), [marker]);
  expect(expected.pending).toBe(1);
  expect(correct.pending).toBe(0);
  expect(correct.positions).toEqual(expected.positions);
  expect(moved.positions).not.toEqual(expected.positions);
  expect(expected.clean.textContent).toBe('前文后文');
});

it('keeps an uncertain unsaved editor open instead of reloading it', async () => {
  const reload = vi.fn();
  vi.stubGlobal('chrome', { tabs: { get: vi.fn(async () => ({ url: 'https://mp.weixin.qq.com/cgi-bin/appmsg' })), reload } });
  const task = { platform: 'weixin', snapshot: newDraft('article'), status: 'unknown', tabId: 12, inlineArticleVersion: 1 } as any;
  await expect(adapters.weixin.verifyDraft(task)).rejects.toMatchObject({ code: 'SAVE_RECEIPT_MISSING' });
  expect(reload).not.toHaveBeenCalled();
});

it('does not upload when an image insertion marker is duplicated', () => {
  const marker = '[灵同步图片 11111111-1111-4111-8111-111111111111:0]';
  vi.stubGlobal('location', { origin: 'https://wx.zsxq.com', href: 'https://wx.zsxq.com/article?groupId=12345' });
  document.body.innerHTML = `<div class="ql-editor" contenteditable="true"><p>${marker}</p><p>${marker}</p></div><div class="ql-toolbar"><button class="ql-image"></button></div>`;
  const click = vi.fn();
  document.querySelector('button')!.addEventListener('click', click);
  expect(() => uploadZsxqImage('12345', 'test.png', 'image/png', [137], marker)).toThrow('不唯一');
  expect(click).not.toHaveBeenCalled();
});

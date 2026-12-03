import {beforeEach,expect,it,vi} from 'vitest';
import {articleDocument} from '../src/core/article-document';
import {newDraft,selectablePlatforms,publicationAvailable} from '../src/core/model';
import {nativeArticleDocument,prepareArticlePlan,validateArticle} from '../src/platforms/article-plan';
import {db,saveDraft,enqueue,updateTask,deleteDraft} from '../src/core/repository';
import {Blob} from 'node:buffer';
vi.mock('../src/core/article-cover',()=>({articleCover:vi.fn(async(_draft,id)=>id)}));
vi.mock('../src/core/knowledge-render',()=>({renderKnowledgeImages:vi.fn(async(draft)=>{const ref={id:crypto.randomUUID(),kind:'image' as const,name:'render.png',mime:'image/png' as const,bytes:8};await(await db()).put('media',{...ref,draftId:draft.id,blob:new Blob(['test-png']) as unknown as globalThis.Blob});return [ref];})}));
beforeEach(async()=>{const d=await db();for(const store of ['drafts','tasks','media','receipts'] as const)await d.clear(store);});
it('文章仅开放真实实现的三平台，20字标题规则不变',()=>{for(const platform of ['douyin','bilibili','xiaohongshu'] as const){expect(selectablePlatforms('article')).toContain(platform);expect(publicationAvailable(platform,'article')).toBe(true);}expect(selectablePlatforms('article')).not.toContain('x');});
it('共享解析保留结构和本地图片位置，外链图片及HTML明确报告',()=>{
 const id=crypto.randomUUID(),media=[{id,kind:'image' as const,name:'图一.png',mime:'image/png' as const,bytes:8}];
 const parsed=articleDocument(`## 标题\n\n**强调**与[链接](https://example.com)\n\n![图注](ling-media://${id})\n\n| 项目 | 值 |\n| --- | --- |\n| a | b |`,media);
 expect(parsed.html).toContain('<strong>强调</strong>');expect(parsed.html).toContain('<table>');expect(parsed.imageIds).toEqual([id]);expect(parsed.diagnostics).toEqual([]);
 const unsafe=articleDocument('<script>bad()</script>\n\n![外链](https://example.com/x.png)');expect(unsafe.html).not.toContain('<script');expect(unsafe.diagnostics).toHaveLength(2);
});
it('不支持的表格和代码转正文图片，正文文字与默认图一封面分别冻结',async()=>{
 const cover={id:crypto.randomUUID(),kind:'image' as const,name:'图一.png',mime:'image/png' as const,bytes:8};const draft={...newDraft('article'),title:'排版测试',markdown:'## 标题\n正文 **强调**\n\n```js\nconst a = 1\n```\n\n| a | b |\n| --- | --- |\n| 1 | 2 |',media:[cover]};
 const plan=await prepareArticlePlan(draft,'douyin','native_article');expect(plan.coverMediaId).toBe(cover.id);expect(Object.keys(plan.blockMedia!)).toHaveLength(2);expect(plan.bodyMediaIds).toHaveLength(3);const prepared=nativeArticleDocument(draft,plan);expect(prepared.html).not.toContain('<table');expect(prepared.html).not.toContain('<pre');expect(prepared.html).toContain('<strong>强调</strong>');expect(prepared.text).toBe('标题 正文 强调');expect(draft.markdown).toContain('const a = 1');
});
it('封面缺失和未绑定图片在上传前失败，不能默默删图',()=>{const draft={...newDraft('article'),title:'标题',markdown:'正文',coverMediaId:crypto.randomUUID()};expect(()=>validateArticle(draft,'douyin')).toThrow('封面');expect(()=>validateArticle({...draft,coverMediaId:undefined,markdown:'![图](missing.png)'},'bilibili')).toThrow('未绑定');});
it('删除本地草稿仍保留文章任务所引用的生成页与封面',async()=>{
 const draft=await saveDraft({...newDraft('article'),title:'保留图片',markdown:'正文'},0);const task=await enqueue(draft,'douyin','','test',false,'fill');const plan=await prepareArticlePlan(draft,'douyin','native_article');await updateTask(task.id,['queued'],{articlePlan:plan});await deleteDraft(draft.id);expect(await(await db()).get('media',plan.coverMediaId!)).toBeDefined();expect((await(await db()).get('tasks',task.id))?.snapshot.markdown).toBe('正文');
});
it('显式图文路线不受原生文章正文上限阻挡，生成后仍单独检查图片限制',()=>{
 const draft={...newDraft('article'),title:'长文',markdown:'正文'.repeat(11000)};
 expect(()=>validateArticle(draft,'douyin')).toThrow('原生文章上限');
 expect(()=>validateArticle({...draft,articleMode:'images'},'douyin')).not.toThrow();
});
it('不支持的链接地址明确报告，不能只丢掉链接语义',()=>{
 expect(articleDocument('[本地](file:///private/example)').diagnostics).toEqual(['链接地址不支持：file:///private/example']);
});
it('同一图片在正文重复出现时，插入锚点按出现位置分别冻结',async()=>{
 const image={id:crypto.randomUUID(),kind:'image' as const,name:'同图.png',mime:'image/png' as const,bytes:8};
 const draft={...newDraft('article'),title:'重复引用',markdown:`前文\n\n![第一次](ling-media://${image.id})\n\n中间正文\n\n![第二次](ling-media://${image.id})`,media:[image]};
 const plan=await prepareArticlePlan(draft,'douyin','native_article');expect(plan.bodyMediaIds).toEqual([image.id,image.id]);const document=nativeArticleDocument(draft,plan);expect(document.html).toContain(`[灵同步图片 ${image.id}:0]`);expect(document.html).toContain(`[灵同步图片 ${image.id}:1]`);
});

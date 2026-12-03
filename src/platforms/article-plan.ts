import {articleCover} from '../core/article-cover';
import {articleDocument,RENDERER_VERSION,normalText} from '../core/article-document';
import {renderKnowledgeImages} from '../core/knowledge-render';
import type {ContentDraft,PlatformId,PublishTask,MediaRef} from '../core/model';
import {db} from '../core/repository';
import {postImageLimits,postOverflow,tagText} from '../core/post-limits';
import {SyncError} from '../core/protocol';

export const articlePlatforms:PlatformId[]=['douyin','xiaohongshu','bilibili'];
export function validateArticle(draft:ContentDraft,platform:PlatformId,route:'native_article'|'image_post'=draft.articleMode==='images'?'image_post':'native_article'){
 if(!articlePlatforms.includes(platform)||draft.type!=='article')throw new SyncError('UNSUPPORTED_TYPE','此文章平台尚未实现');
 if(!draft.title.trim()||!draft.markdown.trim())throw new SyncError('EMPTY_CONTENT','文章需要标题和正文');
 if(draft.media.some(m=>m.kind!=='image'))throw new SyncError('UNSUPPORTED_MEDIA','文章只接受本地正文图片');
 if(draft.coverMediaId&&!draft.media.some(m=>m.id===draft.coverMediaId))throw new SyncError('COVER_MISSING','所选封面已不在文章附件中，请重新选择');
 const document=articleDocument(draft.markdown,draft.media);if(platform==='xiaohongshu'&&tagText(draft.tags).length>1000)throw new SyncError('BODY_TOO_LONG','小红书文章发布描述中的标签最多1000字符');if(document.diagnostics.length)throw new SyncError('ARTICLE_FORMAT',document.diagnostics.join('；'));
 if(route==='native_article'&&(platform==='douyin'&&(document.text+' '+tagText(draft.tags)).length>20000||platform==='bilibili'&&(document.text+' '+tagText(draft.tags)).length>100000))throw new SyncError('BODY_TOO_LONG','正文超出原生文章上限，请精简内容或选择图文发布');
 if(platform==='douyin'&&draft.tags.length>5)throw new SyncError('TAG_LIMIT','抖音文章最多5个话题，请精简固定标签与普通标签');
 return document;
}
export async function prepareArticlePlan(draft:ContentDraft,platform:PlatformId,route:'native_article'|'image_post'):Promise<NonNullable<PublishTask['articlePlan']>>{
 const document=validateArticle(draft,platform,route);let coverMediaId=draft.coverMediaId||draft.media[0]?.id;
 if(route==='image_post'){
  const cards=await renderKnowledgeImages(draft);coverMediaId??=cards[0]?.id;const coverSourceMediaId=coverMediaId;coverMediaId=await articleCover(draft.id,coverMediaId!,1080,1440);const ids=[...(coverMediaId&&!cards.some(m=>m.id===coverMediaId)?[coverMediaId]:[]),...cards.map(m=>m.id)];
  if(ids.length>postImageLimits[platform])throw new SyncError('MEDIA_LIMIT',`文章含封面共${ids.length}张，超过此平台${postImageLimits[platform]}张图片上限；未上传`);
  const caption={...draft,type:'post' as const,textAsImages:true,media:[]};if(postOverflow(caption,platform))throw new SyncError('BODY_TOO_LONG','文章转图后的标签超出平台描述上限');
  return {route,rendererVersion:RENDERER_VERSION,coverSourceMediaId,coverMediaId,bodyMediaIds:ids};
 }
 const blockMedia:Record<string,string[]>={};
 for(let index=0;index<document.blocks.length;index++){const block=document.blocks[index]!;
  // Observed native paste loses table structure; code rendering varies by editor.
  // Preserve those blocks as complete, versioned local images instead of flattening.
  if(block.kind==='table'||block.kind==='code'||platform==='xiaohongshu'&&/<(?:strong|em|a)\b/.test(block.html)||/<h[4-6]\b/.test(block.html))blockMedia[String(index)]=(await renderKnowledgeImages({...draft,title:'',markdown:block.markdown,tags:[],media:[]},'fragment')).map(m=>m.id);
 }
 const referenced=new Set(document.imageIds);const bodyMediaIds=document.blocks.flatMap((block,index)=>blockMedia[String(index)]||articleDocument(block.markdown,draft.media).imageIds);
 bodyMediaIds.push(...draft.media.filter(m=>!referenced.has(m.id)).map(m=>m.id));
 coverMediaId??=(await renderKnowledgeImages(draft))[0]?.id;
 const coverSourceMediaId=coverMediaId;coverMediaId=await articleCover(draft.id,coverMediaId!,platform==='bilibili'?1200:1080,platform==='bilibili'?672:1440);
 return {route,rendererVersion:RENDERER_VERSION,coverSourceMediaId,coverMediaId,bodyMediaIds,blockMedia};
}
export function nativeArticleDocument(draft:ContentDraft,plan:NonNullable<PublishTask['articlePlan']>){
 const document=articleDocument(draft.markdown,draft.media),used=new Set(document.imageIds);
 let imageIndex=0;const marker=(id:string)=>`<p>[灵同步图片 ${id}:${imageIndex++}]</p>`;
 let html=document.blocks.map((block,index)=>plan.blockMedia?.[String(index)]?.map(marker).join('')??block.html.replace(/<img\b[^>]*data-media-id="([a-f0-9-]+)"[^>]*>/g,(_,id:string)=>marker(id))).join('\n')+draft.media.filter(m=>!used.has(m.id)).map(m=>marker(m.id)).join('');
 let text=normalText(document.blocks.filter((_,index)=>!plan.blockMedia?.[String(index)]).map(b=>b.text).join(' '));
 if(draft.tags.length&&plan.route==='native_article'&&draft.type==='article'){const tags=tagText(draft.tags);html+=`<p>${tags.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}</p>`;text=normalText(text+' '+tags);}
 return {html,text};
}
export async function articlePostTask(task:PublishTask):Promise<PublishTask>{
 if(task.articlePlan?.route!=='image_post')throw new SyncError('ARTICLE_PLAN','图文文章计划缺失',false);
 const media:MediaRef[]=[];for(const id of task.articlePlan.bodyMediaIds){const record=await(await db()).get('media',id);if(!record)throw new SyncError('MEDIA_MISSING','文章图文图片缺失',false);const {blob:_blob,draftId:_draft,...ref}=record;media.push(ref);}
 return {...task,snapshot:{...task.snapshot,type:'post',textAsImages:true,media}};
}

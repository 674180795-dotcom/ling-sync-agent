import {articleDocument} from './article-document';
export function renderMarkdown(markdown:string,mediaUrls:Record<string,string>={},media:Array<{id:string;name:string;kind?:string}>=[]){
 const refs=media.length?media:Object.keys(mediaUrls).map(id=>({id,name:id,kind:'image'}));
 const parsed=articleDocument(markdown,refs as import('./model').MediaRef[]);
 const doc=new DOMParser().parseFromString(parsed.html,'text/html');
 for(const image of doc.querySelectorAll('img')){const id=image.dataset.mediaId||'',url=mediaUrls[id];if(url?.startsWith('blob:'))image.src=url;else{const span=doc.createElement('span');span.className='image-placeholder';span.textContent='[图片：'+(image.alt||'本地附件')+']';image.replaceWith(span);}}
 return doc.body.innerHTML;
}

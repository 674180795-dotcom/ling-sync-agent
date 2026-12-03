import {Marked, Renderer, type Token, type Tokens} from 'marked';
import type {MediaRef} from './model';
export const RENDERER_VERSION='knowledge-2';
export const escapeHtml=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export const normalText=(s:string)=>s.replace(/\u00a0/g,' ').replace(/[\u200b\ufeff]/g,'').replace(/\s+/g,' ').trim();
export type DocumentBlock={kind:string;html:string;text:string;markdown:string};
export type ArticleDocument={blocks:DocumentBlock[];html:string;text:string;imageIds:string[];diagnostics:string[]};
/** One pure parser for preview, card layout and native article delivery. No network. */
export function articleDocument(markdown:string,media:MediaRef[]=[]):ArticleDocument {
  const diagnostics:string[]=[],imageIds:string[]=[];const renderer=new Renderer();
  const matchImage=(href:string)=>{
    const id=href.startsWith('ling-media://')?href.slice(13):undefined;
    const candidates=media.filter(m=>m.kind==='image'&&(id?m.id===id:m.name===href||m.name===href.replace(/^.*\//,'')));
    return candidates.length===1?candidates[0]:undefined;
  };
  renderer.html=({text})=>{if(text.trim()==='<!-- ling-sync:break -->')return '<hr data-page-break="true">';diagnostics.push('原始 HTML 不支持，请改用 Markdown 格式。');return '';};
  renderer.link=function({href,tokens}){const text=this.parser.parseInline(tokens);if(!/^(https?:|mailto:)/i.test(href))diagnostics.push('链接地址不支持：'+href);return /^(https?:|mailto:)/i.test(href)?`<a href="${escapeHtml(href)}" target="_blank" rel="noreferrer noopener">${text}</a>`:text;};
  renderer.checkbox=({checked})=>checked?'☑ ':'☐ ';
  renderer.image=({href,text})=>{const ref=matchImage(href);if(!ref){diagnostics.push(`图片未绑定：${text||href}`);return `<span class="image-placeholder">[图片未绑定：${escapeHtml(text||href)}]</span>`;}imageIds.push(ref.id);return `<img data-media-id="${ref.id}" alt="${escapeHtml(text)}">`;};
  const parser=new Marked({renderer,gfm:true,breaks:true});
  const textOf=(token:Token):string=>{
    const t=token as Token&{tokens?:Token[];text?:string;items?:Tokens.ListItem[]};
    if(t.type==='image'||t.type==='html'||t.type==='hr'||t.type==='space')return '';
    if(t.type==='table'){const table=t as Tokens.Table;return [table.header,...table.rows].map(row=>row.map(cell=>cell.tokens.map(textOf).join('')).join(' ')).join(' ');}
    if(t.items)return t.items.map(item=>item.tokens.map(textOf).join(' ')).join(' ');
    if(t.tokens)return t.tokens.map(textOf).join('');
    return (t.text||'').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'");
  };
  const blocks=parser.lexer(markdown.replace(/\r\n?/g,'\n')).filter(t=>t.type!=='space').map(token=>({kind:token.type,markdown:token.raw,html:parser.parser([token]),text:normalText(textOf(token))}));
  return {blocks,html:blocks.map(b=>b.html).join('\n'),text:normalText(blocks.map(b=>b.text).join(' ')),imageIds,diagnostics:[...new Set(diagnostics)]};
}

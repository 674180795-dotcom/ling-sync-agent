import { articleDocument } from './article-document';
import type { MediaRef } from './model';

/** Freeze the position of each Markdown image until the native uploader inserts it. */
export function legacyArticlePlan(markdown: string, media: MediaRef[]) {
  const document = articleDocument(markdown, media);
  if (document.diagnostics.length) throw new Error(document.diagnostics.join('；'));
  const referenced = new Set(document.imageIds);
  const ids = [...document.imageIds, ...media.filter(item => item.kind === 'image' && !referenced.has(item.id)).map(item => item.id)];
  const markers = ids.map((id, index) => ({ id, marker: `[灵同步图片 ${id}:${index}]` }));
  if (markers.some(item => markdown.includes(item.marker))) throw new Error('正文包含图片插入标记，请修改该文本后重试');
  let index = 0;
  const html = document.html.replace(/<img data-media-id="[^"]+" alt="[^"]*">/g, () => markers[index++]!.marker)
    + markers.slice(index).map(item => `<p>${item.marker}</p>`).join('');
  return { html, markers };
}

/** Compare image positions by their surrounding text while native images load. */
export function legacyArticleLayout(root: Element, markers: string[]) {
  const known = new Set(markers);
  const pattern = /\[灵同步图片 [0-9a-f-]{36}:\d+\]/gi;
  const isImage = (element: Element) => element.tagName === 'IMG' && !!element.getAttribute('src') && !element.classList.contains('ProseMirror-separator');
  const positions: number[] = [];
  let offset = 0;
  let pending = 0;
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent || '';
      let previous = 0;
      for (const match of text.matchAll(pattern)) {
        if (!known.has(match[0])) continue;
        offset += text.slice(previous, match.index).replace(/\s+/g, '').length;
        positions.push(offset);
        pending++;
        previous = match.index! + match[0].length;
      }
      offset += text.slice(previous).replace(/\s+/g, '').length;
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const element = node as Element;
    if (element.tagName === 'IMG') { if (isImage(element)) positions.push(offset); return; }
    if (element.getAttribute('contenteditable') === 'false') {
      for (const image of element.querySelectorAll('img')) if (isImage(image)) positions.push(offset);
      return;
    }
    for (const child of element.childNodes) walk(child);
  };
  walk(root);
  const clean = root.cloneNode(true) as Element;
  const walker = clean.ownerDocument.createTreeWalker(clean, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    node.textContent = (node.textContent || '').replace(pattern, value => known.has(value) ? '' : value);
  }
  return { clean, positions, pending };
}

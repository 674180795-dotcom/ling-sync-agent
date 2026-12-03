import type {ContentDraft} from './model';
import {renderKnowledgeImages} from './knowledge-render';
export {wrapText,cardPages} from './card-renderer';
/** New jobs use versioned DOM layout; existing task media remain immutable. */
export async function textImages(draft:ContentDraft){if(draft.type!=='post')throw new Error('文字图片只用于动态');return renderKnowledgeImages(draft,'cards',true);}

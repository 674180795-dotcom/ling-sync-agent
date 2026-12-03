import {z} from 'zod';
import {DeliverySchema} from './draft-routing';
import {ContentTypeSchema,PlatformIdSchema} from './model';
const target=z.object({platform:PlatformIdSchema,targetId:z.string().max(100)}).strict();
const media=z.object({path:z.string().min(1).max(4096),name:z.string().min(1).max(250),kind:z.enum(['image','video','cover']),mime:z.enum(['image/png','image/jpeg','image/webp','image/gif','video/mp4','video/webm','video/quicktime']),bytes:z.number().int().positive().max(1024*1024*1024),sha256:z.string().regex(/^[a-f0-9]{64}$/)}).strict();
export const CliContentSchema=z.object({requestId:z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/),digest:z.string().regex(/^[a-f0-9]{64}$/),type:ContentTypeSchema,title:z.string().max(20),markdown:z.string().max(500000),tags:z.array(z.string().max(100)).max(30),targets:z.array(target).min(1).max(100),attachments:z.array(media).max(50),videoSource:z.enum(['original','repost']).optional(),sourceUrl:z.string().max(2000).optional(),bilibiliCategory:z.string().max(100).optional(),delivery:DeliverySchema.optional(),scheduleHours:z.number().int().min(2).max(720).optional(),articleMode:z.enum(['auto','images']).optional(),bilibiliArticleTopic:z.string().max(100).optional(),articleOriginal:z.boolean().optional()}).strict().superRefine((value,ctx)=>{
 const targets=new Set<string>();for(const target of value.targets){const key=target.platform+'\0'+target.targetId;if(targets.has(key))ctx.addIssue({code:'custom',message:'目标重复'});targets.add(key);if(target.platform==='zsxq'&&!/^\d{5,30}$/.test(target.targetId))ctx.addIssue({code:'custom',message:'星球目标无效'});}
 for(const item of value.attachments){if(item.kind==='video'?!item.mime.startsWith('video/'):!item.mime.startsWith('image/')||item.bytes>15*1024*1024)ctx.addIssue({code:'custom',message:'附件类型或大小无效'});}
 if(value.type==='video'?value.attachments.filter(m=>m.kind==='video').length!==1:value.attachments.some(m=>m.kind==='video'))ctx.addIssue({code:'custom',message:'视频附件数量不符'});
});
export type CliContent=z.infer<typeof CliContentSchema>;
export const canonical=(value:unknown):string=>Array.isArray(value)?`[${value.map(canonical).join(',')}]`:value&&typeof value==='object'?`{${Object.keys(value as object).sort().map(k=>`${JSON.stringify(k)}:${canonical((value as Record<string,unknown>)[k])}`).join(',')}}`:JSON.stringify(value);
export const digestText=async(value:string)=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(v=>v.toString(16).padStart(2,'0')).join('');
export async function contentDigest(content:CliContent){const {requestId:_,digest:__,...data}=content;return digestText(canonical(data));}
export async function stableUuid(value:string){const hash=await digestText(value);return `${hash.slice(0,8)}-${hash.slice(8,12)}-4${hash.slice(13,16)}-${((parseInt(hash[16]!,16)&3)|8).toString(16)}${hash.slice(17,20)}-${hash.slice(20,32)}`;}

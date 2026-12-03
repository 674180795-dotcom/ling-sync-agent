import {z} from 'zod';
import {publicationAvailable,type ContentType,type Operation,type PlatformId} from './model';

export const ScheduleTimeSchema=z.discriminatedUnion('mode',[
 z.object({mode:z.literal('platform')}),
 z.object({mode:z.literal('hours'),hours:z.number().int().min(2).max(720)}),
 z.object({mode:z.literal('clock'),time:z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/)}),
]);
export type ScheduleTime=z.infer<typeof ScheduleTimeSchema>;
export const DeliverySchema=z.object({direct:z.boolean(),draft:z.boolean(),scheduled:z.boolean(),time:ScheduleTimeSchema});
export type Delivery=z.infer<typeof DeliverySchema>;

export const usesScheduleFallback=(platform:PlatformId)=>['zsxq','douyin','kuaishou','bilibili'].includes(platform);

export function draftOperation(platform:PlatformId,type:ContentType):Operation {
 if(platform==='jike'&&type==='post')return 'publish';
 if(type==='video')return platform==='channels'?'save_draft':'upload';
 if(platform==='weixin'&&type==='article'||platform==='xiaohongshu'||platform==='x'&&type==='post')return 'save_draft';
 return 'fill';
}

export function deliveryFor(platform:PlatformId,type:ContentType,delivery:Delivery) {
 const prepare:Operation=type==='video'?'upload':'fill';
 if(platform==='jike'&&type==='post')return {kind:'direct',operation:'publish'} as const;
 const draft=draftOperation(platform,type);
 if(delivery.draft&&(draft==='save_draft'||type==='post'&&['weixin','channels'].includes(platform)))return {kind:'draft',operation:draft} as const;
 if(delivery.scheduled||delivery.draft)return {kind:'scheduled',operation:prepare,time:delivery.time} as const;
 if(delivery.direct&&publicationAvailable(platform,type)&&type!=='video')return {kind:'direct',operation:'publish'} as const;
 return {kind:'prepare',operation:prepare} as const;
}

export function scheduleHandoff({hours,time}:{hours?:number;time?:string}) {
 if(time)return `请在平台定时发送，选择下一次 ${time}`;
 if(hours!==undefined)return `请在平台设置 ${hours} 小时后的定时发送`;
 return '请在平台点击定时，使用平台默认时间';
}

export function scheduleRequest(time:ScheduleTime) {
 if(time.mode==='hours')return {hours:time.hours};
 if(time.mode==='clock')return {time:time.time};
 return {};
}

import {expect,it} from 'vitest';
import {deliveryFor,type Delivery} from '../src/core/draft-routing';

it('only schedule skips the native draft path, while draft takes priority when checked',()=>{
 const delivery:Delivery={direct:false,draft:false,scheduled:true,time:{mode:'clock',time:'20:30'}};
 expect(deliveryFor('x','post',delivery)).toMatchObject({kind:'scheduled',time:delivery.time});
 expect(deliveryFor('x','post',{...delivery,draft:true})).toEqual({kind:'draft',operation:'save_draft'});
 expect(deliveryFor('weixin','post',{...delivery,draft:true})).toEqual({kind:'draft',operation:'fill'});
});

it('draft alone falls back to platform default scheduling, and Jike sends directly',()=>{
 const delivery:Delivery={direct:false,draft:true,scheduled:false,time:{mode:'platform'}};
 for(const platform of ['zsxq','douyin','kuaishou','bilibili'] as const)expect(deliveryFor(platform,'post',delivery)).toMatchObject({kind:'scheduled',time:delivery.time});
 expect(deliveryFor('jike','post',delivery)).toEqual({kind:'direct',operation:'publish'});
 expect(deliveryFor('jike','post',{...delivery,draft:false,scheduled:true}).kind).toBe('direct');
 expect(deliveryFor('x','post',{...delivery,draft:false,direct:true}).kind).toBe('direct');
});

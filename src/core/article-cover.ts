import {db} from './repository';
/** Deterministic contain-padding. The original attachment is never changed. */
export async function articleCover(draftId:string,sourceId:string,width:number,height:number){
 const database=await db(),name=`ling-cover-v1-${sourceId}-${width}x${height}.png`;
 const source=await database.get('media',sourceId);if(!source)throw new Error('文章封面原图缺失');
 if(source.width===width&&source.height===height&&source.mime==='image/png')return sourceId;
 const cached=(await database.getAllFromIndex('media','draftId',draftId)).find(m=>m.name===name);if(cached)return cached.id;
 const image=await createImageBitmap(source.blob),canvas=new OffscreenCanvas(width,height),ctx=canvas.getContext('2d');if(!ctx){image.close();throw new Error('封面画布不可用');}
 try{ctx.fillStyle='#faf9f6';ctx.fillRect(0,0,width,height);const scale=Math.min(width/image.width,height/image.height);const w=image.width*scale,h=image.height*scale;ctx.drawImage(image,(width-w)/2,(height-h)/2,w,h);const blob=await canvas.convertToBlob({type:'image/png'});if(blob.size>15*1024*1024)throw new Error('封面适配后超过15MiB');const id=crypto.randomUUID();await database.put('media',{id,draftId,kind:'image',name,mime:'image/png',bytes:blob.size,width,height,blob});return id;}finally{image.close();}
}

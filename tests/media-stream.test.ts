// @vitest-environment node
import {expect,it} from 'vitest';
import {Blob as NativeBlob} from 'node:buffer';
import {mediaChunks,MEDIA_CHUNK_BYTES,VIDEO_CHUNK_BYTES} from '../src/core/media-stream';
it.each([MEDIA_CHUNK_BYTES,VIDEO_CHUNK_BYTES])('以 %i 字节分块传输，恢复原始字节且顺序不丢失',async size=>{
  const bytes=Uint8Array.from({length:5*1024*1024+123},(_,i)=>i%251);const blob=new NativeBlob([bytes]);let largest=0,slices=0;
  const bounded={size:blob.size,arrayBuffer:()=>{throw new Error('whole-file read forbidden');},slice:(start:number,end:number)=>{largest=Math.max(largest,end-start);slices++;return blob.slice(start,end);}} as unknown as Blob;
  const actual:Buffer[]=[];let index=0;for await(const part of mediaChunks(bounded,size)){expect(part.index).toBe(index++);actual.push(Buffer.from(part.chunk,'base64'));}
  expect(largest).toBe(size);expect(slices).toBe(Math.ceil(blob.size/size));expect(Buffer.concat(actual).equals(Buffer.from(bytes))).toBe(true);
});

export const MEDIA_CHUNK_BYTES=96*1024;
export const VIDEO_CHUNK_BYTES=768*1024;
export const MAX_ENCODED_CHUNK_LENGTH=4*Math.ceil(VIDEO_CHUNK_BYTES/3);

/** Read only one bounded Blob slice at a time; never materialize a video-sized array. */
export async function* mediaChunks(blob: Blob, size=MEDIA_CHUNK_BYTES) {
  if(!Number.isSafeInteger(size)||size<1||size>VIDEO_CHUNK_BYTES)throw new Error('Invalid chunk size');
  for(let offset=0,index=0;offset<blob.size;offset+=size,index++) {
    const bytes=new Uint8Array(await blob.slice(offset,Math.min(blob.size,offset+size)).arrayBuffer());
    let binary='';
    for(let start=0;start<bytes.length;start+=8192)binary+=String.fromCharCode(...bytes.subarray(start,start+8192));
    yield {index,chunk:btoa(binary),bytes:bytes.length};
  }
}

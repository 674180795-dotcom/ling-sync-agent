/** Bound local decoding/rendering without leaving timeout callbacks behind. */
export async function withTimeout<T>(operation:PromiseLike<T>,ms:number,message:string):Promise<T>{
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{return await Promise.race([Promise.resolve(operation),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error(message)),ms);})]);}
 finally{if(timer!==undefined)clearTimeout(timer);}
}

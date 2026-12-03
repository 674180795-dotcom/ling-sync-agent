import {test} from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,writeFile,rm} from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {prepare} from '../lib/prepare.mjs';
test('digest freezes content, order, targets and attachment bytes',async()=>{const dir=await mkdtemp(path.join(os.tmpdir(),'ling-cli-'));try{await writeFile(path.join(dir,'a.png'),Buffer.from([137,80,78,71,13,10,26,10,1]));await writeFile(path.join(dir,'b.png'),Buffer.from([137,80,78,71,13,10,26,10,2]));const input={requestId:'r1',type:'post',title:'标题',markdown:'正文',targets:[{platform:'jike',targetId:''}],attachments:[{path:'a.png',kind:'image'},{path:'b.png',kind:'image'}]};const one=await prepare(input,{baseDir:dir});assert.equal(one.digest,(await prepare(input,{baseDir:dir})).digest);assert.notEqual(one.digest,(await prepare({...input,attachments:[...input.attachments].reverse()},{baseDir:dir})).digest);await writeFile(path.join(dir,'a.png'),Buffer.from([137,80,78,71,13,10,26,10,3]));assert.notEqual(one.digest,(await prepare(input,{baseDir:dir})).digest);}finally{await rm(dir,{recursive:true,force:true});}});
test('rejects duplicate or ambiguous targets',async()=>{await assert.rejects(prepare({requestId:'x',type:'post',title:'',markdown:'x',targets:[{platform:'zsxq',targetId:''}],attachments:[]}),{code:'INVALID_TARGET'});});

test('delivery options and the chosen time are included in the request digest', async()=>{
 const input={requestId:'schedule-test',attachments:[],type:'post',title:'定时样本',markdown:'正文',targets:[{platform:'x',targetId:''}]};
 const delivery={direct:false,draft:true,scheduled:true,time:{mode:'clock',time:'20:30'}};
 const first=await prepare({...input,delivery});
 assert.deepEqual(first.delivery,delivery);
 const second=await prepare({...input,delivery:{...delivery,time:{mode:'clock',time:'21:00'}}});
 assert.notEqual(first.digest,second.digest);
 await assert.rejects(prepare({...input,delivery:{...delivery,time:{mode:'hours',hours:1}}}));
});

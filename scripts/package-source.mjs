import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const root=path.resolve(import.meta.dirname,'..');
function run(cmd,args){const result=spawnSync(cmd,args,{cwd:root,encoding:'utf8',maxBuffer:4*1024*1024});if(result.status!==0)throw new Error(result.stderr||`${cmd} failed`);return result.stdout.trim();}
if(run('git',['status','--porcelain']))throw new Error('请先提交本轮源码和报告，再打包源码，避免分发包与Git HEAD不一致。');
const head=run('git',['rev-parse','HEAD']);const pkg=JSON.parse(await fs.readFile(path.join(root,'package.json'),'utf8'));const manifest=JSON.parse(await fs.readFile(path.join(root,'dist/manifest.json'),'utf8'));
if(pkg.version!==manifest.version)throw new Error('源码与dist版本不同，请先构建。');
const files=run('git',['ls-tree','-r','--name-only','-z','HEAD']).split('\0').filter(Boolean);
if(files.some(f=>/^(reference|research|node_modules|release|dist|\.git|browser-profile)\//.test(f)))throw new Error('源码归档含不应分发的目录。');
const folder=/^\d+\.\d+\.\d+(?:-dev\.\d+)?$/.test(manifest.version_name||manifest.version)?path.join('release',manifest.version_name||manifest.version):'release';
const release=path.join(root,folder);
await fs.mkdir(release,{recursive:true});
const source=path.join(release,'ling-sync-source.zip');
run('git',['archive','--format=zip','--prefix=ling-sync/','--output='+source,'HEAD']);
run('/usr/bin/unzip',['-t',source]);
// Read UTF-8 central-directory names directly: macOS unzip converts some
// names to its legacy console encoding even though the archive is correct.
const archive=await fs.readFile(source);const end=archive.lastIndexOf(Buffer.from([0x50,0x4b,0x05,0x06]));
if(end<0||end+22>archive.length)throw new Error('ZIP目录缺失。');
let offset=archive.readUInt32LE(end+16);const names=[];
for(let i=0;i<archive.readUInt16LE(end+10);i++){
 if(offset+46>archive.length||archive.readUInt32LE(offset)!==0x02014b50)throw new Error('ZIP目录无效。');
 const nameLength=archive.readUInt16LE(offset+28),extra=archive.readUInt16LE(offset+30),comment=archive.readUInt16LE(offset+32);
 names.push(archive.subarray(offset+46,offset+46+nameLength).toString('utf8'));offset+=46+nameLength+extra+comment;
}
const entries=names.filter(p=>!p.endsWith('/'));
if(entries.length!==files.length||entries.some(e=>!files.includes(e.slice('ling-sync/'.length))))throw new Error('源码归档清单与HEAD不同。');
const artifacts=[];
for(const name of ['ling-sync.zip','ling-sync-source.zip']){const bytes=await fs.readFile(path.join(release,name));artifacts.push({name,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});}
await fs.writeFile(path.join(release,'SHA256SUMS'),artifacts.map(a=>`${a.sha256}  ${a.name}`).join('\n')+'\n');
await fs.writeFile(path.join(release,'BUILD.json'),JSON.stringify({version:pkg.version,versionName:manifest.version_name||manifest.version,sourceCommit:head,sourceFiles:files.length,builtAt:new Date().toISOString(),artifacts},null,2)+'\n');
console.log(JSON.stringify({version:pkg.version,versionName:manifest.version_name||manifest.version,sourceCommit:head,sourceFiles:files.length,artifacts}));

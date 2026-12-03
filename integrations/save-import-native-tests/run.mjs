import { createRequire } from 'node:module';
import { mkdir, writeFile, readFile, readdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { randomUUID, createHash } from 'node:crypto';
import path from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(new URL('../../vendor/WebGAL/package.json', import.meta.url));
const { build } = require('esbuild');
const mode=process.argv[2]??'--runtime=studio';
if(!['--runtime=studio','--runtime=player'].includes(mode))throw new Error('Use --runtime=studio (default) or --runtime=player');
const hashFile=async file=>createHash('sha256').update(await readFile(file)).digest('hex');
let executable, runtimeInfo;
if(mode==='--runtime=player'){
  const source=path.join(root,'.scratch/windows-export/upstream-shell');
  const runtime=path.join(source,'node_modules/electron/dist');
  const packaged=path.join(source,'build/win-unpacked');
  executable=path.join(runtime,'electron.exe');
  const version=(await readFile(path.join(runtime,'version'),'utf8')).trim();
  const matchingPackagedRuntimeFiles={};
  for(const item of await readdir(runtime,{withFileTypes:true})){
    if(!item.isFile()||['electron.exe','LICENSE','version'].includes(item.name))continue;
    const hash=await hashFile(path.join(runtime,item.name));
    if(hash!==await hashFile(path.join(packaged,item.name)))throw new Error(`Player packaged runtime differs: ${item.name}`);
    matchingPackagedRuntimeFiles[item.name]=hash;
  }
  runtimeInfo={kind:'player',version,executable,sha256:await hashFile(executable),
    packagedExecutable:path.join(packaged,'WebGAL.exe'),packagedExecutableSha256:await hashFile(path.join(packaged,'WebGAL.exe')),
    matchingPackagedRuntimeFiles,
    provenance:'Original cached Electron distribution from the same upstream shell; all shared top-level runtime DLL/data files byte-match packaged player. Tests use its default app entry, not the packaged game application.'};
}else{
  const runtimeLock=JSON.parse(await readFile(path.join(root,'scripts/desktop/runtime.lock.json'),'utf8'));
  const runtime=path.join(root,'.local/desktop-runtime',runtimeLock.electron.archive.replace(/\.zip$/,''));
  const receipt=JSON.parse((await readFile(path.join(runtime,'makenovel-runtime.json'),'utf8')).replace(/^\uFEFF/,''));
  if(receipt.archiveSha256!==runtimeLock.electron.sha256)throw new Error('Electron runtime receipt does not match lock');
  executable=path.join(runtime,'electron.exe');
  const sha256=await hashFile(executable);
  if(receipt.files['electron.exe']!==sha256)throw new Error('Electron executable differs from runtime receipt');
  runtimeInfo={kind:'studio',version:runtimeLock.electron.version,executable,sha256};
}
const runRoot = path.join(root, '.scratch', `round23-native-import-${runtimeInfo.kind}-${Date.now()}-${randomUUID().slice(0,8)}`);
await mkdir(runRoot, {recursive:true});
const sourceRoot = path.join(root, 'vendor/WebGAL/packages/webgal/src/Core/controller/storage');
const sources = {transaction:'saveImportTransaction.ts',session:'playerStorageSession.ts',compatibility:'makenovelCompatibility.ts',backup:'saveBackup.ts'};
const sourceHashes = {};
for (const [key,name] of Object.entries(sources)) sourceHashes[key] = {path:path.relative(root,path.join(sourceRoot,name)).replaceAll('\\','/'),sha256:createHash('sha256').update(await readFile(path.join(sourceRoot,name))).digest('hex')};
await build({
  entryPoints:[fileURLToPath(new URL('./renderer.mjs', import.meta.url))],
  outfile:path.join(runRoot,'renderer.js'), bundle:true, platform:'browser',format:'iife',target:'chrome122',
  nodePaths:[path.join(root,'vendor/WebGAL/node_modules')],
  plugins:[{name:'production-storage', setup(builder){builder.onResolve({filter:/^makenovel:/}, args => ({path:path.join(sourceRoot,sources[args.path.slice('makenovel:'.length)])}));}}],
});
await writeFile(path.join(runRoot,'index.html'), '<!doctype html><meta charset="utf-8"><title>MakeNovel isolated storage integration tests</title><script src="renderer.js"></script>', 'utf8');
for (const [key,name] of Object.entries(sources)) {
  if(sourceHashes[key].sha256!==createHash('sha256').update(await readFile(path.join(sourceRoot,name))).digest('hex')) throw new Error(`Source changed during test bundle generation: ${name}; retry against stable files`);
}
const bundleSha256=createHash('sha256').update(await readFile(path.join(runRoot,'renderer.js'))).digest('hex');
async function phase(name) {
  const args = [fileURLToPath(new URL('./electron-main.cjs', import.meta.url)), runRoot, name];
  const env = {...process.env}; delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS; delete env.NODE_PATH;
  await new Promise((resolve,reject) => {
    const child = spawn(executable,args,{cwd:runRoot,windowsHide:true,env,stdio:['ignore','pipe','pipe']});
    let output='';
    const timeout=setTimeout(()=>{child.kill();reject(new Error(`Native ${name} stalled; evidence: ${runRoot}\n${output}`));},90000);
    createInterface({input:child.stdout}).on('line',line=>{
      output+=line+'\n';
      if(line.startsWith('Native case: '))timeout.refresh();
    });
    child.stderr.on('data',x=>{output+=x});
    child.on('error',error=>{clearTimeout(timeout);reject(error)});
    child.on('exit',code=>{clearTimeout(timeout);code===0?resolve():reject(new Error(`Native ${name} exited ${code}; evidence: ${runRoot}\n${output}`))});
  });
  return JSON.parse(await readFile(path.join(runRoot,`${name}.json`),'utf8'));
}
const first=await phase('write');
const reopened=await phase('reopen');
if(first.versions.electron!==runtimeInfo.version||reopened.versions.electron!==runtimeInfo.version)throw new Error('Running Electron version does not match recorded runtime');
const report={status:'passed',runtime:{...runtimeInfo,actualVersions:first.versions},sourceHashes,bundleSha256,runRoot,
  testScope:'Production transaction and session modules in real hidden Electron renderers, real IndexedDB and Web Locks; not interactive product acceptance.',
  cases:[...first.cases,...reopened.cases],passed:first.cases.length+reopened.cases.length,
  limitation:'Controlled transaction abort is not a physical power-loss or arbitrary older-runtime coordination guarantee.'};
await writeFile(path.join(runRoot,'report.json'),JSON.stringify(report,null,2)+'\n','utf8');
console.log(JSON.stringify(report,null,2));

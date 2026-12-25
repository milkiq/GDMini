import {build} from 'esbuild'
import defines from './defines.cjs'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import {fileURLToPath} from 'node:url'
const home=path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const [work,target,renderer='canvas2d',physics='planck']=process.argv.slice(2)
if(!['browser','douyin','wechat','taptap','module'].includes(target))throw Error('unsupported target')
if(!['canvas2d','webgl2'].includes(renderer))throw Error('unsupported renderer')
if(!['planck','rapier'].includes(physics))throw Error('unsupported physics backend')
const plan=JSON.parse(fs.readFileSync(path.join(work,'report/linked.json'),'utf8'))
const hasPhysics=plan.features.some(f=>['physics','areas','picking'].includes(f.id))
const notices=['Godot-MIT.txt']
if(plan.features.some(f=>f.id==='noise'))notices.push('build/FastNoiseLite-MIT.txt')
if(plan.features.some(f=>f.id==='color_ok_hsl'))notices.push('build/OkColor-MIT.txt')
if(hasPhysics)notices.push(physics==='rapier'?'build/Rapier-Apache-2.0.txt':'build/Planck-MIT.txt')
const embedded=path.join(work,'report/image-urls.json')
const game=path.join(work,'report/generated.mjs')
const useBrotliWasm=physics==='rapier'&&hasPhysics&&(target==='douyin'||target==='wechat')
const wasmFile=useBrotliWasm?'rapier_wasm2d_bg.wasm.br':'rapier_wasm2d_bg.wasm'
// Keep object identity and the private lifetime symbols within one JS module.
const moduleTypes=new Set(plan.package_manifest?['PackageManager','bootPackages','Vector2','InputEventScreenTouch']:[])
if(plan.features.some(f=>f.id==='event_actions'))moduleTypes.add('InputEventKey')
if(plan.features.some(f=>f.id==='mouse_input')){
  for(const name of ['Vector2','InputEventScreenTouch','InputEventScreenDrag','InputEventMouseButton','InputEventMouseMotion'])
    moduleTypes.add(name)
}
const moduleEntry='export * from "generated-game"'+(moduleTypes.size?
  '\nexport {'+[...moduleTypes].join(',')+'} from "@gdmini/engine2d"':'')+
  (plan.features.some(f=>f.id==='touch_controls')?'\nexport {touchControls} from "./hosts/touch-controls.mjs"':'')+
  (physics==='rapier'&&hasPhysics?'\nexport {initRapier,isRapierReady} from "@dimforge/rapier2d"':'')
const bootCall=plan.package_manifest?
  'bootPackages(target,packageHost(target'+(target==='browser'?'':',platform()')+'),packageManifest,createGame,'+JSON.stringify(plan.prefetch)+')':
  'boot(target,assets,createGame,audioAssets)'
const entry=target==='module'?moduleEntry:plan.package_manifest?[
  'import {bootPackages} from "@gdmini/engine2d"',
  'import {host'+(target==='browser'?'':',platform')+'} from "./hosts/'+target+'.mjs"',
  'import {packageHost} from "./hosts/packages.mjs"',
  ...(physics==='rapier'&&hasPhysics?[
    'import {initRapier} from "@dimforge/rapier2d"',
    'import {loadRapierWasm} from "./hosts/rapier-wasm.mjs"'
  ]:[]),
  'import {config,packageManifest,createGame} from "generated-game"',
  'const target=host(config)',
  physics==='rapier'&&hasPhysics?
    'initRapier(loadRapierWasm('+JSON.stringify(wasmFile)+(target==='browser'?'':',platform()')+')).then(()=>'+bootCall+')':
    bootCall
].join('\n'):[
  'import {boot} from "@gdmini/engine2d"',
  'import {host'+(physics==='rapier'&&hasPhysics&&target!=='browser'?',platform':'')+'} from "./hosts/'+target+'.mjs"',
  ...(physics==='rapier'&&hasPhysics?[
    'import {initRapier} from "@dimforge/rapier2d"',
    'import {loadRapierWasm} from "./hosts/rapier-wasm.mjs"'
  ]:[]),
  'import {config,assets,audioAssets,createGame} from "generated-game"',
  'const target=host(config)',
  physics==='rapier'&&hasPhysics?
    'initRapier(loadRapierWasm('+JSON.stringify(wasmFile)+(target==='browser'?'':',platform()')+')).then(()=>'+bootCall+')':
    bootCall
].join('\n')
const result=await build({
  absWorkingDir:home,stdin:{contents:entry,resolveDir:home,sourcefile:'bootstrap.mjs'},
  alias:{'@gdmini/engine2d':path.join(home,'dist/index.js'),'generated-game':game},
  bundle:true,platform:'neutral',format:target==='module'?'esm':'iife',target:'es2020',
  outfile:path.join(work,'payload',target==='module'?'game.mjs':'game.js'),
  treeShaking:true,minify:true,metafile:true,legalComments:'none',
  banner:{js:'/*!\n'+notices.map(name=>fs.readFileSync(path.join(home,name),'utf8').replace(/\r\n/g,'\n')).join('\n')+'\n*/'},
  define:defines(work,plan,target,renderer,physics)
})
const summary={}
for(const output of Object.values(result.metafile.outputs)){
  for(const [key,item] of Object.entries(output.inputs)){
    if(!item.bytesInOutput)continue
    const name=key==='<define:GDMINI_IMAGES>'&&target==='browser'&&fs.existsSync(embedded)?
      'project/embedded-images':key.endsWith('/generated.mjs')?'project/generated.mjs':key
    if(!/^(dist\/|hosts\/|project\/|node_modules\/(?:planck|@dimforge\/rapier2d)\/|bootstrap\.mjs$)/.test(name))
      throw Error('Unexpected runtime input '+name)
    summary[name]=item.bytesInOutput
  }
}
if(Object.keys(summary).some(k=>k.startsWith('node_modules/@dimforge/rapier2d/'))){
  if(physics!=='rapier')throw Error('Rapier leaked into planck build')
  const rawWasm=fs.readFileSync(path.join(home,'node_modules/@dimforge/rapier2d/rapier_wasm2d_bg.wasm'))
  const payloadWasm=useBrotliWasm?zlib.brotliCompressSync(rawWasm,{
    params:{[zlib.constants.BROTLI_PARAM_QUALITY]:9}
  }):rawWasm
  fs.writeFileSync(path.join(work,'payload',wasmFile),payloadWasm)
}
if(physics==='rapier'&&Object.keys(summary).some(k=>k.startsWith('node_modules/planck/')))
  throw Error('Planck leaked into rapier build')
for(const backend of ['webgl2','canvas2d']){
  const file=backend==='webgl2'?'dist/webgl.js':'dist/raster.js'
  if(Boolean(summary[file])!==(target!=='module'&&renderer===backend))
    throw Error('Renderer selection mismatch: '+file)
}
fs.writeFileSync(path.join(work,'report/modules.json'),JSON.stringify(summary,null,2)+'\n')

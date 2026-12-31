import {build} from 'esbuild'
import defines from './defines.cjs'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
const home=path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const [work,target,renderer='canvas2d',physics='planck']=process.argv.slice(2)
if(!['browser','douyin','wechat','taptap','module'].includes(target))throw Error('unsupported target')
if(!['canvas2d','webgl2','webgl3d'].includes(renderer))throw Error('unsupported renderer')
if(!['planck','rapier'].includes(physics))throw Error('unsupported physics backend')
const plan=JSON.parse(fs.readFileSync(path.join(work,'report/linked.json'),'utf8'))
const spatial=renderer==='webgl3d'
if(spatial){
  const {shaderSource}=await import('../dist/spatial/shader.js')
  for(const [name,spec] of Object.entries(plan.catalog))if(spec.kind==='Shader'){
    try{shaderSource(spec.code)}catch(e){throw Error(name+' '+e.message)}
  }
  const usesActions=!!plan.actions
  plan.actions??={}
  plan.features=['scripts','script_services','node_groups','tree_signals','mouse_input','touch','viewports','scene_timers',
    'transform_2d','scene_bindings','gui_router'].map(id=>({id}))
  if(usesActions)plan.features.push({id:'actions'},{id:'event_actions'})
  if(plan.package_manifest)plan.features.push({id:'packages'})
  if(Object.values(plan.package_manifest?.assets??{}).some(asset=>asset.encoding==='zlib'))
    plan.features.push({id:'mesh_zlib'})
  if(plan.lineage?.HTTPRequest||plan.lineage?.HTTPClient)plan.features.push({id:'http'})
  if(plan.lineage?.WebSocketPeer)plan.features.push({id:'websocket'})
  if(plan.lineage?.WebSocketMultiplayerPeer)plan.features.push({id:'websocket_multiplayer'})
  if(plan.lineage?.OfflineMultiplayerPeer)plan.features.push({id:'multiplayer_peer'})
  if(plan.lineage?.SceneMultiplayer)plan.features.push({id:'scene_multiplayer'})
  if(plan.lineage?.WebRTCPeerConnection)plan.features.push({id:'webrtc'})
  if(plan.lineage?.WebRTCMultiplayerPeer)plan.features.push({id:'webrtc_multiplayer'})
  if(plan.lineage?.FileAccess||plan.lineage?.DirAccess||plan.lineage?.ConfigFile||
     plan.lineage?.ZIPReader||plan.lineage?.ZIPPacker)plan.features.push({id:'file_access'})
  if(plan.lineage?.ZIPReader)plan.features.push({id:'zip_reader'})
  if(plan.lineage?.ZIPPacker)plan.features.push({id:'zip_packer'})
  if(plan.lineage?.ConfigFile)plan.features.push({id:'config_file'})
  if(plan.singletons?.includes('Time'))plan.features.push({id:'script_time'})
  if(plan.singletons?.includes('Marshalls'))plan.features.push({id:'marshalls'})
  if(plan.lineage?.TLSOptions||plan.tlsOptions)plan.features.push({id:'tls_options'})
  if(plan.translation)plan.features.push({id:'translation'})
  if(plan.lineage?.JSON||plan.json)plan.features.push({id:'json'})
  if(plan.jsonNative)plan.features.push({id:'json_native'})
  if(plan.variantText||plan.lineage?.ConfigFile)plan.features.push({id:'variant_text'})
  if(plan.variantBinary)plan.features.push({id:'variant_binary'})
  if(plan.extendedMath)plan.features.push({id:'math_extended'})
  for(const id of plan.extensions??[])plan.features.push({id})
}
const capabilities=defines(work,plan,target,renderer,physics)
const hasPhysics=plan.features.some(f=>['physics','areas','picking'].includes(f.id))
const notices=['Godot-MIT.txt']
const compressedTables=plan.features.some(f=>f.id==='mesh_zlib')
const usesCompression=compressedTables||plan.features.some(f=>['compression','compressed_file','zip_reader','zip_packer'].includes(f.id))
if(usesCompression)notices.push('build/Pako-MIT-Zlib.txt')
if(plan.features.some(f=>['compression','compressed_file'].includes(f.id)))notices.push('build/FastLZ-MIT.txt')
if(plan.features.some(f=>f.id==='noise'))notices.push('build/FastNoiseLite-MIT.txt')
if(plan.features.some(f=>f.id==='color_ok_hsl'))notices.push('build/OkColor-MIT.txt')
if(plan.features.some(f=>f.id==='joints2d'))notices.push('build/Chipmunk-MIT.txt')
if(hasPhysics)notices.push(physics==='rapier'?'build/Rapier-Apache-2.0.txt':'build/Planck-MIT.txt')
const startupZlib=capabilities.GDMINI_STARTUP_ZLIB==='true'
if(startupZlib&&!usesCompression)notices.push('build/Pako-MIT-Zlib.txt')
const embedded=path.join(work,'report/image-urls.json')
const game=path.join(work,'report/generated.mjs')
const useRapier=physics==='rapier'&&hasPhysics
// Native path loaders and SDK readFile + WebAssembly.instantiate share one raw binary.
const wasmFile='rapier_wasm2d_bg.wasm'
// Keep object identity and the private lifetime symbols within one JS module.
const moduleTypes=new Set(plan.package_manifest?['PackageManager','bootPackages','Vector2','InputEventScreenTouch']:[])
if(plan.features.some(f=>f.id==='midi_input'))moduleTypes.add('InputEventMIDI')
if(plan.features.some(f=>f.id==='event_actions'))
  for(const name of ['InputEventKey','InputEventAction','InputEventJoypadMotion','InputEventJoypadButton'])moduleTypes.add(name)
if(plan.features.some(f=>f.id==='mouse_input')){
  for(const name of ['Vector2','InputEventScreenTouch','InputEventScreenDrag','InputEventMouseButton','InputEventMouseMotion'])
    moduleTypes.add(name)
}
const moduleEntry='export * from "generated-game"'+(moduleTypes.size?
  '\nexport {'+[...moduleTypes].join(',')+'} from "@gdmini/engine2d"':'')+
  (plan.features.some(f=>f.id==='touch_controls')?'\nexport {touchControls} from "./hosts/touch-controls.mjs"':'')+
  (useRapier?'\nexport {initRapier,isRapierReady} from "@dimforge/rapier2d"':'')
const bootCall=plan.package_manifest?
  'bootPackages(target,packageHost(target'+(target==='browser'?'':',platform()')+'),packageManifest,createGame,'+JSON.stringify(plan.prefetch)+')':
  'boot(target,assets,createGame,audioAssets)'
const rapierImport=useRapier?['import {bootWithRapier} from "./hosts/rapier-wasm.mjs"']:[]
const startCall=useRapier?
  'bootWithRapier('+JSON.stringify(wasmFile)+','+(target==='browser'?'undefined':'platform()')+',()=>'+bootCall+')':
  bootCall
const spatialEntry=[
  'import {SpatialGame} from "./dist/spatial/runtime.js"',
  'import {data,classes,bind} from "generated-game"',
  'const createGame=(host={})=>new SpatialGame(data,{classes,bind},host)',
  ...(target==='module'?[
    'export {createGame,data,SpatialGame}',
    ...(compressedTables?['export {decodePackageTable} from "./hosts/packages.mjs"']:[]),
    ...(plan.package_manifest?['export {PackageManager} from "./dist/packages.js"',
      'export const packageManifest=data.package_manifest']:[]),
      'export {Vector2,Vector3,Vector4,Quaternion,Color} from "./dist/value.js"',
      'export {Basis,Transform3D,Plane,AABB} from "./dist/spatial/math.js"',
      ...(plan.features.some(f=>f.id==='projection')?['export {Projection} from "./dist/projection-math.js"']:[]),
    ...(plan.features.some(f=>f.id==='midi_input')?['export {InputEventMIDI} from "./dist/ports.js"']:[]),
    'export {InputEventScreenTouch,InputEventScreenDrag} from "./dist/ports.js"'
  ]:[
    'import {bootSpatial} from "./hosts/spatial.mjs"',
    ...(target==='browser'?[]:['import {platform} from "./hosts/'+target+'.mjs"']),
    ...(plan.startupIndex?[
      'import {bootStartup} from "./hosts/spatial-startup.mjs"',
      'const sdk=platform()',
      'bootStartup(data,sdk,()=>bootSpatial(data,createGame,sdk)).catch(error=>console.error("GDMini 3D",error))'
    ]:['bootSpatial(data,createGame'+(target==='browser'?'':',platform()')+')'])
  ])
].join('\n')
const entry=spatial?spatialEntry:target==='module'?moduleEntry:plan.package_manifest?[
  'import {bootPackages} from "@gdmini/engine2d"',
  'import {host'+(target==='browser'?'':',platform')+'} from "./hosts/'+target+'.mjs"',
  'import {packageHost} from "./hosts/packages.mjs"',
  ...rapierImport,
  'import {config,packageManifest,createGame} from "generated-game"',
  'const target=host(config)',
  startCall
].join('\n'):[
  'import {boot} from "@gdmini/engine2d"',
  'import {host'+(useRapier&&target!=='browser'?',platform':'')+'} from "./hosts/'+target+'.mjs"',
  ...rapierImport,
  'import {config,assets,audioAssets,createGame} from "generated-game"',
  'const target=host(config)',
  startCall
].join('\n')
const result=await build({
  absWorkingDir:home,stdin:{contents:entry,resolveDir:home,sourcefile:'bootstrap.mjs'},
  alias:{'@gdmini/engine2d':path.join(home,'dist/index.js'),'generated-game':game},
  bundle:true,platform:'neutral',format:target==='module'?'esm':'iife',
  // WeChat's device-debug uploader parses game.js before passing it to the JS VM.
  // Ship compatible syntax even when the IDE's ES6/enhance passes are disabled.
  target:target==='wechat'?'es2015':'es2020',
  outfile:path.join(work,'payload',target==='module'?'game.mjs':'game.js'),
  treeShaking:true,minify:true,metafile:true,legalComments:'none',
  banner:{js:'/*!\n'+notices.map(name=>fs.readFileSync(path.join(home,name),'utf8').replace(/\r\n/g,'\n')).join('\n')+'\n*/'},
  define:capabilities
})
if(target==='wechat'){
  // Check final files, including subpackage entries. esbuild's target alone
  // can leave unsupported syntax such as property escapes in regex classes.
  const {parse}=await import('acorn')
  const root=path.join(work,'payload')
  // Some IDE versions silently filter WebP and OTF at upload time. Only
  // allow formats emitted by the WeChat 3D delivery pipeline.
  const spatialFiles=new Set(['.js','.json','.png','.jpg','.jpeg','.ttf','.ogg','.mp3','.wav'])
  // Allow opaque tables only when they were emitted by the shared planner.
  const tables=new Set(Object.values(plan.package_manifest?.assets??{})
    .filter(asset=>asset.kind==='data'&&asset.path.endsWith('.bin')).map(asset=>path.resolve(root,asset.path)))
  for(const part of plan.startupIndex?.parts??[])tables.add(path.resolve(root,part.path))
  function checkPayload(dir){
    for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
      const file=path.join(dir,entry.name)
      if(entry.isDirectory()){checkPayload(file);continue}
      if(!entry.isFile())continue
      if(spatial&&!spatialFiles.has(path.extname(file))&&!tables.has(path.resolve(file)))
        throw Error('Unsupported WeChat 3D file type: '+path.relative(root,file))
      if(entry.name.endsWith('.js')){
        try{parse(fs.readFileSync(file,'utf8'),{ecmaVersion:2015,sourceType:'script'})}
        catch(e){throw Error('WeChat ES2015 syntax check failed in '+path.relative(root,file)+': '+e.message)}
      }
    }
  }
  checkPayload(root)
}
const summary={}
for(const output of Object.values(result.metafile.outputs)){
  for(const [key,item] of Object.entries(output.inputs)){
    if(!item.bytesInOutput)continue
    const name=key==='<define:GDMINI_IMAGES>'&&target==='browser'&&fs.existsSync(embedded)?
      'project/embedded-images':key.endsWith('/generated.mjs')?'project/generated.mjs':key
    if(!((usesCompression||startupZlib)&&name==='node_modules/pako/dist/pako.mjs')&&
       !/^(dist\/|hosts\/|project\/|node_modules\/(?:planck|@dimforge\/rapier2d)\/|bootstrap\.mjs$)/.test(name))
      throw Error('Unexpected runtime input '+name)
    summary[name]=item.bytesInOutput
  }
}
if(Object.keys(summary).some(k=>k.startsWith('node_modules/@dimforge/rapier2d/'))){
  if(physics!=='rapier')throw Error('Rapier leaked into planck build')
  fs.copyFileSync(path.join(home,'node_modules/@dimforge/rapier2d',wasmFile),path.join(work,'payload',wasmFile))
}
if(physics==='rapier'&&Object.keys(summary).some(k=>k.startsWith('node_modules/planck/')))
  throw Error('Planck leaked into rapier build')
for(const backend of ['webgl2','canvas2d']){
  const file=backend==='webgl2'?'dist/webgl.js':'dist/raster.js'
  if(Boolean(summary[file])!==(target!=='module'&&renderer===backend))
    throw Error('Renderer selection mismatch: '+file)
}
if(Boolean(summary['dist/spatial/renderer.js'])!==(spatial&&target!=='module'))
  throw Error('Spatial renderer selection mismatch')
fs.writeFileSync(path.join(work,'report/modules.json'),JSON.stringify(summary,null,2)+'\n')

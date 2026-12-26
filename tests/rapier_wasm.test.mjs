// Use the real packer, Rapier glue and Wasm. Only the platform APIs are simulated.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync,mkdtempSync,readdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import test from 'node:test'
import {fileURLToPath} from 'node:url'
import {runInNewContext} from 'node:vm'
import {brotliCompressSync,constants} from 'node:zlib'
import {initRapier,isRapierReady} from '@dimforge/rapier2d'
import {loadRapierWasm} from '../hosts/rapier-wasm.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const wasm='rapier_wasm2d_bg.wasm'
const binary=readFileSync(join(root,'node_modules/@dimforge/rapier2d',wasm))

test('SDK compilation errors reject initRapier and a later read can initialize from a byte range',async()=>{
  const padded=Buffer.concat([Buffer.from([1,2]),binary,Buffer.from([3])])
  let data=padded.subarray(2,34)
  const sdk={getFileSystemManager:()=>({readFile({success}){success({data})}})}
  const load=loadRapierWasm(wasm,sdk)
  await assert.rejects(initRapier(load),WebAssembly.CompileError)
  assert.equal(isRapierReady(),false)
  data=padded.subarray(2,-1)
  await initRapier(load)
  assert.equal(isRapierReady(),true)
})

function pack(t,target,backend,physics=true,packages=false){
  mkdirSync(join(root,'.work'),{recursive:true})
  const work=mkdtempSync(join(root,'.work/rapier-'))
  t.after(()=>rmSync(work,{recursive:true,force:true}))
  const report=join(work,'report'),payload=join(work,'payload')
  mkdirSync(report)
  const features=physics?[{id:'physics'}]:[]
  if(packages)features.push({id:'packages'})
  const manifest=packages?{version:1,resources:{},packages:{main:{assets:[]}},assets:{}}:null
  writeFileSync(join(report,'linked.json'),JSON.stringify({features,actions:{},package_manifest:manifest,prefetch:[]}))
  writeFileSync(join(report,'generated.mjs'),`
    import {SceneTree,PhysicsSpace2D,StaticBody2D,CollisionShape2D,CircleShape2D,visitShapes} from '@gdmini/engine2d'
    export const config={width:64,height:64,background:{v:[0,0,0,1]}}
    export const assets=[],audioAssets=[],packageManifest=${JSON.stringify(manifest)}
    export function createGame(){
      creatingGame()
      const tree=new SceneTree(60)
      if(${physics}){
        const body=new StaticBody2D(),shape=new CollisionShape2D()
        shape.shape=new CircleShape2D()
        body.add_child(shape)
        tree.mount(body)
        const query=new PhysicsSpace2D().bodyQuery(tree)
        visitShapes(body,(_,box)=>{if(!query(box,1).has(body))throw Error('First physics query failed')})
      }
      return {tree}
    }
  `)
  execFileSync(process.execPath,['build/pack.mjs',work,target,'canvas2d',backend],{cwd:root})
  const code=readFileSync(join(payload,'game.js'),'utf8')
  const modules=Object.keys(JSON.parse(readFileSync(join(report,'modules.json'),'utf8')))
  return {payload,code,modules}
}

// Each bootstrap needs its own copy of the singleton initRapier state.
async function launch(code,platform,sdk,globals={}){
  const events=[]
  await new Promise(resolve=>runInNewContext(code,{
    [platform]:{
      createCanvas:()=>({getContext:()=>({})}),
      getSystemInfoSync:()=>({windowWidth:64,windowHeight:64}),
      onHide(){},onShow(){},...sdk
    },
    creatingGame(){events.push('create')},
    requestAnimationFrame(){events.push('frame');resolve()},
    console:{error(...args){events.push(args.join(' '));resolve()}},
    ...globals
  }))
  await new Promise(resolve=>setImmediate(resolve))
  return events
}

for(const [target,platform,api,packages] of [
  ['wechat','wx','WXWebAssembly',false],
  ['douyin','tt','TTWebAssembly',true]
]){
  test(target+' Rapier initializes before '+(packages?'bootPackages':'boot')+' or reports failure once',async t=>{
    const {payload,code}=pack(t,target,'rapier',true,packages)
    assert.deepEqual(readdirSync(payload).sort(),['game.js',wasm])
    const bytes=readFileSync(join(payload,wasm))
    assert.deepEqual(bytes,binary)
    const paths=[]
    // Exercise both path conventions and both native return shapes.
    const absolute=target==='douyin'
    const native={async instantiate(path,imports){
      paths.push(path)
      if(absolute&&!path.startsWith('/'))throw Error('absolute path required')
      const result=await WebAssembly.instantiate(bytes,imports)
      return absolute?result:result.instance
    }}
    const fromBytes=data=>({getFileSystemManager:()=>({readFile({filePath,success}){
      paths.push('read:'+filePath)
      success({data})
    }})})
    const fs=fromBytes(Uint8Array.from(bytes).buffer)
    let ticks=0
    const clock={now:()=>++ticks}
    assert.deepEqual(await launch(code,platform,fs,{[api]:native,WebAssembly:undefined,performance:clock}),['create','frame'])
    assert.ok(ticks>0)
    assert.deepEqual(paths,absolute?[wasm,'/'+wasm]:[wasm])
    paths.length=0
    assert.deepEqual(await launch(code,platform,fs),['create','frame'])
    assert.deepEqual(paths,['read:'+wasm])
    const adapter=target==='wechat'?{window:{}}:{self:{}}
    assert.deepEqual(await launch(code,platform,fs,adapter),['create','frame'])

    const missing={getFileSystemManager:()=>({readFile({fail}){fail({errMsg:'file missing'})}})}
    const broken={instantiate:async()=>{throw Error('native load failed')}}
    for(const [sdk,globals,expected] of [
      [missing,{},/file missing/],
      [fs,{[api]:broken},/native load failed/],
      [fromBytes(bytes.subarray(0,32)),{},/CompileError/],
      [fs,{WebAssembly:undefined},/WebAssembly\.instantiate/],
      [fs,{performance:{}},/performance\.now/],
      [{},{},/FileSystemManager\.readFile/]
    ]){
      const events=await launch(code,platform,sdk,globals)
      assert.equal(events.length,1)
      assert.match(events[0],/Rapier.*rapier_wasm2d_bg\.wasm/)
      assert.match(events[0],expected)
    }
    const compressed=brotliCompressSync(bytes,{params:{[constants.BROTLI_PARAM_QUALITY]:1}})
    let calls=0
    const errors=await launch(code,platform,fromBytes(compressed),{WebAssembly:{instantiate(){calls++}}})
    assert.equal(calls,0)
    assert.equal(errors.length,1)
    assert.match(errors[0],/uncompressed Wasm/)
    const bootErrors=await launch(code,platform,fs,{creatingGame(){throw Error('broken scene')}})
    assert.equal(bootErrors.length,1)
    assert.match(bootErrors[0],/Game startup failed.*broken scene/)
  })
}

test('Planck and games without physics ship no Rapier loader, dependency or Wasm',t=>{
  for(const [backend,physics] of [['planck',true],['rapier',false]]){
    const {payload,modules,code}=pack(t,'wechat',backend,physics)
    assert.deepEqual(readdirSync(payload),['game.js'])
    assert.equal(modules.some(name=>name.startsWith('node_modules/planck/')),physics)
    assert.ok(!modules.some(name=>name.includes('rapier')))
    assert.doesNotMatch(code,/rapier_wasm2d|WXWebAssembly|TTWebAssembly/)
  }
})

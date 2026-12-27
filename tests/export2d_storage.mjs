import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {build} from 'esbuild'
import defines from '../build/defines.cjs'
import {saveStorage} from '../hosts/storage.mjs'
import {safePixels,browserArea,haptics} from '../hosts/handheld.mjs'

const engine=resolve(process.env.GDMINI_DIST??'dist','index.js')
const {UserFiles,FileAccess}=await import(pathToFileURL(engine))
const path='user://save.json'
const records=new Map(),writes=[],buzz=[]
const sdk={getStorageSync:key=>records.get(key)??'',
  setStorageSync(key,value){writes.push(key);records.set(key,value)},
  vibrateShort:opts=>buzz.push(opts.type),vibrateLong:()=>buzz.push('long')}
function store(files,value){
  const out=files.open(path,FileAccess.WRITE)
  assert.equal(out.store_string(value),true)
  out.close()
}
for(const files of [new UserFiles(),new UserFiles(saveStorage(sdk),'First')]){
  assert.equal(files.file_exists(path),false)
  assert.equal(files.open(path,1),null)
  store(files,'old')
  const next=files.open(path,2)
  assert.equal(next.store_string('中文'),true)
  assert.equal(next.store_string('😀\r\n'),true)
  assert.equal(next.get_length(),12)
  assert.equal(files.get_file_as_string(path),'old','keep previous record until commit')
  next.close();next.close()
  assert.equal(next.store_string('discard'),false)
  const input=files.open(path,1)
  assert.equal(input.get_as_text(true),'中文😀\n')
  assert.equal(input.get_length(),12)
  assert.equal(input.store_string('discard'),false)
  input.close()
  assert.equal(input.get_as_text(),'')
  assert.equal(files.get_file_as_string(path),'中文😀\r\n')
  for(const name of ['user://','user://.hidden','user://..','user://a..txt','user://a/../b','user://a\\b',
                     'user://a\n','user://x:1','user://'+'x'.repeat(97),'res://secret','file:///tmp/a',null]){
    assert.throws(()=>files.open(name,2),TypeError)
    assert.throws(()=>files.file_exists(name),TypeError)
  }
  assert.equal(files.open(path,3).get_as_text(),'中文😀\r\n')
  assert.throws(()=>files.open(path,4),TypeError)
}
assert.equal(records.size,1)
assert.equal(writes.length,2,'one write per closed file')
assert.equal(new UserFiles(saveStorage(sdk),'First').get_file_as_string(path),'中文😀\r\n')
assert.equal(new UserFiles(saveStorage(sdk),'Second').file_exists(path),false)
assert.equal(new UserFiles().file_exists(path),false)
const empty=new UserFiles(saveStorage(sdk),'Second')
store(empty,'')
assert.equal(new UserFiles(saveStorage(sdk),'Second').file_exists(path),true)
assert.equal(FileAccess.open('res://test',1,{'res://test':'read-only'}).store_string('no'),false)
assert.throws(()=>FileAccess.open('res://test',2),/READ/)

const warnings=[],warn=console.warn
try{
  console.warn=(...args)=>warnings.push(args)
  const broken=new UserFiles(saveStorage({getStorageSync(){throw Error('blocked')},
    setStorageSync(){assert.fail('a failed read must not overwrite the prior save')}}))
  assert.equal(broken.file_exists(path),false)
  store(broken,'scratch')
  assert.equal(broken.get_file_as_string(path),'scratch')
  const quota=new UserFiles(saveStorage({setStorageSync(){throw Error('quota')}}))
  store(quota,'a');store(quota,'b')
  assert.equal(quota.get_file_as_string(path),'b')
  assert.equal(warnings.length,2)
}finally{console.warn=warn}

const browserRecords=new Map()
globalThis.window={navigator:{vibrate:ms=>buzz.push(ms)},devicePixelRatio:2,
  localStorage:{getItem:key=>browserRecords.get(key)??null,setItem:(key,value)=>browserRecords.set(key,value)}}
store(new UserFiles(saveStorage(),'Browser'),'text')
assert.equal(new UserFiles(saveStorage(),'Browser').get_file_as_string(path),'text')
for(const ms of [10,20,70,500])haptics(sdk)(ms)
haptics()(25)
haptics({vibrateShort(){throw Error('unsupported')}})(15)
assert.deepEqual(buzz,['light','medium','heavy','long',25])
const canvas={width:800,height:1600,getContext:()=>({})}
const rect={left:0,top:0,width:400,height:800}
const area=safePixels(canvas,rect,{top:40,left:2,right:398,bottom:780})
assert.deepEqual(area,{top:80,left:4,width:792,height:1480})
let removed=false
const view={innerWidth:400,innerHeight:800,
  document:{body:{appendChild(){}},createElement:()=>({style:{},remove(){removed=true}})},
  getComputedStyle:()=>({paddingTop:'40px',paddingLeft:'2px',paddingBottom:'20px',paddingRight:'2px'})}
assert.deepEqual(browserArea(view,canvas,rect),area)
assert.equal(removed,true)
assert.deepEqual(safePixels(canvas,rect,{top:990}),{top:0,left:0,width:800,height:1600})
console.log('PASS atomic save slots, invalid names, UTF-8, browser, SDK, session fallback and physical safe areas')

if(process.argv[2]){
  const work=resolve(process.argv[2])
  const plan=JSON.parse(readFileSync(resolve(work,'linked.json'),'utf8'))
  const expected=JSON.parse(readFileSync(resolve(work,'project/native.json'),'utf8'))
  const options=defines(work,plan,'wechat','canvas2d')
  assert.equal(options.GDMINI_USER_STORAGE,'true')
  assert.equal(options.GDMINI_HANDHELD,'true')
  const entry=resolve(work,'bundle.mjs')
  await build({bundle:true,minify:true,platform:'neutral',format:'esm',target:'es2015',outfile:entry,
    alias:{'@gdmini/engine2d':engine,'generated-game':resolve(work,'generated.mjs')},define:options,
    stdin:{resolveDir:process.cwd(),contents:[
      'export * from "generated-game"',
      'export {miniHost} from "./hosts/mini.mjs"',
      'export {host as browserHost} from "./hosts/browser.mjs"'
    ].join('\n')}})
  const api=await import(pathToFileURL(entry))
  let resize
  const info={windowWidth:400,windowHeight:800,pixelRatio:2,dpi:410,safeArea:{top:40,left:2,right:398,bottom:780}}
  const platform={...sdk,createCanvas:()=>canvas,getSystemInfoSync:()=>info,onWindowResize:fn=>resize=fn}
  const mini=()=>api.miniHost(api.config,platform)
  const load=host=>api.entryNode(api.createGame(undefined,undefined,host.mapping()).tree.root)
  const first=mini(),resizeFirst=resize
  const n=load(first)
  assert.deepEqual([n.read_run(),n.save_run(),load(mini()).read_run()],expected)
  assert.deepEqual(n.device(),[80,410])
  assert.equal(buzz.at(-1),'medium')
  resizeFirst({safeArea:{top:30},dpi:400})
  assert.equal(first.mapping().safeArea.top,60)
  assert.equal(first.mapping().dpi,400)
  assert.deepEqual(n.device(),[60,400])
  globalThis.document={querySelector:()=>canvas}
  canvas.getBoundingClientRect=()=>rect
  Object.assign(window,view,{addEventListener(){}})
  const browser=()=>api.browserHost(api.config)
  const b=load(browser())
  assert.deepEqual([b.read_run(),b.save_run(),load(browser()).read_run()],expected)
  assert.deepEqual(b.device(),[80,192])
  assert.equal(buzz.at(-1),20)
  console.log('PASS stock Godot saves and minified browser + mini-game startup, storage, DPI, safe area and vibration')
}

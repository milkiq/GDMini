import assert from 'node:assert/strict'
import test from 'node:test'
import {crc32,deflateSync} from 'node:zlib'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {packageHost} from '../hosts/packages.mjs'
import {douyinAudio} from '../hosts/audio-douyin.mjs'
import {webAudio} from '../hosts/audio-web.mjs'
import {canvasTarget} from '../hosts/canvas.mjs'

const dist=file=>process.env.GDMINI_DIST?pathToFileURL(resolve(process.env.GDMINI_DIST,file)):new URL('../dist/'+file,import.meta.url)
const {PackageManager}=await import(dist('packages.js'))
const turn=()=>new Promise(resolve=>setImmediate(resolve))

function demo(){
  const contents={panel:'png123',tone:'wav123',text:'{"label":"第二局 🍎"}'}
  const manifest={version:1,resources:{},packages:{main:{assets:[]},bonus:{assets:Object.keys(contents)}},assets:{}}
  const files=new Map()
  for(const [key,text] of Object.entries(contents)){
    const path='packs/bonus/assets/'+key, data=new TextEncoder().encode(text)
    files.set(path,data)
    manifest.assets[key]={path,kind:{panel:'image',tone:'audio',text:'data'}[key],bytes:data.length,crc32:crc32(data)}
  }
  const events=[]
  const sdk={
    loadSubpackage({name,success}){events.push('mount:'+name);success({})},
    getFileSystemManager:()=>({
      readFile({filePath,success,fail}){
        const data=files.get(filePath)
        events.push('read:'+filePath)
        if(data)success({data:data.buffer});else fail({errMsg:'not found'})
      }
    })
  }
  const host={
    async loadImage(key,source){events.push('image:'+key+':'+source)},
    releaseImage(key){events.push('free:'+key)},
    audio:{
      async load(key,source,data){
        assert.equal(new TextDecoder().decode(data),'wav123')
        events.push('audio:'+key+':'+source)
      },
      release(key){events.push('free:'+key)}
    }
  }
  return {manifest,files,sdk,host,events}
}

test('mini-game file reads follow SDK mounting, check delivered bytes and never inline media',async()=>{
  const {manifest,files,sdk,host,events}=demo()
  const manager=new PackageManager(manifest,packageHost(host,sdk))
  await manager.start()
  assert.deepEqual(events,[])
  const image=files.get(manifest.assets.panel.path)
  image[0]^=1
  await assert.rejects(manager.request('bonus').ready,/checksum.*panel/)
  assert.equal(events[0],'mount:bonus')
  assert.ok(!events.some(s=>s.startsWith('image:')))
  image[0]^=1
  const ticket=manager.request('bonus')
  await ticket.ready
  assert.equal(manager.data('text').label,'第二局 🍎')
  assert.ok(events.includes('image:panel:packs/bonus/assets/panel'))
  assert.ok(events.includes('audio:tone:packs/bonus/assets/tone'))
  assert.equal(events.filter(e=>e==='read:packs/bonus/assets/tone').length,2)
  ticket.release()
  manager.endFrame()
  assert.deepEqual(events.slice(-2),['free:panel','free:tone'])
})

test('compressed tables require a complete bounded stream, intact plain bytes and valid JSON',async()=>{
  const {manifest,files,sdk,host}=demo()
  const asset=manifest.assets.text
  const plain=new TextEncoder().encode(JSON.stringify([Array(12000).fill(0.5),'雪']))
  const packed=deflateSync(plain)
  function replace(bytes,raw=plain){
    Object.assign(asset,{encoding:'zlib',bytes:bytes.length,crc32:crc32(bytes),plainBytes:raw.length,plainCrc32:crc32(raw)})
    files.set(asset.path,Uint8Array.from(bytes))
  }
  replace(packed)
  for(const invalid of [{plainBytes:8*1024*1024+1},{plainCrc32:-1},{encoding:'gzip'},{kind:'audio'}]){
    assert.throws(()=>new PackageManager({...manifest,assets:{...manifest.assets,text:{...asset,...invalid}}},
      packageHost(host,sdk)),/package asset text/)
  }
  const manager=new PackageManager(manifest,packageHost(host,sdk))
  const load=()=>manager.request('bonus').ready
  for(const bad of [packed.subarray(0,-1),Buffer.concat([packed,Buffer.of(0)])]){
    replace(bad)
    await assert.rejects(load(),/compressed table.*text/)
  }
  replace(packed)
  asset.plainBytes--
  await assert.rejects(load(),/compressed table.*text/)
  asset.plainBytes+=2
  await assert.rejects(load(),/compressed table.*text/)
  replace(packed)
  asset.plainCrc32=0
  await assert.rejects(load(),/checksum mismatch.*text/)
  const invalid=Buffer.from('broken')
  replace(deflateSync(invalid),invalid)
  await assert.rejects(load(),/JSON.*text/)
  replace(packed)
  files.get(asset.path)[0]^=1
  await assert.rejects(load(),/Package checksum mismatch.*text/)
  replace(packed)
  await load()
  assert.deepEqual(manager.data('text'),JSON.parse(new TextDecoder().decode(plain)))
  manager.dispose()
})

test('browser fetch verifies and decodes each asset once, then revokes the blob URL',async()=>{
  const {manifest,files,host}=demo()
  const old=globalThis.fetch, reads=[]
  let url
  globalThis.fetch=async path=>{
    if(String(path).startsWith('blob:'))return old(path)
    reads.push(path)
    return new Response(files.get(path),{status:files.has(path)?200:404})
  }
  host.loadImage=async(key,source)=>{
    url=source
    assert.equal(key,'panel')
    assert.equal(await (await fetch(source)).text(),'png123')
  }
  try{
    const manager=new PackageManager(manifest,packageHost(host))
    const ticket=manager.request('bonus')
    await ticket.ready
    assert.equal(manager.data('text').label,'第二局 🍎')
    assert.deepEqual(reads,[...files.keys()])
    await assert.rejects(fetch(url))
    ticket.release()
    manager.endFrame()
    files.delete(manifest.assets.panel.path)
    await assert.rejects(manager.request('bonus').ready,/404.*panel/)
  }finally{globalThis.fetch=old}
})

test('mount timeout, SDK failure and stale success cannot poison the next request',async()=>{
  const {manifest,sdk,host,events}=demo()
  const ok=sdk.loadSubpackage
  let late,aborted=false
  sdk.loadSubpackage=opts=>{late=opts.success;return {abort(){aborted=true}}}
  const manager=new PackageManager(manifest,packageHost(host,sdk,{timeout:10}))
  await assert.rejects(manager.request('bonus').ready,/timeout.*bonus/)
  assert.ok(aborted)
  sdk.loadSubpackage=opts=>opts.fail({errMsg:'offline'})
  await assert.rejects(manager.request('bonus').ready,/offline/)
  sdk.loadSubpackage=ok
  await manager.request('bonus').ready
  late()
  await turn()
  assert.equal(events.filter(e=>e.startsWith('read:')).length,3)
  manager.dispose()
})

test('invalid JSON, missing files and unavailable capabilities fail explicitly',async()=>{
  const {manifest,files,sdk,host}=demo()
  const manager=new PackageManager(manifest,packageHost(host,sdk))
  const {path}=manifest.assets.text
  files.delete(path)
  await assert.rejects(manager.request('bonus').ready,/not found/)
  const malformed=new TextEncoder().encode('not JSON')
  files.set(path,malformed)
  Object.assign(manifest.assets.text,{crc32:crc32(malformed),bytes:malformed.length})
  await assert.rejects(manager.request('bonus').ready,/JSON.*text/)
  sdk.loadSubpackage=undefined
  await assert.rejects(manager.request('bonus').ready,/loadSubpackage/)
})

test('SDK without TextDecoder handles UTF-8 including supplementary characters and checks byte counts',async()=>{
  const {manifest,files,sdk,host}=demo()
  const original=globalThis.TextDecoder
  host.audio.load=async()=>{}
  const manager=new PackageManager(manifest,packageHost(host,sdk))
  try{
    globalThis.TextDecoder=undefined
    const ticket=manager.request('bonus')
    await ticket.ready
    assert.equal(manager.data('text').label,'第二局 🍎')
    ticket.release()
    manager.endFrame()
    files.set(manifest.assets.text.path,new Uint8Array(1))
    await assert.rejects(manager.request('bonus').ready,/size mismatch.*text/)
  }finally{globalThis.TextDecoder=original}
})

test('WeChat and TapTap callback-style WebAudio handles variadic native methods',async()=>{
  let reads=0, decodes=0
  const ctx={createBufferSource(){},createGain(){},decodeAudioData(...args){
    decodes++
    args[1]({duration:1})
  }}
  const audio=douyinAudio({
    createWebAudioContext:()=>ctx,
    getFileSystemManager:()=>({readFile({filePath,success}){
      assert.equal(filePath,'packs/level/audio.wav')
      reads++
      success({data:new ArrayBuffer(8)})
    }})
  })
  await audio.load('tone','packs/level/audio.wav')
  audio.release('tone')
  await audio.load('tone','packs/level/audio.wav',new ArrayBuffer(8))
  assert.deepEqual([reads,decodes],[1,2])
  audio.dispose()
})

test('an old texture or audio completion cannot overwrite or evict a newer cache entry',async()=>{
  const images=[]
  const target=canvasTarget({getContext:()=>({})},()=>{const image={};images.push(image);return image},
    {background:{v:[1,1,1,1]}})
  const stale=target.loadImage('s','old.png')
  target.releaseImage('s')
  const good=target.loadImage('s','new.png')
  images[1].onload()
  await good
  images[0].onerror()
  await assert.rejects(stale)
  assert.equal(target.loadImage('s','new.png'),good)
  assert.equal(images[1].src,'new.png')
  target.dispose()

  const accepts=[]
  const backend=webAudio({createBufferSource(){},createGain(){},
    decodeAudioData(){return new Promise(resolve=>accepts.push(resolve))}},async()=>new ArrayBuffer(8),()=>{})
  const older=backend.load('music')
  await turn()
  backend.release('music')
  const newer=backend.load('music')
  await turn()
  accepts[0]({duration:1})
  await assert.rejects(older,/released/)
  assert.equal(backend.load('music'),newer)
  accepts[1]({duration:2})
  await newer
  backend.dispose()
})

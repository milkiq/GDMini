import test from 'node:test'
import assert from 'node:assert/strict'
import {crc32,deflateSync} from 'node:zlib'
import {PackageManager} from '../dist/packages.js'
import {ResourceNotReady} from '../dist/resources.js'
import {bootPackages} from '../dist/package-boot.js'
import {SpatialGame} from '../dist/spatial/runtime.js'
import {bootStartup,readStartup} from '../hosts/spatial-startup.mjs'
import {spatialAssets} from '../hosts/spatial-assets.mjs'
import {spatialAudio} from '../hosts/spatial-audio.mjs'

const turn=()=>new Promise(resolve=>setImmediate(resolve))
function gate(){
  let resolve,reject
  const promise=new Promise((yes,no)=>{resolve=yes;reject=no})
  return {promise,resolve,reject}
}
const program={classes:[],bind:()=>[]}
function project(){
  const scene={nodes:[{type:'Node3D',path:'.',name:'Room',props:[]},
    {type:'Sprite3D',path:'./Sprite',name:'Sprite',props:[['texture',{path:'sprite'}]]}],connections:[]}
  const main={nodes:[{type:'Node3D',path:'.',name:'Menu',props:[]}],connections:[]}
  return {project:{fps:60,width:360,height:720,entry:'menu',aspect:'keep'},
    autoloads:[],scenes:{menu:main,room:scene},textures:{sprite:{width:1,height:1,file:'image.png'}},
    catalog:{},aliases:{uid:'room'},lineage:{},translations:{},dataFiles:{}}
}
function basic(){
  return {version:1,packages:{main:{assets:[]},room:{assets:['image']}},
    assets:{image:{kind:'image',path:'image.png',bytes:1,crc32:1}},resources:{room:'room',sprite:'room'}}
}
function transport(){
  const events=[]
  return {events,async mount(name){events.push('mount:'+name)},async load(key){events.push('load:'+key)},
    release(key){events.push('release:'+key)}}
}

test('startup data retries atomically before scripts, synchronous files and late scene loads',async()=>{
  const data=project()
  data.scenes.room.nodes.pop()
  data.textures={}
  const table={scriptLiterals:[{k:'Array',v:[17]}],scenes:data.scenes,catalog:data.catalog,
    dataFiles:{'res://levels.json':'["雪❄️"]'},
    package_manifest:{version:1,packages:{main:{assets:[]},room:{assets:[]}},resources:{room:'room'},assets:{}}}
  delete data.scenes
  delete data.catalog
  delete data.dataFiles
  const plain=Buffer.from(JSON.stringify(table))
  // Split a multibyte character between two files, with different encodings.
  const split=plain.indexOf('雪')+1
  const files=[deflateSync(plain.subarray(0,split)),plain.subarray(split)]
  const parts=files.map((body,i)=>({name:'gminit1',path:'packs/gminit1/startup/'+i+'.bin',
    bytes:body.length,crc32:crc32(body),plainBytes:i?plain.length-split:split,...(i?{}:{encoding:'zlib'})}))
  const index=data.startupIndex={parts,plainBytes:plain.length,crc32:crc32(plain),packaged:true,literals:1}
  let tries=0,starts=0
  const sdk={
    loadSubpackage({name,success}){assert.equal(name,'gminit1');tries++;success()},
    getFileSystemManager:()=>({readFile({filePath,success}){
      const i=parts.findIndex(item=>item.path===filePath)
      const bytes=Uint8Array.from(files[i])
      if(tries===1&&i===1)bytes[0]^=1
      success({data:bytes})
    }}),
    showModal({content,success}){
      assert.match(content,/startup\/1.bin/)
      assert.equal(data.catalog,undefined)
      assert.equal(starts,0)
      success({confirm:true})
    }
  }
  const host=transport()
  const game=await bootStartup(data,sdk,async()=>{
    starts++
    const packages=new PackageManager(data.package_manifest,host)
    await packages.start()
    return new SpatialGame(data,{classes:[],bind(runtime){
      assert.deepEqual(runtime.decode(data.scriptLiterals[0]),[17])
      return []
    }},{packages}).startGame()
  })
  assert.deepEqual([tries,starts],[2,1])
  assert.equal(game.staticCall('FileAccess','get_file_as_string','res://levels.json'),'["雪❄️"]')
  assert.deepEqual(host.events,[])
  const room=await game.globals.ResourceLoader.preload('uid')
  assert.equal(room.instantiate().name,'Room')
  assert.deepEqual(host.events,['mount:room'])
  game.host.packages.dispose()
  await assert.rejects(readStartup({...index,crc32:0},sdk),/Startup checksum mismatch.*0.bin/)
  await assert.rejects(readStartup({...index,literals:2},sdk),/Invalid startup data/)
  await assert.rejects(readStartup({...index,parts:[{...parts[0],plainBytes:1},parts[1]]},sdk),/Invalid startup length/)
  sdk.loadSubpackage=({fail})=>fail({errMsg:'offline'})
  sdk.showModal=({content,success})=>{assert.match(content,/0.bin.*offline/);success({confirm:false})}
  await bootStartup({startupIndex:index},sdk,()=>starts++)
  assert.equal(starts,1)
})

test('spatial startup-only builds keep synchronous threaded access without a manager',()=>{
  const data=project(),progress=[]
  data.dataFiles['res://notes.txt']='readable'
  const game=new SpatialGame(data,program).startGame(),loader=game.globals.ResourceLoader
  assert.equal(loader.load_threaded_request('uid'),0)
  assert.equal(loader.load_threaded_get_status('room',progress),3)
  assert.deepEqual(progress,[1])
  assert.equal(loader.exists('res://notes.txt'),false)
  assert.equal(game.staticCall('FileAccess','get_file_as_string','res://notes.txt'),'readable')
  assert.equal(loader.load_threaded_get('uid'),game.load('room'))
  assert.equal(loader.has_cached('uid'),true)
  assert.equal(loader.load_threaded_get_status('unknown'),0)
  assert.throws(()=>new SpatialGame({...project(),package_manifest:basic()},program),/PackageManager/)
})

test('3D scene replacement preserves the current scene on failure and moves the group lease on success',async()=>{
  const packet=basic(),host=transport(),packages=new PackageManager(packet,host)
  const data={...project(),package_manifest:packet}
  await packages.start()
  const game=new SpatialGame(data,program,{packages}).startGame()
  const tree=game.tree,changes=[]
  tree.scene_changed.connect(()=>changes.push(tree.current_scene.name))
  assert.throws(()=>tree.change_scene_to_file('uid'),ResourceNotReady)
  assert.equal(tree.change_scene_to_file('missing'),19)
  assert.equal(tree.change_scene_to_packed(null),31)
  assert.equal(tree.current_scene.name,'Menu')
  const packed=await game.globals.ResourceLoader.preload('uid')
  assert.equal(tree.change_scene_to_packed(packed),0)
  assert.equal(tree.current_scene,null)
  game.step(1/60)
  assert.equal(tree.current_scene.name,'Room')
  const previous=tree.current_scene
  assert.equal(tree.reload_current_scene(),0)
  game.step(1/60)
  assert.notEqual(tree.current_scene,previous)
  assert.equal(packages.snapshot().room.users,1)
  assert.equal(tree.change_scene_to_file('menu'),0)
  game.step(1/60)
  assert.deepEqual(changes,['Room','Room','Menu'])
  assert.equal(packages.ready('room'),false)
  assert.deepEqual(host.events,['mount:room','load:image','release:image'])
  packages.dispose()
})

test('first-frame speculation cannot pin a group already acquired by gameplay',async()=>{
  const mgr=new PackageManager(basic(),transport())
  const ticket=mgr.request('room')
  await ticket.ready
  mgr.endFrame(['room'])
  assert.equal(mgr.snapshot().room.users,1)
  ticket.release()
  mgr.endFrame()
  assert.equal(mgr.ready('room'),false)
  mgr.dispose()
})

test('a metadata-only late scene can instantiate without an image or audio read',async()=>{
  const data=project(),host=transport()
  data.scenes.room.nodes.pop()
  data.textures={}
  data.package_manifest={version:1,packages:{main:{assets:[]},room:{assets:[]}},assets:{},resources:{room:'room'}}
  const packages=new PackageManager(data.package_manifest,host)
  await packages.start()
  const game=new SpatialGame(data,program,{packages}).startGame()
  const room=(await game.globals.ResourceLoader.preload('uid')).instantiate()
  assert.deepEqual(host.events,['mount:room'])
  room.free()
  game.step(1/60)
  assert.equal(packages.ready('room'),false)
  packages.dispose()
})

test('spatial mesh channels use checked package data, and unload with their owner',async()=>{
  const packed='fAACAPwAAAEAAAEBA'
  for(const values of [[[1,2,3],[0]],[packed,'HAAA='],[packed,'IAAAAAA=='],[[1,2,3]],[[1,2,3],['bad']],
    [packed,'H!'],['fAADAfw==',[0]],['zAAAA',[0]],['fAAAA',[0]]]){
    const data=project(),packet=basic(),host=transport()
    packet.resources.mesh='room'
    packet.assets.mesh={kind:'data',path:'mesh.bin',bytes:12,crc32:0}
    packet.packages.room.assets.push('mesh')
    data.package_manifest=packet
    data.catalog.mesh={kind:'ArrayMesh',surfaces:[{asset:'mesh',channels:['0','12']}]}
    host.load=async key=>key==='mesh'?values:undefined
    const packages=new PackageManager(packet,host)
    await packages.start()
    const game=new SpatialGame(data,program,{packages}).startGame()
    const ticket=packages.request('room')
    await ticket.ready
    if((values[0]===packed||Array.isArray(values[0]))&&
       (values[1]?.[0]===0||values[1]==='HAAA='||values[1]==='IAAAAAA==')){
      const surface=game.load('mesh').get_surfaces()[0]
      assert.deepEqual(surface[0],[1,2,3])
      assert.deepEqual(surface[12],[0])
    }else{
      assert.throws(()=>game.load('mesh'),/Invalid mesh/)
      assert.equal(game.globals.ResourceLoader.has_cached('mesh'),false)
    }
    ticket.release()
    game.step(1/60)
    assert.throws(()=>packages.data('mesh'),ResourceNotReady)
    assert.throws(()=>game.load('mesh'),ResourceNotReady)
    packages.dispose()
  }
})

test('3D jobs share alias I/O, hold scene children through reparenting, and expire after presentation',async()=>{
  const packet=basic(),host=transport(),packages=new PackageManager(packet,host)
  const data={...project(),package_manifest:packet}
  assert.throws(()=>new SpatialGame(data,program,{packages}),/PackageManager/)
  await packages.start()
  const game=new SpatialGame(data,program,{packages}).startGame()
  const loader=game.globals.ResourceLoader,progress=[]
  assert.deepEqual(host.events,[])
  assert.equal(loader.exists('uid','PackedScene'),true)
  assert.equal(loader.load_threaded_request('uid','Texture2D'),19)
  assert.equal(loader.load_threaded_request('room'),0)
  assert.equal(loader.load_threaded_request('uid'),0)
  assert.equal(loader.load_threaded_get_status('uid',progress),1)
  assert.deepEqual(progress,[0])
  assert.throws(()=>loader.load_threaded_get('uid'),ResourceNotReady)
  assert.throws(()=>game.scene('room'),ResourceNotReady)
  assert.throws(()=>game.load('sprite'),ResourceNotReady)
  await turn()
  assert.deepEqual(host.events,['mount:room','load:image'])
  assert.equal(loader.load_threaded_get_status('room',progress),3)
  assert.deepEqual(progress,[1])
  const scene=loader.load_threaded_get('uid')
  assert.equal(loader.load_threaded_get('room'),scene)
  assert.equal(loader.load_threaded_get_status('room'),0)
  assert.equal(loader.has_cached('uid'),true)
  const a=scene.instantiate(),b=scene.instantiate()
  a.name='A';b.name='B'
  game.root.add_child(a);game.root.add_child(b)
  const child=b.get_node('Sprite')
  assert.equal(child.texture,game.load('sprite'))
  child.reparent(game.root)
  a.queue_free();b.queue_free()
  game.step(1/60)
  assert.equal(packages.snapshot().room.users,1)
  child.queue_free()
  game.step(1/60,()=>assert.ok(packages.ready('room')))
  assert.equal(packages.ready('room'),false)
  assert.equal(loader.has_cached('uid'),false)
  assert.equal(loader.has_cached('sprite'),false)
  assert.throws(()=>scene.instantiate(),ResourceNotReady)
  assert.equal(host.events.at(-1),'release:image')
  const again=await loader.preload('uid')
  assert.notEqual(again,scene)
  loader.release('room')
  game.step(1/60)
  assert.ok(!packages.ready('room'))
  packages.dispose()
  assert.throws(()=>game.load('menu'),ResourceNotReady)
})

for(const dimension of ['2D','3D'])for(const pressure of [false,true]){
  test(dimension+' first-present prefetch '+(pressure?'skips after a warning':'fires once after draw'),async()=>{
    const packet=basic(),host=transport()
    let packages,present,warning
    if(dimension==='2D'){
      const view={start(frame){present=()=>frame(1/60)},onMemoryWarning(fn){warning=fn},
        present(){host.events.push('draw')}}
      ;({packages}=await bootPackages(view,host,packet,()=>({tree:{},frame(){}}),['room']))
    }else{
      packages=new PackageManager(packet,host)
      await packages.start()
      const game=new SpatialGame({...project(),package_manifest:packet,prefetch:['room']},program,{packages}).startGame()
      game.step(1/60)
      warning=()=>packages.lowMemory()
      present=()=>game.step(1/60,()=>host.events.push('draw'))
    }
    await turn()
    assert.deepEqual(host.events,[])
    if(pressure)warning()
    present();await turn()
    assert.deepEqual(host.events,pressure?['draw']:['draw','mount:room','load:image'])
    assert.equal(packages.ready('room'),!pressure)
    warning()
    present();await turn()
    assert.ok(!packages.ready('room'))
    assert.equal(host.events.filter(e=>e==='mount:room').length,pressure?0:1)
    const ticket=packages.request('room')
    await ticket.ready
    assert.ok(packages.ready('room'))
    ticket.release();packages.dispose()
  })
}

function split(){
  const events=[],files=new Map(),data=project()
  const manifest=data.package_manifest={version:1,startup:['gmboot1'],assets:{},
    packages:{main:{assets:[]},room:{assets:[],mounts:['room1','room2']}},resources:{room:'room'}}
  function asset(key,pack,kind='image'){
    const path='packs/'+pack+'/assets/'+key
    const bytes=new TextEncoder().encode(key)
    const group=pack==='gmboot1'?'main':'room'
    manifest.packages[group].assets.push(key)
    manifest.assets[key]={kind,path,bytes:bytes.length,crc32:crc32(bytes)}
    files.set(path,bytes)
    return path
  }
  const shared=asset('shared.jpg','gmboot1')
  data.textures.plain={file:shared,width:1,height:1}
  // Fill the four-worker queue with RGB files before the shared alpha arrives.
  const colors=[1,2,3,4].map(n=>asset('color'+n+'.jpg','room1'))
  const mask=asset('mask.png','room2')
  for(const [i,file] of [...colors,shared].entries()){
    const path=i===0?'sprite':'sprite'+i
    data.textures[path]={file,alpha_file:mask,width:1,height:1}
    manifest.resources[path]='room'
  }
  data.catalog.face={kind:'FontFile',file:asset('local.ttf','room2','font')}
  data.catalog.tone={kind:'AudioStreamOggVorbis',file:asset('tone.ogg','room2','audio')}
  Object.assign(manifest.resources,{face:'room',tone:'room'})
  const sdk={
    loadSubpackage({name,success}){events.push('mount:'+name);success({})},
    getFileSystemManager:()=>({readFile({filePath,success}){
      events.push('read:'+filePath)
      success({data:files.get(filePath).buffer})
    }}),
    loadFont(){return 'TestFace'},
    createImage:()=>({width:1,height:1,set src(path){
      this.data=path===mask?[79,79,79,255]:[255,200,140,255]
      queueMicrotask(()=>this.onload?.())
    }}),
    createOffscreenCanvas:()=>({getContext(){return {
      drawImage(image){this.data=image.data},
      getImageData(){return {data:new Uint8ClampedArray(this.data)}},
      measureText(){return {width:this.font.includes('TestFace')?20:15}}
    }}})
  }
  const sound={async load(file,bytes){
    assert.equal(new TextDecoder().decode(bytes),'tone.ogg')
    events.push('audio:'+file)
  },release(file){events.push('release:'+file)}}
  return {data,manifest,events,files,sdk,sound,shared,colors,mask}
}

test('a logical group verifies all its physical roots and rejects malformed mount assignments',()=>{
  for(const mutate of [
    m=>{m.packages.room.mounts=[]},
    m=>{m.packages.main.mounts=['main']},
    m=>{m.packages.room.mounts.push('empty')},
    m=>{m.packages.room.mounts=['room1','gmboot1']},
    m=>{m.packages.room.mounts=['../x','room2']},
    m=>{m.packages.room.mounts.push('Room1')},
    m=>{delete m.packages.room.mounts},
    m=>{m.assets['mask.png'].path='packs/foreign/assets/mask.png'}
  ]){
    const {manifest}=split()
    mutate(manifest)
    assert.throws(()=>new PackageManager(manifest,transport()),/package/)
  }
})

test('multipart spatial host commits textures, alpha, fonts and audio atomically, including a shared color plane',async()=>{
  const {data,events,sdk,sound,shared,colors,mask}=split(),font=gate()
  const assets=await spatialAssets(data,sdk,sound),{packages}=assets
  const game=new SpatialGame(data,program,assets).startGame(),loader=game.globals.ResourceLoader
  assert.deepEqual(events,['mount:gmboot1','read:'+shared])
  assert.equal(assets.measure('menu',16),15)
  const main=assets.image(shared)
  assert.ok(main)
  sdk.loadFont=()=>font.promise
  const promise=loader.preload('room')
  await turn()
  assert.deepEqual(events.slice(2,4),['mount:room1','mount:room2'])
  assert.ok(!packages.ready('room'))
  assert.equal(assets.image(colors[0],mask),undefined)
  assert.equal(assets.image(shared,mask),undefined)
  assert.ok(!assets.fontFamily.includes('TestFace'))
  font.resolve('TestFace')
  const scene=await promise
  assert.equal(assets.measure('menu',16),20)
  assert.equal(events.filter(x=>x.startsWith('audio:')).length,1)
  assert.equal(events.filter(x=>x==='read:'+mask).length,1)
  for(const file of [...colors,shared])assert.deepEqual([...assets.image(file,mask).rgba8],[255,200,140,79])
  const room=scene.instantiate()
  assert.equal(room.get_node('Sprite').texture.source(),assets.image(colors[0],mask))
  room.free()
  game.step(1/60)
  assert.equal(assets.measure('menu',16),15)
  assert.equal(assets.image(shared),main)
  assert.equal(assets.image(shared,mask),undefined)
  assert.equal(events.filter(x=>x.startsWith('release:')).length,1)
  await loader.preload('sprite4')
  assert.deepEqual([...assets.image(shared,mask).rgba8],[255,200,140,79])
  assert.equal(events.filter(x=>x==='read:'+shared).length,1)
  packages.dispose()
  assert.equal(assets.image(shared),undefined)
})

test('CRC failures, low-memory cancellation and stale font completions cannot corrupt a spatial retry',async()=>{
  const {data,events,sdk,sound,files,shared,colors,mask}=split(),stale=gate()
  const assets=await spatialAssets(data,sdk,sound),{packages}=assets
  const game=new SpatialGame(data,program,assets).startGame(),loader=game.globals.ResourceLoader
  const bytes=files.get(mask)
  bytes[0]^=1
  assert.equal(loader.load_threaded_request('uid'),0)
  await turn()
  assert.equal(loader.load_threaded_get_status('room'),2)
  assert.equal(loader.load_threaded_get('room'),null)
  assert.match(packages.snapshot().room.error,/checksum/)
  assert.equal(assets.image(colors[0],mask),undefined)
  assert.ok(assets.image(shared))
  bytes[0]^=1
  sdk.loadFont=()=>stale.promise
  const ticket=packages.prefetch('room')
  await turn()
  packages.lowMemory()
  await assert.rejects(ticket.ready,/cancelled/)
  assert.equal(assets.image(colors[0],mask),undefined)
  sdk.loadFont=()=>'TestFace'
  await loader.preload('room')
  stale.resolve('StaleFace')
  await turn()
  assert.equal(events.filter(x=>x==='mount:room2').length,3)
  assert.match(assets.fontFamily,/TestFace/)
  assert.doesNotMatch(assets.fontFamily,/StaleFace/)
  assert.deepEqual([...assets.image(colors[0],mask).rgba8],[255,200,140,79])
  packages.dispose()
  assert.equal(loader.has_cached('room'),false)
})

test('spatial WebAudio decodes verified payloads once per lease without another filesystem read',async()=>{
  const {data,events,sdk}=split(),decoded=[]
  sdk.createWebAudioContext=()=>({
    createBufferSource(){},createGain(){},
    decodeAudioData(bytes,resolve){decoded.push(new TextDecoder().decode(bytes));resolve({duration:1})}
  })
  const audio=spatialAudio(sdk)
  const {packages}=await spatialAssets(data,sdk,audio)
  assert.deepEqual(decoded,[])
  for(let n=1;n<=2;n++){
    const ticket=packages.request('room')
    await ticket.ready
    assert.equal(events.filter(e=>e.endsWith('tone.ogg')).length,n)
    assert.deepEqual(decoded,Array(n).fill('tone.ogg'))
    ticket.release();packages.endFrame()
  }
  packages.dispose();audio.dispose()
})

test('a stale image callback after cancellation cannot replace a retry or leave a timer alive',async()=>{
  const {data,sdk,sound,mask,colors}=split()
  const assets=await spatialAssets(data,sdk,sound)
  const original=sdk.createImage
  let late
  sdk.createImage=()=>({set src(_path){late=this.onload}})
  const ticket=assets.packages.request('room')
  await turn()
  ticket.cancel()
  await assert.rejects(ticket.ready,/cancelled/)
  sdk.createImage=original
  const retry=assets.packages.request('room')
  await retry.ready
  const image=assets.image(colors[0],mask)
  assert.deepEqual([...image.rgba8],[255,200,140,79])
  late()
  await turn()
  assert.equal(assets.image(colors[0],mask),image)
  retry.release();assets.packages.dispose()
})

test('browser transport reuses verified bytes for image and font decoders, then revokes every blob URL',async t=>{
  const {data,files,sdk,sound,colors,mask}=split(),read=[],urls=[]
  const originalFetch=globalThis.fetch
  for(const property of ['document','Image','FontFace','fetch']){
    const descriptor=Object.getOwnPropertyDescriptor(globalThis,property)
    t.after(()=>{
      if(descriptor)Object.defineProperty(globalThis,property,descriptor)
      else delete globalThis[property]
    })
  }
  globalThis.document={createElement:()=>sdk.createOffscreenCanvas(),fonts:new Set()}
  globalThis.fetch=async path=>{
    read.push(path)
    return new Response(files.get(path),{status:files.has(path)?200:404})
  }
  globalThis.FontFace=class{
    constructor(family,bytes){assert.equal(new TextDecoder().decode(bytes),'local.ttf')}
    async load(){return this}
  }
  globalThis.Image=class{
    width=1
    height=1
    set src(url){
      urls.push(url)
      originalFetch(url).then(response=>response.text()).then(name=>{
        this.data=name==='mask.png'?[79,79,79,255]:[255,200,140,255]
        this.onload()
      },error=>this.onerror(error))
    }
  }
  const assets=await spatialAssets(data,undefined,sound)
  const ticket=assets.packages.request('room')
  await ticket.ready
  assert.deepEqual(read.sort(),[...files.keys()].sort())
  assert.deepEqual([...assets.image(colors[0],mask).rgba8],[255,200,140,79])
  assert.equal(document.fonts.size,1)
  assert.ok(urls.length)
  for(const url of urls)await assert.rejects(originalFetch(url))
  ticket.release();assets.packages.endFrame()
  assert.equal(document.fonts.size,0)
  assets.packages.dispose()
})

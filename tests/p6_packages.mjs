import test from 'node:test'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const dist=file=>process.env.GDMINI_DIST?pathToFileURL(resolve(process.env.GDMINI_DIST,file)):new URL('../dist/'+file,import.meta.url)
const {PackageManager,PackagedResourceLoader,decodePackageValue}=await import(dist('packages.js'))
const {ResourceNotReady,PackedScene,Texture2D}=await import(dist('resources.js'))
const {Node,SceneTree}=await import(dist('tree.js'))
const {instantiate}=await import(dist('scene.js'))

const turn=()=>new Promise(resolve=>setImmediate(resolve))
function gate(){
  let resolve,reject
  const promise=new Promise((yes,no)=>{resolve=yes;reject=no})
  return {promise,resolve,reject}
}

function fixture(){
  const manifest={version:1,
    packages:{main:{assets:['sky']},room:{assets:['sprite','map','sound']}},
    assets:Object.fromEntries(['sky','sprite','map','sound'].map(k=>[k,{bytes:1,crc32:1,path:k,
      kind:k==='map'?'data':k==='sound'?'audio':'image'}])),
    resources:{room:'room',annex:'room',texture:'room'}}
  const calls=[]
  const host={
    async mount(name){calls.push('mount:'+name)},
    async load(asset,info){calls.push('load:'+asset);if(info.kind==='data')return {id:asset}},
    release(asset){calls.push('release:'+asset)}
  }
  const entries={
    menu:{kind:'PackedScene',create:()=>new Node()},
    texture:{kind:'Texture2D',asset:'sprite',width:1,height:1},
    room:{kind:'PackedScene',dependencies:['texture'],preloads:['texture'],create:()=>new Node()},
    annex:{kind:'PackedScene',dependencies:['texture'],preloads:['texture'],create:()=>new Node()}}
  function setup(){
    const manager=new PackageManager(manifest,host)
    const loader=new PackagedResourceLoader(entries,{uid:'room'},manager)
    return {manager,loader}
  }
  return {manifest,host,calls,entries,setup}
}

function installFixture(n=4){
  const f=fixture(),m=f.manifest
  m.startup=[]
  for(let i=1;i<=n;i++){
    const name='gmboot'+i,key=i===1?'sky':'a'+i
    m.startup.push(name)
    if(i>1)m.packages.main.assets.push(key)
    m.assets[key]={...m.assets.sky,path:'packs/'+name+'/assets/'+key+'.png'}
  }
  return f
}

test('startup packs mount three at a time, retry atomically and ignore previous callbacks',async()=>{
  const {setup,calls,host}=installFixture()
  const {manager,loader}=setup(),block=gate(),late=gate()
  host.mount=async name=>{
    calls.push('mount:'+name)
    if(name==='gmboot1')return block.promise
    return late.promise
  }
  const failed=manager.start()
  await turn()
  assert.deepEqual(calls,['mount:gmboot1','mount:gmboot2','mount:gmboot3'])
  assert.throws(()=>loader.load('menu'),ResourceNotReady)
  block.reject(Error('startup offline'))
  await assert.rejects(failed,/startup offline/)
  assert.equal(manager.ready(),false)
  const success=gate()
  calls.length=0
  host.mount=async name=>{calls.push('mount:'+name);if(name==='gmboot4')return success.promise}
  const next=Promise.all([manager.start(),manager.start()])
  late.resolve()
  await turn()
  assert.deepEqual(calls,['mount:gmboot1','mount:gmboot2','mount:gmboot3','mount:gmboot4'])
  assert.equal(manager.ready(),false)
  success.resolve()
  await next
  assert.deepEqual(calls.slice(4).sort(),['load:a2','load:a3','load:a4','load:sky'])
  assert.equal(manager.ready(),true)
  assert.equal(manager.ready('room'),false)
  assert.ok(loader.load('menu') instanceof PackedScene)
})

test('startup groups and paths must cover each other exactly',()=>{
  for(const mutate of [
    m=>{m.startup=['gmboot2']},m=>m.startup.push('gmboot5'),
    m=>m.startup.push('gmboot1'),m=>{m.startup='gmboot1'},
    m=>{m.packages.gmboot1={assets:[]}},
    m=>{m.assets.sky.path='packs/gmboot1/assets'},
    m=>{m.assets.sprite.path='packs/gmboot2/assets/sprite.png'},
    m=>{m.assets.sky.path='packs/room/assets/sky.png'},
    m=>{m.assets.sky.path='packs/gmboot1/../sky.png'}
  ]){
    const f=installFixture()
    mutate(f.manifest)
    assert.throws(()=>f.setup(),/startup|package asset/)
  }
})

test('startup failure is visible and retryable; main never waits for a later room',async()=>{
  const {setup,calls,host}=fixture()
  const {manager,loader}=setup()
  const old=host.load
  host.load=async()=>{throw Error('main offline')}
  await assert.rejects(manager.start(),/main offline/)
  assert.equal(manager.ready(),false)
  assert.equal(manager.snapshot().main.phase,'failed')
  assert.throws(()=>loader.load('menu'),ResourceNotReady)
  host.load=old
  await Promise.all([manager.start(),manager.start()])
  assert.equal(manager.ready(),true)
  assert.equal(manager.ready('room'),false)
  assert.ok(loader.load('menu') instanceof PackedScene)
  assert.deepEqual(calls.filter(s=>!s.startsWith('release:')),['load:sky'])
  assert.throws(()=>loader.scene('room'),ResourceNotReady)
  assert.throws(()=>manager.data('map'),ResourceNotReady)
})

test('mount success does not imply decoded readiness; named aliases share one request',async()=>{
  const {setup,calls,host}=fixture()
  const {manager,loader}=setup()
  await manager.start()
  const block=gate(), load=host.load
  host.load=async(k,...args)=>k==='sound'?block.promise:load(k,...args)
  assert.equal(loader.load_threaded_get_status('room'),0)
  assert.equal(loader.load_threaded_request('room','PackedScene'),0)
  assert.equal(loader.load_threaded_request('uid'),0)
  await turn()
  const progress=[]
  assert.equal(loader.load_threaded_get_status('uid',progress),1)
  assert.ok(progress[0]<1)
  assert.equal(manager.ready('room'),false)
  assert.throws(()=>loader.load_threaded_get('room'),ResourceNotReady)
  assert.throws(()=>manager.data('map'),ResourceNotReady)
  assert.equal(loader.has_cached('room'),false)
  assert.deepEqual(calls.filter(s=>s==='mount:room'),['mount:room'])
  block.resolve()
  await turn()
  assert.equal(loader.load_threaded_get_status('room',progress),3)
  assert.deepEqual(progress,[1])
  const scene=loader.load_threaded_get('uid')
  assert.ok(scene instanceof PackedScene)
  assert.equal(loader.load_threaded_get_status('room'),3)
  assert.equal(loader.load_threaded_get('room'),scene)
  assert.equal(loader.load_threaded_get_status('room'),0)
  assert.deepEqual(manager.data('map'),{id:'map'})
  loader.release('room')
  manager.endFrame()
  assert.equal(manager.ready('room'),true)
  loader.release('uid')
  manager.endFrame()
  assert.equal(manager.ready('room'),false)
  assert.throws(()=>loader.load('room'),ResourceNotReady)
  assert.throws(()=>scene.instantiate(),ResourceNotReady)
})

test('failed decode rolls back staged bytes, keeps the menu, and retries from scratch',async()=>{
  const {setup,calls,host}=fixture()
  const {manager,loader}=setup()
  await manager.start()
  const menu=loader.load('menu'), old=host.load
  host.load=async(k,...args)=>{if(k==='sound')throw Error('damaged WAV');return old(k,...args)}
  loader.load_threaded_request('room')
  await turn()
  assert.equal(loader.load_threaded_get_status('room'),2)
  assert.equal(loader.load('menu'),menu)
  assert.equal(manager.ready('room'),false)
  assert.throws(()=>manager.data('map'),ResourceNotReady)
  assert.match(manager.snapshot().room.error,/damaged WAV/)
  assert.ok(calls.includes('release:sprite'))
  host.load=old
  loader.load_threaded_request('room')
  await turn()
  assert.equal(loader.load_threaded_get_status('room'),3)
  assert.equal(calls.filter(s=>s==='load:sprite').length,2)
  assert.ok(loader.load_threaded_get('room') instanceof PackedScene)
})

test('a cancelled waiter does not cancel a peer; stale delivery cannot publish over a retry',async()=>{
  const {setup,calls,host}=fixture()
  const old=host.load, slow=gate()
  host.load=async(k,...args)=>k==='map'?slow.promise:old(k,...args)
  const {manager}=setup()
  const first=manager.request('room'), second=manager.request('room')
  await turn()
  first.cancel()
  await assert.rejects(first.ready,/cancelled/)
  assert.equal(manager.snapshot().room.users,1)
  assert.ok(!calls.includes('release:sprite'))
  second.cancel()
  await assert.rejects(second.ready,/cancelled/)
  assert.equal(manager.snapshot().room.users,0)
  host.load=old
  const next=manager.request('room')
  await next.ready
  const before=[...calls]
  slow.resolve({id:'stale'})
  await turn()
  assert.deepEqual(manager.data('map'),{id:'map'})
  assert.deepEqual(calls,before)
  next.release()
  manager.endFrame()
  assert.equal(manager.ready('room'),false)
})

test('active and detached scenes hold a shared package until disposal and final presentation',async()=>{
  const {setup,calls}=fixture()
  const {manager,loader}=setup()
  await manager.start()
  const tree=new SceneTree(), stage=new Node()
  tree.mount(stage)
  for(let n=0;n<5;n++){
    const [first,second]=await Promise.all([loader.preload('room'),loader.preload('annex')])
    const a=first.instantiate(), b=second.instantiate()
    stage.add_child(a);stage.add_child(b)
    a.queue_free()
    tree.process(0)
    stage.remove_child(b)
    manager.lowMemory();manager.endFrame()
    assert.equal(manager.ready('room'),true)
    assert.deepEqual(manager.data('map'),{id:'map'})
    stage.add_child(b)
    b.queue_free()
    tree.process(0)
    manager.lowMemory()
    assert.equal(manager.ready('room'),true)
    manager.endFrame()
    assert.equal(manager.ready('room'),false)
    assert.equal(loader.has_cached('texture'),false)
    assert.equal(manager.snapshot().room.users,0)
    assert.equal(calls.filter(s=>s==='release:sprite').length,n+1)
  }
  assert.ok(!calls.includes('release:sky'))
  manager.dispose()
  assert.equal(calls.filter(s=>s==='release:sky').length,1)
})

test('reclaim prefetch first, honoring package dependencies and the main package',async()=>{
  const {setup,calls,manifest}=fixture()
  manifest.packages.bonus={assets:[],dependencies:['room']}
  const {manager}=setup()
  const first=manager.prefetch('bonus'), peer=manager.request('room')
  await Promise.all([first.ready,peer.ready])
  assert.ok(calls.indexOf('mount:bonus')>calls.indexOf('load:sound'))
  manager.lowMemory();manager.endFrame()
  assert.equal(manager.ready('bonus'),false)
  assert.equal(manager.ready('room'),true)
  peer.release();manager.endFrame()
  assert.equal(manager.ready('room'),false)
  assert.equal(manager.ready('main'),true)
  manifest.packages.room.dependencies=['bonus']
  assert.throws(setup,/cycle/i)
  manifest.packages.room.dependencies=['missing']
  assert.throws(setup,/missing/)
  manifest.packages.room.dependencies=[]
  manifest.packages.room.assets.push('sky')
  assert.throws(setup,/sky/)
})

test('cold failure, warm acquisition, pressure during prefetch and repeated eviction leave no live payloads',async()=>{
  const {setup,host,calls}=fixture()
  const {manager,loader}=setup()
  const mounted=host.mount, load=host.load, live=new Set()
  host.mount=async()=>{throw Error('offline')}
  await assert.rejects(manager.prefetch('room').ready,/offline/)
  assert.equal(manager.snapshot().room.users,0)
  host.mount=mounted
  host.load=async(key,...args)=>{
    assert.ok(!live.has(key),'duplicate live payload '+key)
    live.add(key)
    return load(key,...args)
  }
  host.release=key=>live.delete(key)
  // A warm foreground request protects a speculative load during pressure.
  const warm=manager.prefetch('room')
  await warm.ready
  const held=manager.request('room')
  manager.lowMemory()
  await held.ready
  manager.endFrame()
  assert.equal(calls.filter(s=>s==='mount:room').length,1)
  assert.deepEqual([...live].sort(),['map','sound','sprite'])
  held.release();manager.endFrame()
  const late=gate()
  host.mount=()=>late.promise
  const speculative=manager.prefetch('room')
  await turn()
  manager.lowMemory()
  await assert.rejects(speculative.ready,/cancelled/)
  host.mount=mounted
  late.resolve()
  await turn()
  assert.equal(live.size,0)
  for(let n=0;n<100;n++){
    const scene=await loader.preload('room')
    assert.equal(live.size,3)
    assert.equal(scene,loader.scene('room'))
    loader.release('room')
    manager.endFrame()
    assert.equal(manager.snapshot().room.users,0)
    assert.equal(live.size,0)
    assert.equal(loader.has_cached('texture'),false)
    assert.throws(()=>manager.data('map'),ResourceNotReady)
  }
  assert.equal(calls.filter(s=>s==='load:sky').length,1)
  assert.equal(calls.filter(s=>s==='mount:room').length,101)
  manager.dispose()
})

test('first real consumer adopts prefetch leases; cancelling a foreground attempt keeps speculative work alive',async()=>{
  const {setup,calls}=fixture()
  const {manager}=setup()
  const a=manager.prefetch('room'), b=manager.prefetch('room')
  const abort=manager.request('room')
  abort.cancel()
  await assert.rejects(abort.ready,/cancelled/)
  await Promise.all([a.ready,b.ready])
  assert.equal(manager.snapshot().room.users,2)
  const foreground=manager.request('room')
  await foreground.ready
  assert.equal(manager.snapshot().room.users,1)
  assert.equal(calls.filter(s=>s==='mount:room').length,1)
  foreground.release()
  manager.endFrame()
  assert.equal(manager.ready('room'),false)
  const cold=manager.request('room'), later=manager.prefetch('room')
  await Promise.all([cold.ready,later.ready])
  assert.equal(manager.snapshot().room.users,1)
  cold.release();manager.endFrame()
  assert.equal(manager.ready('room'),false)
})

for(const mode of ['detached','reparented'])test('an authored '+mode+' child outliving its root retains the package',async()=>{
  const {setup,entries,calls}=fixture()
  entries.room.create=()=>{
    const root=new Node(),branch=new Node(),leaf=new Node()
    root.name='Room';branch.name='Branch';leaf.name='Leaf'
    branch.add_child(leaf);root.add_child(branch)
    return root
  }
  const {manager,loader}=setup(),tree=new SceneTree(),stage=new Node()
  tree.mount(stage)
  const room=(await loader.preload('room')).instantiate()
  stage.add_child(room)
  const branch=room.get_node('Branch'),leaf=branch.get_node('Leaf')
  branch.remove_child(leaf)
  if(mode==='reparented')stage.add_child(leaf)
  room.queue_free();tree.process(0)
  manager.lowMemory();manager.endFrame()
  assert.equal(manager.snapshot().room.users,1)
  assert.equal(manager.ready('room'),true)
  assert.deepEqual(manager.data('map'),{id:'map'})
  if(mode==='detached')stage.add_child(leaf)
  leaf.queue_free();tree.process(0);manager.endFrame()
  assert.equal(manager.snapshot().room.users,0)
  assert.equal(manager.ready('room'),false)
  assert.equal(calls.filter(s=>s==='release:sprite').length,1)
})

test('cloned subtrees hold each contributing package through reparent, nested duplication and final free',async()=>{
  const {setup,entries,calls,manifest}=fixture()
  manifest.packages.extra={assets:['icon']}
  manifest.assets.icon={path:'icon',bytes:1,crc32:1,kind:'image'}
  manifest.resources.badge='extra'
  const templates={native:{Node:['process_priority']},scenes:{}}
  const make=(name,child)=>()=>instantiate({
    nodes:[{name,type:'Node',path:'.',props:[]},
      {name:child,type:'Node',path:'./'+child,props:[],owner:'.'}],
    connections:[]
  },{Node},{},templates)
  entries.room.create=make('Room','Menu')
  entries.badge={kind:'PackedScene',create:make('Badge','Icon')}
  const {manager,loader}=setup(),tree=new SceneTree(),stage=new Node()
  tree.mount(stage)
  const room=(await loader.preload('room')).instantiate()
  const badge=(await loader.preload('badge')).instantiate()
  stage.add_child(room);stage.add_child(badge)
  const menu=room.get_child(0),icon=badge.get_child(0)
  icon.reparent(menu)
  const invalid=new Node()
  menu.add_child(invalid)
  assert.throws(()=>menu.duplicate(7),/NODE_DUPLICATE_TEMPLATE/)
  assert.equal(manager.snapshot().room.users,1)
  assert.equal(manager.snapshot().extra.users,1)
  invalid.queue_free();tree.process(0)
  const copy=menu.duplicate(7),last=copy.duplicate(7)
  copy.name='Copy';last.name='Last'
  stage.add_child(copy);stage.add_child(last)
  assert.equal(manager.snapshot().room.users,3)
  assert.equal(manager.snapshot().extra.users,3)
  room.queue_free();badge.queue_free();copy.queue_free();tree.process(0)
  manager.lowMemory();manager.endFrame()
  assert.equal(manager.snapshot().room.users,1)
  assert.equal(manager.snapshot().extra.users,1)
  const moved=last.get_child(0)
  moved.reparent(stage)
  last.queue_free();tree.process(0);manager.endFrame()
  assert.equal(manager.ready('room'),false)
  assert.equal(manager.ready('extra'),true)
  moved.queue_free();tree.process(0);manager.endFrame()
  assert.equal(manager.ready('extra'),false)
  assert.equal(calls.filter(s=>s==='release:sprite').length,1)
  assert.equal(calls.filter(s=>s==='release:icon').length,1)
})

test('disposing invalidates unread threaded results, external leases and active scene instances',async()=>{
  const {setup,calls}=fixture()
  const {manager,loader}=setup()
  const ticket=manager.request('room')
  await ticket.ready
  const lease=manager.retain('room')
  const scene=await loader.preload('room')
  const held=await loader.preload('texture')
  const node=scene.instantiate()
  loader.load_threaded_request('annex')
  await turn()
  assert.equal(loader.load_threaded_get_status('annex'),3)
  assert.ok(held&&node)
  manager.dispose();manager.dispose()
  assert.equal(loader.load_threaded_get_status('annex'),0)
  assert.equal(loader.load_threaded_get('annex'),null)
  assert.equal(loader.has_cached('texture'),false)
  assert.throws(()=>loader.load('texture'),ResourceNotReady)
  assert.throws(()=>scene.instantiate(),ResourceNotReady)
  assert.throws(()=>manager.request('room'),/disposed/)
  assert.throws(()=>manager.data('map'),ResourceNotReady)
  for(const group of Object.values(manager.snapshot()))assert.equal(group.users,0)
  lease();ticket.release();loader.release('texture')
  const tree=new SceneTree(),stage=new Node()
  tree.mount(stage);stage.add_child(node);node.queue_free();tree.process(0);manager.endFrame()
  for(const group of Object.values(manager.snapshot()))assert.equal(group.users,0)
  assert.deepEqual(calls.filter(s=>s.startsWith('release:')).sort(),
    ['release:map','release:sky','release:sound','release:sprite'])
})

test('dispose settles even an uncooperative host without publishing its late result',async()=>{
  for(const blocked of ['sky','sprite']){
    const {setup,host}=fixture()
    const block=gate(),load=host.load
    host.load=async(key,...args)=>key===blocked?block.promise:load(key,...args)
    const {manager,loader}=setup()
    let outcome
    const ready=blocked==='sky'?manager.start():manager.request('room').ready
    ready.then(()=>{outcome='ready'},error=>{outcome=String(error)})
    loader.load_threaded_request('room')
    await turn()
    manager.dispose()
    await turn()
    assert.match(outcome??'pending',/cancelled|disposed/)
    assert.equal(loader.load_threaded_get_status('room'),0)
    block.resolve()
    await turn()
    for(const group of Object.values(manager.snapshot())){
      assert.equal(group.users,0)
      assert.equal(group.loaded,0)
      assert.equal(group.phase,'idle')
    }
  }
})

test('one broken release, abort listener or eviction callback cannot strand other files',async()=>{
  const {setup,host,calls}=fixture(),{manager,loader}=setup()
  const release=host.release
  host.release=(key,...args)=>{
    release(key,...args)
    if(key==='sprite')throw Error('broken release')
  }
  const evicted=[]
  manager.onEvict(()=>{throw Error('bad listener')})
  manager.onEvict(name=>evicted.push(name))
  const resource=await loader.preload('texture')
  loader.release('texture');manager.endFrame()
  assert.deepEqual(evicted,['room'])
  assert.throws(()=>manager.data('map'),ResourceNotReady)
  assert.match(manager.snapshot().room.error,/broken release/)
  assert.match(manager.snapshot().room.error,/bad listener/)
  assert.ok(calls.includes('release:sound'))
  assert.notEqual(resource,await loader.preload('texture'))
  loader.release('texture');manager.endFrame()
  host.load=async(key,asset,signal)=>{
    if(key==='sprite')signal.onAbort(()=>{throw Error('bad abort')})
    if(key==='map')throw Error('corrupt map')
  }
  await assert.rejects(manager.request('room').ready,/corrupt map/)
  const group=manager.snapshot().room
  assert.equal(group.phase,'failed')
  for(const match of [/bad abort/,/broken release/,/corrupt map/])assert.match(group.error,match)
  assert.equal(group.users,0)
  assert.equal(calls.filter(s=>s==='release:sound').length,3)
  manager.dispose()
})

test('a failed scene preload cannot bypass the resource factory on same-package retry',async()=>{
  const {setup,entries}=fixture()
  let attempt=0
  entries.texture.create=()=>{
    if(!attempt++)throw Error('invalid gradient data')
    return new Texture2D('texture','sprite',1,1)
  }
  const {manager,loader}=setup()
  const owner=manager.request('room')
  await owner.ready
  await assert.rejects(loader.preload('room'),/invalid gradient data/)
  assert.equal(loader.has_cached('room'),false)
  assert.equal(loader.has_cached('texture'),false)
  const scene=await loader.preload('room')
  assert.ok(scene instanceof PackedScene)
  assert.equal(attempt,2)
  assert.equal(loader.has_cached('texture'),true)
  const texture=loader.load('texture')
  assert.equal(loader.load('texture'),texture)
  loader.release('room');owner.release();manager.endFrame()
  assert.equal(manager.snapshot().room.users,0)
})

test('a custom texture factory must match the declaration and reject recursion before entering JS stack overflow',async()=>{
  for(const mode of ['kind','path','cycle']){
    const {setup,entries}=fixture()
    entries.texture.create=()=>mode==='cycle'?loader.load('texture'):
      mode==='kind'?new PackedScene('texture'):new Texture2D('wrong','sprite',1,1)
    const {manager,loader}=setup()
    await assert.rejects(loader.preload('texture'),mode==='cycle'?/cycle at texture/:/factory texture/)
    assert.equal(loader.has_cached('texture'),false)
    assert.equal(manager.snapshot().room.users,0)
  }
})

test('a warm request cannot report success after a synchronous dispose',async()=>{
  const {setup}=fixture(),{manager}=setup()
  await manager.prefetch('room').ready
  const warm=manager.request('room')
  manager.dispose()
  await assert.rejects(warm.ready,/disposed|cancelled/)
  warm.release()
  assert.equal(manager.snapshot().room.users,0)
})

test('malformed or duplicate physical payloads are rejected before any host callbacks',()=>{
  for(const patch of [{bytes:-1},{bytes:1.5},{crc32:-1},{crc32:2**32},{path:'SKY'},{path:'../bad'},{path:'https://example.com'}]){
    const {setup,calls,manifest}=fixture()
    Object.assign(manifest.assets.sprite,patch)
    assert.throws(setup,/asset sprite/)
    assert.equal(calls.length,0)
  }
})

test('external resource tables reconstruct isolated arrays and typed dictionary keys without evaluating data',()=>{
  const table=[1,[1,'__proto__','safe',true,'bool',1,'number','1','string','nested',[0,null,[1,'k','v']]]]
  const first=decodePackageValue(table,0),second=decodePackageValue(table,0)
  assert.deepEqual([...first.keys()],['__proto__',true,1,'1','nested'])
  assert.equal(first.get('__proto__'),'safe')
  assert.equal(first.get(true),'bool')
  assert.equal(first.get(1),'number')
  assert.equal(first.get('1'),'string')
  first.get('nested')[1].set('k','modified')
  assert.equal(second.get('nested')[1].get('k'),'v')
  assert.equal(decodePackageValue(table,0).get('nested')[1].get('k'),'v')
  for(const value of [[1,{}],[1,[2,3]],[1,[1,'key']],[1,[1,1,'a',1,'b']],[1,[1,null,2]],
                      [1,[0,Infinity]],[1,Number.MAX_VALUE],[1,undefined],[2,'old'],null]){
    assert.throws(()=>decodePackageValue(value,0))
  }
  // The live script Dictionary accepts structured keys, the package wire format does not.
  for(const key of [[0,1],new Map(),1.25,Number.MAX_SAFE_INTEGER+1])
    assert.throws(()=>decodePackageValue([1,[1,key,2]],0),/Dictionary key/)
  for(const i of [-1,0.5,1])assert.throws(()=>decodePackageValue(table,i))
})

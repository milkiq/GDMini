import test from 'node:test'
import assert from 'node:assert/strict'
import * as gd from '@gdmini/engine2d'

const stage=(create,dependencies=[])=>({kind:'PackedScene',create,dependencies})
const tex=(asset='a.png')=>({kind:'Texture2D',asset,width:24,height:16})
function makeNode(name){
  const n=new gd.Node2D()
  n.name=name
  return n
}

test('aliases and byte deduplication do not conflate resources, instances or games',()=>{
  function library(){
    const catalog={
      'card':stage(()=>{
        const n=new gd.Sprite2D()
        n.texture=io.load('ink')
        n.position=new gd.Vector2(5,7)
        return n
      },['ink']),
      ink:tex(),other:tex()
    }
    const io=new gd.ResourceLoader(catalog,{'uid://card':'card'},undefined,['a.png'])
    return io
  }
  const a=library(),b=library()
  assert(a.exists('uid://card','PackedScene'))
  assert(!a.exists('uid://card','Texture2D'))
  assert(!a.has_cached('card'))
  const p=a.load('uid://card')
  assert.equal(a.load('card'),p)
  assert.notEqual(p,b.load('card'))
  const first=p.instantiate(),second=p.instantiate()
  assert.equal(first.scene_file_path,'card')
  assert.notEqual(first,second)
  assert.equal(first.texture,second.texture)
  assert.notEqual(first.texture,a.load('other'))
  assert.equal(first.texture.asset,a.load('other').asset)
  assert(a.has_cached('uid://card'))
  first.position=new gd.Vector2(100,1)
  assert.equal(second.position.x,5)
  assert.throws(()=>a.load('missing'),/Unknown/)
  assert.throws(()=>a.load('card','',2),/CACHE/)
  assert.throws(()=>p.instantiate(1),/edit/)
})

test('lazy dependencies coalesce across callers, reject early access and retry failed reads',async()=>{
  const calls=[]
  let online=false
  const lib=new gd.ResourceLoader({
    main:stage(()=>new gd.Node()),next:stage(()=>new gd.Node(),['icon','mirror','script']),
    script:{kind:'GDScript',dependencies:['next','main']},icon:tex(),mirror:tex()
  },{alias:'next'},async name=>{calls.push(name);if(!online)throw Error('offline')})
  assert.equal(calls.length,0)
  assert.throws(()=>lib.load('next'),gd.ResourceNotReady)
  assert(!lib.has_cached('alias'))
  const results=await Promise.allSettled([lib.preload('next'),lib.preload('alias')])
  assert(results.every(x=>x.status==='rejected'&&x.reason.message==='offline'))
  assert.deepEqual(calls,['a.png'])
  online=true
  const [x,y]=await Promise.all([lib.preload('next'),lib.preload('alias')])
  assert.equal(x,y)
  assert.equal(lib.load('next'),y)
  assert.deepEqual(calls,['a.png','a.png'])
  assert.throws(()=>new gd.ResourceLoader({k:stage(()=>new gd.Node(),['bad'])}),/dependency/)
  assert.throws(()=>new gd.ResourceLoader({k:tex()},{k:'k'}),/alias/)
})

test('autoload order, detachment and commit use the same tree and release the previous scene',()=>{
  const log=[]
  class Level extends gd.Node{
    _ready(){log.push('ready '+this.name)}
    _exit_tree(){log.push('exit '+this.name)}
  }
  const make=name=>()=>{const n=new Level();n.name=name;return n}
  const loader=new gd.ResourceLoader({first:stage(make('First')),second:stage(make('Second'))})
  const tree=new gd.ProjectTree(loader)
  const stageRoot=tree.prepare('first',[{name:'Service',singleton:true,create:make('Original')},
      {name:'Local',singleton:false,create:make('Other')}])
  tree.scene_changed.connect(()=>log.push('changed '+tree.current_scene.name))
  tree.mount(stageRoot)
  const original=tree.current_scene
  const service=tree.singleton('Service')
  assert.equal(original.get_node('/root/Service'),service)
  assert.throws(()=>tree.singleton('Local'),/singleton/)
  assert.equal(tree.change_scene_to_file('missing'),19)
  assert.equal(tree.current_scene,original)
  assert.equal(tree.change_scene_to_file('second'),0)
  assert(!original.is_inside_tree())
  assert.equal(tree.current_scene,null)
  assert(gd.is_instance_valid(original))
  tree.physicsStep()
  assert.equal(tree.current_scene,null)
  tree.process(1/60)
  assert(!gd.is_instance_valid(original))
  assert.equal(tree.current_scene.name,'Second')
  assert.equal(tree.singleton('Service'),service)
  assert.deepEqual(log,['ready Service','ready Local','ready First','exit First','ready Second','changed Second'])
})

test('failed synchronous scene request preserves the old scene and can be retried after preload',async()=>{
  const io=new gd.ResourceLoader({start:stage(()=>makeNode('Start')),late:stage(()=>makeNode('Late'),['ink']),ink:tex()}, {},async()=>{})
  const t=new gd.ProjectTree(io)
  t.mount(t.prepare('start'))
  const old=t.current_scene
  assert.throws(()=>t.change_scene_to_file('late'),gd.ResourceNotReady)
  assert.equal(t.current_scene,old)
  await io.preload('late')
  t.change_scene_to_file('late')
  t.process(0.01)
  assert.equal(t.current_scene.name,'Late')
})

test('only the last pending change becomes current and changes from ready wait a cycle',()=>{
  let dropped
  const live=[]
  class Jump extends gd.Node{
    _ready(){live.push(this.name);if(this.name==='B')this.get_tree().change_scene_to_file('C')}
  }
  const make=name=>()=>{const n=new Jump();n.name=name;return n}
  const lib=new gd.ResourceLoader({A:stage(make('A')),B:stage(make('B')),C:stage(make('C')),
    skipped:stage(()=>dropped=make('D')())})
  const t=new gd.ProjectTree(lib)
  t.mount(t.prepare('A'))
  t.change_scene_to_file('skipped')
  t.change_scene_to_file('B')
  t.process(1/60)
  assert.equal(t.current_scene,null)
  assert(!gd.is_instance_valid(dropped))
  t.process(1/60)
  assert.deepEqual(live,['A','B','C'])
  const c=t.current_scene
  t.reload_current_scene()
  t.process(1/60)
  assert.notEqual(t.current_scene,c)
  assert.deepEqual(live,['A','B','C','C'])
  t.current_scene.queue_free();t.physicsStep()
  assert.equal(t.current_scene,null)
})

test('per-game actions keep independent physics and render edges and combine physical sources',()=>{
  const map=new gd.InputMap({left:{events:[{kind:'key',logical:65}]},
    right:{events:[{kind:'key',physical:68},{kind:'mouse',button:1}]}})
  const input=new gd.ActionState(map),other=new gd.ActionState(map)
  const tree=new gd.SceneTree(60,{input})
  const ticks=[]
  tree.physics_frame.connect(()=>ticks.push([input.is_action_pressed('right'),input.is_action_just_pressed('right'),input.is_action_just_released('right')]))
  const draws=[]
  tree.process_frame.connect(()=>draws.push(input.is_action_just_pressed('right')))
  input.key(68,88,true)
  input.button(1,true)
  tree.physicsStep();tree.physicsStep();tree.process(1/30)
  assert.equal(input.get_axis('left','right'),1)
  input.key(68,88,false)
  tree.physicsStep();tree.process(1/60)
  input.button(1,false)
  tree.physicsStep()
  assert.deepEqual(ticks,[[true,true,false],[true,false,false],[true,false,false],[false,false,true]])
  assert.deepEqual(draws,[true,false])
  input.action_press('left',.375)
  assert.equal(input.get_axis('left','right'),-.375)
  assert(!other.is_action_pressed('left'))
  input.action_release('left')
  input.reset()
  assert.equal(input.get_axis('left','right'),0)
  assert.throws(()=>input.action_press('missing'),/Unknown action/)
})

test('preload, serialized and late load edges do not change logical cache semantics',async()=>{
  const graph={
    entry:{...stage(()=>makeNode('A'),['code','later']),preloads:['code']},
    code:{kind:'GDScript',preloads:['const','parent']},
    parent:{kind:'GDScript',preloads:['icon']},
    const:{...stage(()=>makeNode('Prefab')),preloads:['entry']},
    icon:tex(),later:stage(()=>makeNode('B'),['icon'])
  }
  const io=new gd.ResourceLoader(graph,{},async()=>{})
  assert.throws(()=>io.load('entry'),gd.ResourceNotReady)
  for(const key of Object.keys(graph))assert.equal(io.has_cached(key),false)
  await io.preload('entry')
  for(const key of ['entry','const','icon'])assert(io.has_cached(key))
  assert(!io.has_cached('later'))
  assert.equal(io.scene('later').instantiate().name,'B')
  assert(io.has_cached('later'))
})

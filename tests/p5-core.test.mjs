import test from 'node:test'
import assert from 'node:assert/strict'
import {Canvas2DRenderer,ResourceLoader,Resource,Vector2,ViewportMapping,Color,Node2D,Game,arrayAt} from '@gdmini/engine2d'

test('typed array index is signed, checked and never converted to a JS property',()=>{
  const path=[new Vector2(4,8),new Vector2(12,8)]
  assert.equal(arrayAt(path,0),path[0])
  assert.equal(arrayAt(path,-1),path[1])
  assert.equal(arrayAt(path,-2),path[0])
  for(const bad of [2,-3,0.25,'0','length',null,Infinity,NaN]){
    assert.throws(()=>arrayAt(path,bad),RangeError)
  }
  assert.throws(()=>arrayAt([],0),RangeError)
})

test('factory resources have per-game identities, preload dependencies, hint checks and cycle detection',async()=>{
  class Sheet extends Resource {
    constructor(path,image){super(path);this.image=image}
  }
  const make=(loads)=>{
    const loader=new ResourceLoader({
      scene:{kind:'PackedScene',create:()=>new Node2D(),preloads:['frame'],dependencies:['frame']},
      frame:{kind:'Resource',type:'Sheet',bases:['Texture2D'],dependencies:['png'],preloads:['png'],
             create:()=>new Sheet('frame',loader.load('png'))},
      png:{kind:'Texture2D',asset:'a',width:32,height:8}
    },{alias:'frame'},async key=>loads.push(key))
    return loader
  }
  const loads=[],r=make(loads),r2=make(loads)
  assert.equal(r.exists('alias','Texture2D'),true)
  assert.equal(r.exists('alias','Sheet'),true)
  assert.throws(()=>r.load('alias','Animation'),/Unexpected resource/)
  assert.throws(()=>r.scene('scene'),/preload/)
  await Promise.all([r.preload('scene'),r.preload('frame')])
  assert.deepEqual(loads,['a'])
  assert.ok(r.has_cached('frame'))
  assert.equal(r.load('frame'),r.load('alias','Texture2D'))
  assert.equal(r.load('frame').image,r.load('png'))
  assert.notEqual(r.load('frame'),await r2.preload('frame'))
  const bad=new ResourceLoader({loop:{kind:'Resource',type:'Sheet',create:()=>bad.load('loop')}})
  assert.throws(()=>bad.load('loop'),/cycle/)
  assert.equal(bad.has_cached('loop'),false)
  assert.throws(()=>new ResourceLoader({a:{kind:'Resource',type:'Sheet'}}),/factory/)
})

test('atlas crops and destination sizes do not leak across draws, flips use the destination',()=>{
  const calls=[],transforms=[]
  const ctx={save(){},restore(){},setTransform(){},transform(...args){transforms.push(args)},
    beginPath(){},rect(){},clip(){},fillRect(){},drawImage(...args){calls.push(args)}}
  const r=new Canvas2DRenderer(ctx,k=>k,[0,0,0,1])
  const texture={asset:'atlas',width:8,height:4,source:[9,2,8,4]}
  const item={kind:'image',texture,offset:new Vector2(2,1),size:new Vector2(24,8),
    transform:[1,0,0,1,0,0],flipH:true,flipV:true,sampling:'nearest'}
  r.present(new ViewportMapping(100,100,100,100),[item,{...item,size:new Vector2(0,10)},
    {...item,size:undefined,texture:{asset:'plain',width:8,height:4},flipH:false,flipV:false}])
  assert.deepEqual(calls,[['atlas',9,2,8,4,2,1,24,8],['plain',2,1]])
  assert.deepEqual(transforms[1],[-1,0,0,-1,28,10])
})

test('a leaf tint combines with ancestor modulation without losing alpha or per-command filtering',()=>{
  class Command extends Node2D {
    drawCommands(transform,out){out.push({kind:'image',transform,texture:{asset:'x',width:1,height:1},
      offset:new Vector2(),sampling:'nearest',tint:new Color(1,.5,.25,.5)})}
  }
  const node=new Command();node.modulate=new Color(.5,1,.5,.5)
  const [c]=new Game(node).frame(0)
  assert.equal(c.sampling,'nearest')
  assert.deepEqual(c.tint,new Color(.5,.5,.125,.25))
})

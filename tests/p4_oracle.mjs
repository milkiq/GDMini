// Differential tests of the public TS/JS library against a native, separate process.
// Frame numbers below refer only to individual controlled physics steps.
import {Area2D,CollisionShape2D,RectangleShape2D,Node2D,Vector2,SceneTree,
        ActionState,InputMap,RandomStream} from '@gdmini/engine2d'
import {readFileSync} from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const root=process.argv[2]
const read=name=>readFileSync(path.join(root,name))
const json=name=>JSON.parse(read(name+'.json'))
const plan=json('probe'),native=json('contacts'),axis=json('analog'),binary=read('numbers.bin')
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')

const n=plan.seeds.length*plan.draws
assert.equal(binary.length,n*4)
let offset=0
for(const seed of plan.seeds){
  const stream=new RandomStream(Number(seed))
  for(let i=0;i<plan.draws;i++){
    assert.equal(stream.randf(),binary.readFloatLE(offset),seed+' draw '+i)
    offset+=4
  }
}

const bindings={}
plan.thresholds.forEach((deadzone,j)=>{
  for(const direction of [-1,1])bindings[j+':'+direction]={deadzone,events:[{device:0,kind:'axis',axis:1,direction}]}
})
const input=new ActionState(new InputMap(bindings))
let checked=0
for(const amount of plan.amounts){
  input.joyMotion(0,1,amount)
  for(const name of Object.keys(bindings)){
    const [pressed,strength]=axis[checked++]
    assert.deepEqual([input.is_action_pressed(name),input.get_action_strength(name)],[pressed,Math.fround(strength)],name+' input '+amount)
  }
}
assert.equal(checked,axis.length)

function area(v,parent){
  const a=new Area2D(),shape=new CollisionShape2D()
  a.position=new Vector2(v[0],v[1])
  a.rotation=v[2]
  a.scale=new Vector2(v[3],v[4])
  shape.shape=new RectangleShape2D(new Vector2(v[5],v[6]))
  shape.position=new Vector2(v[7],v[8])
  a.add_child(shape)
  parent.add_child(a)
  return a
}
const tree=new SceneTree(),world=new Node2D()
const changes=[],shots=[]
let step=0
const pairs=plan.cases.map(([left,right,mask,layer],i)=>{
  const owner=new Node2D()
  owner.position=new Vector2((i%16)*256,Math.floor(i/16)*256)
  const gate=area(left,owner),peer=area(right,owner)
  gate.collision_layer=1;gate.collision_mask=mask
  peer.collision_layer=layer;peer.collision_mask=0
  gate.area_entered.connect(other=>changes.push([step,i,1,peer===other]))
  gate.area_exited.connect(other=>changes.push([step,i,-1,peer===other]))
  world.add_child(owner)
  return {gate,peer,start:peer.position}
})
tree.mount(world)
tree.physics_frame.connect(()=>{
  const seen=[]
  for(const [i,p] of pairs.entries())if(p.gate.overlaps_area(p.peer))seen.push(i)
  shots.push(seen)
  if(step===plan.shifts.length)return
  const [x,y]=plan.shifts[step++]
  for(const {peer,start} of pairs)peer.position=new Vector2(start.x+x,start.y+y)
})
for(let i=0;i<=plan.shifts.length;i++)tree.physicsStep()
assert.equal(shots.length,native.shots.length)
for(const [i,s] of shots.entries()){
  const expected=native.shots[i]
  const different=[...s.filter(k=>!expected.includes(k)),...expected.filter(k=>!s.includes(k))]
  if(different.length)throw Error(JSON.stringify({step:i,different,first:plan.cases[different[0]]}))
}
// Event order between unrelated objects is not specified.
const byPair=(a,b)=>a[1]-b[1]||a[0]-b[0]
assert.deepEqual(changes.sort(byPair),native.changes.sort(byPair))
assert(changes.every(row=>row[3])&&changes.length>100)
assert(shots.at(-1).length===0&&shots[0].length===0)
console.log(JSON.stringify({passed:true,seeds:plan.seeds,randomSamples:n,randomBytesSha256:hash(binary),
  strengthChecks:checked,analogSha256:hash(read('analog.json')),pairs:pairs.length,
  shifts:plan.shifts.length,overlapChecks:shots.length*pairs.length,edges:changes.length,
  transitionsSha256:hash(JSON.stringify([shots,changes])),counts:shots.map(v=>v.length)}))

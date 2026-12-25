// Consume shipping ESM exports without access to the SDK, fixtures or compiler.
import assert from 'node:assert/strict'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
const get=name=>import(pathToFileURL(path.join(process.argv[2],name,'payload/game.mjs')).href)
const src=await get('original')
assert.equal(src.config.seed,undefined)
assert.equal(src.assets.length,3)
const left=src.createGame(),right=src.createGame()
const node=(g,p)=>g.tree.root.get_node(p)
const shape=(g,p)=>node(g,p+'/Collision').shape
assert.equal(shape(left,'Left'),shape(left,'Right'))
assert.notEqual(shape(left,'Left'),shape(left,'Ball'))
assert.notEqual(shape(left,'Left'),shape(right,'Left'))
left.tree.input.joyMotion(0,1,-.6)
left.frame(.1);right.frame(.1)
assert(Math.abs(node(right,'Left').position.y-node(left,'Left').position.y-5)<1e-4)
assert.equal(node(right,'Right').position.y,node(left,'Right').position.y)
const fake=node(left,'Right')
fake.name='Ball'
assert.throws(()=>node(left,'Left').area_entered.emit(fake),/Missing script member direction/)
assert.equal('direction' in fake,false)
assert.throws(()=>node(left,'RightWall').area_entered.emit(fake),/Missing script member reset/)
const run=await get('seeded')
assert.equal(run.config.seed,101)
const records=[]
for(let attempt=0;attempt<2;attempt++){
  const game=run.createGame()
  const ball=node(game,'Ball'),events=[]
  for(const s of ['area_entered','area_exited'])ball[s].connect(other=>{
    events.push([game.tree.ticks,s,other.name])
  })
  const values=[]
  for(let i=1;i<=700;i++){
    game.frame(1/60)
    if([146,298,511,656].includes(i))values.push([ball.direction.x,ball.direction.y,ball.position.x])
  }
  assert.deepEqual(events.map(e=>e[2]),['Left','Left','Ceiling','Ceiling','RightWall','RightWall','Left','Left'])
  assert.deepEqual(values[2],[-1,0,318.832763671875])
  assert(values[0][0]>0&&values[0][1]<0&&values[1][1]>0&&values[3][0]!==values[0][0])
  records.push({events,values})
}
assert.deepEqual(records[0],records[1])
const rotor=await get('rotor')
const one=rotor.createGame(),two=rotor.createGame()
for(let i=0;i<4;i++)one.tree.physicsStep()
assert.equal(rotor.entryNode(one.tree.root).get_node('Carrier/Scanner/Spare').shape.size.x,8)
assert.equal(rotor.entryNode(two.tree.root).get_node('Carrier/Scanner/Spare').shape.size.x,80)
const samples=await get('analog')
const a=samples.createGame(),b=samples.createGame()
for(let i=0;i<40;i++){
  a.frame(1/60);b.frame(1/60)
  assert.equal(a.tree.root.sample,b.tree.root.sample)
}
console.log(JSON.stringify({game:records[0],isolatedGames:true,guardedReceivers:true,signedAxis:true,streamReplay:40}))

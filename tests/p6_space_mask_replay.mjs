import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'

const api=await import(pathToFileURL(process.argv[2]))
const stage=api.instantiateScene(),game=api.createGame(stage),root=api.entryNode(stage)
const rows=[],groups=[]
for(let i=0;i<5;i++){
  if(i)root.advance()
  const frame=game.frame(1/60)
  const modes=frame.filter(batch=>batch.mask).map(batch=>[batch.mask.mode,batch.mask.items.length])
  assert.deepEqual(modes,[[[1,1],[2,2],[1,2]],[[1,1],[1,1],[2,3]],[],[],[[1,1],[2,2],[1,2]]][i])
  if(!i){
    assert.ok(frame[1].clip)
    assert.equal(frame.at(-1).size.x,4) // z=1 belongs to a separate batch.
    assert.notEqual(frame[2].mask.items[0],frame[2])
    assert.equal(frame[2].mask.items[0].mask,undefined)
  }
  rows.push([root.silhouette,root.both,root.flat].map(n=>[n.get_clip_children_mode(),n.visible]))
  groups.push(modes)
}
assert.throws(()=>root.flat.clip_children=3,/mode/)
root.slide.clip_children=1
assert.throws(()=>game.frame(1/60),/Nested/)
console.log(JSON.stringify({rows,groups}))

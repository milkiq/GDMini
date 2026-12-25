// Run from a temporary candidate SDK. No project-specific receiver logic is installed.
import {Node2D,Vector2} from '@gdmini/engine2d'
import {createGame as a} from './candidate-origin/report/generated.mjs'
import {createGame as b} from './candidate-scaled/report/generated.mjs'
import assert from 'node:assert/strict'

const root=new Node2D(),child=new Node2D()
root.scale=new Vector2(2,4);root.add_child(child)
child.global_translate(new Vector2(8,-4))
assert.deepEqual([child.position.x,child.position.y],[4,-1])
const inspect=()=>{
  const s=a(),t=b()
  for(let i=0;i<3;i++)t.tree.physicsStep()
  const n=s.tree.root,c=t.tree.root.get_node('Pivot/Leaf')
  assert.equal(n.global_translate,Node2D.prototype.global_translate)
  assert.equal(c.global_translate,Node2D.prototype.global_translate)
  return {root:[n.position.x,n.position.y],scaled:[c.position.x,c.position.y,c.global_position.x,c.global_position.y]}
}
const actual=inspect()
// Intentional mutation in this test process ONLY. A local move should fail under scaled parents.
const original=Node2D.prototype.global_translate
let mutant
try {Node2D.prototype.global_translate=Node2D.prototype.translate;mutant=inspect()}
finally {Node2D.prototype.global_translate=original}
assert.deepEqual(actual.root,mutant.root)
assert.notDeepEqual(actual.scaled,mutant.scaled)
console.log(JSON.stringify({handwritten:[child.position.x,child.position.y],samePrototype:true,actual,mutant}))

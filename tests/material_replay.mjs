import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
const api=await import(pathToFileURL(process.argv[2]))
const stage=api.instantiateScene(),game=api.createGame(stage),root=api.entryNode(stage)
const {changing,bridge,runtime,shared}=root
const rows=[],commands=[]
for(let i=0;i<7;i++){
  if(i)root.advance()
  const frame=game.frame(1/60)
  assert.equal(frame.length,15)
  assert.deepEqual(frame[7].clip,[16,64,48,24])
  assert.equal(frame[8].kind,'image')
  assert.equal(frame[9].kind,'polygon')
  commands.push(frame.map(c=>Number(!!c.additive)))
  rows.push({taps:root.taps,shared:shared.get_blend_mode(),temporary:runtime.blend_mode,
    root:[root.material===shared,root.use_parent_material],
    changing:[changing.material===runtime,changing.get_use_parent_material()],
    bridge:[bridge.material===runtime,bridge.use_parent_material],
    identity:[root.get_node('Explicit').material===shared,
      root.get_node('Second').material===root.get_node('Override').material,
      root.get_node('Second').material!==shared],
    cast:[root.downcast===root.get_node('Inherit'),root.wrong_class===null,root.absent===null]})
}
console.log(JSON.stringify({rows,commands}))

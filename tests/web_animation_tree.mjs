import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {build} from 'esbuild'

const work=resolve(process.argv[2])
const expected=JSON.parse(readFileSync(resolve(work,'project/native.json'),'utf8'))
const pkg=await import(pathToFileURL(resolve(work,'payload/game.mjs')))
const stage=pkg.createGame().tree.current_scene
const rows=stage.run()
assert.equal(rows.length,expected.length)
for(const [i,row] of rows.entries()){
  const ref=expected[i]
  assert.equal(row.length,ref.length)
  for(const [j,x] of row.entries()){
    const where=ref[0]+' ['+i+','+j+']'
    if(typeof ref[j]==='number')assert.ok(typeof x==='number'&&Math.abs(x-ref[j])<=2e-5,
        where+' got '+x+', expected '+ref[j])
    else assert.deepEqual(x,ref[j],where)
  }
}
const tree=stage.get_node('Tree'),mix=stage.get_node('Mix')
assert.equal(tree.get_animation('fast'),stage.get_node('Player').get_animation('fast'))
assert.notEqual(tree._getAnimationParameter('parameters/playback'),mix._getAnimationParameter('parameters/Machine/playback'))
for(const [node,path,value] of [[tree,'playback',null],[tree,'conditions/run',1],[tree,'Turn/blend_position',1],
  [tree,'Move/blend_position',NaN],[tree,'current_position',1],[mix,'Choice/current_index',1],
  [mix,'Choice/current_state','Alt'],[mix,'Choice/transition_request',true],[mix,'Machine/conditions/absent',false]])
  assert.throws(()=>node._setAnimationParameter('parameters/'+path,value),/Invalid AnimationTree input/)

// A basic BlendTree should not pull in state routing or space triangulation.
const result=await build({stdin:{contents:'export {AnimationTree, AnimationNodeBlendTree} from "./dist/index.js"',resolveDir:process.cwd()},
  bundle:true,write:false,metafile:true,minify:true,platform:'neutral',format:'esm',target:'es2020'})
for(const output of Object.values(result.metafile.outputs))for(const path of ['dist/animation-state.js','dist/animation-space.js'])
  assert.equal(output.inputs[path]?.bytesInOutput??0,0,path)
console.log('PASS',rows.length,'Godot 4.8 AnimationTree samples, input guards and BlendTree pruning')

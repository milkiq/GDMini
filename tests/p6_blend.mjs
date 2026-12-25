// Exported scripts and scene parameters are evaluated in the linked JS bundle.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {build} from 'esbuild'

const work=resolve(process.argv[2]),dist=resolve(process.env.GDMINI_DIST??'dist')
const expected=JSON.parse(readFileSync(resolve(work,'blend-probe/native.json'),'utf8'))
const entry=resolve(work,'blend.mjs')
await build({bundle:true,minify:true,platform:'neutral',format:'esm',target:'es2020',outfile:entry,
  alias:{'@gdmini/engine2d':resolve(dist,'index.js')},
  stdin:{resolveDir:work,contents:[
    'export * from "./generated.mjs"',
    'export {AnimationPlayer,AnimationTree,AnimationMixer,AnimationNodeBlendTree} from "@gdmini/engine2d"'].join(';')}})
const api=await import(pathToFileURL(entry))
const game=api.createGame(),stage=game.tree.current_scene
const player=stage.get_node('Clock'),card=stage.get_node('Card'),tree=stage.get_node('Tree')
assert.ok(tree instanceof api.AnimationMixer&&player instanceof api.AnimationMixer)
assert.ok(!(tree instanceof api.AnimationPlayer))
assert.equal(tree.get_animation('rise'),player.get_animation('rise'))
assert.equal(tree.root_node,'..')
assert.equal(tree.tree_root.has_node('output'),true)
assert.equal(tree.tree_root.get_node_list().length,9)
const rows=[]
const set=(s,v)=>tree._setAnimationParameter('parameters/'+s,v)
const get=s=>tree._getAnimationParameter('parameters/'+s)
function step(label,delta){
  tree.advance(delta)
  rows.push([label,card.position.x,card.position.y,card.rotation,card.modulate.r,card.visible,stage.total,
    get('Shot/request'),stage.active_shot(),get('Shot/internal_active'),get('Mix/blend_amount'),
    get('Layer/add_amount'),get('Speed/scale'),tree.active])
}
step('initial',.125)
step('move',.125)
set('Mix/blend_amount',0)
stage.set_gain(0)
step('freeze',.25)
set('Mix/blend_amount',1)
stage.set_gain(-.5)
step('signed',.0625)
set('Mix/blend_amount',.5)
step('half',.0625)
set('Speed/scale',2)
stage.set_gain(1.5)
step('speed',.125)
set('Mix/blend_amount',0)
stage.set_gain(0)
step('wrap',.25)
stage.shoot()
for(let i=0;i<9;i++)step('fire'+i,.125)
stage.shoot()
step('repeat',.125)
step('repeat1',.125)
set('Shot/request',2)
step('abort',.125)
stage.shoot()
step('again',.125)
step('again1',.125)
set('Shot/request',3)
for(let i=0;i<4;i++)step('fade'+i,.125)
tree.active=false
step('paused',.125)
tree.active=true
set('Speed/scale',-1)
step('restart',.125)
step('reverse',.125)
assert.equal(rows.length,expected.length)
let worst=0
for(const [i,row] of rows.entries()){
  const ref=expected[i]
  assert.equal(row.length,ref.length)
  for(const [j,v] of row.entries()){
    if(j>=1&&j<=4){
      const delta=Math.abs(v-ref[j])
      assert.ok(delta<=2e-5,row[0]+' field '+j+' got '+v+' expected '+ref[j])
      worst=Math.max(worst,delta)
    }else assert.equal(v,ref[j],row[0]+' field '+j)
  }
}
assert.equal(player.is_playing(),false)
assert.equal(player.current_animation_position,0)
const other=new api.AnimationTree()
other.tree_root=tree.tree_root
assert.equal(other._getAnimationParameter('parameters/Speed/scale'),1)
assert.equal(get('Speed/scale'),-1)
for(const [k,v] of [['Shot/active',true],['Shot/request',-1],['Shot/request',1.2],['Mix/blend_amount',NaN],
                     ['Speed/scale','1'],['Missing/add_amount',1]])assert.throws(()=>set(k,v))
assert.throws(()=>get('Missing/request'))
console.log('AnimationTree behavior slices:',rows.length,'max pose error:',worst,'method score:',stage.total)

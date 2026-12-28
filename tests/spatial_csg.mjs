import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {Vector3} from '../dist/value.js'
import {SpatialGame} from '../dist/spatial/runtime.js'

const scene={nodes:[{name:'Scene',path:'.',type:'Node3D',props:[]}],connections:[]}
const game=new SpatialGame({
  project:{fps:60,entry:'scene',width:800,height:600},autoloads:[],scenes:{scene},lineage:{},
  textures:{},catalog:{},aliases:{},translations:{},dataFiles:{}
},{classes:[],bind:()=>[]}).startGame()
const make=type=>game.makeNative(type)
const gate=make('CSGCombiner3D'),operand=make('CSGBox3D'),mesh=make('BoxMesh')
operand.operation=2;operand.size=new Vector3(1,2,3)
gate.add_child(operand)
gate.gdmini_csg=mesh;operand.gdmini_csg=false
assert.equal(gate.is_root_shape(),true)
assert.equal(operand.is_root_shape(),false)
assert.equal(gate.get_meshes()[1],mesh)
assert.equal(operand.bake_static_mesh(),null)
assert.equal(operand.get_operation(),2)
assert.equal(operand.get_size().z,3)
operand.set_size(new Vector3(2,3,4))
operand.operation=0
operand.hide()
operand.position=new Vector3(0,3,4)
assert.equal(operand.visible,false)
assert.equal(operand.get_size().x,2)
gate.position=new Vector3(3,0,1)
assert.equal(gate.global_transform.origin.x,3)
assert.equal(operand.global_transform.origin.x,3)
console.log('PASS CSG roots, operand access and mutation checks')

if(process.argv[2]){
  const {createGame}=await import(pathToFileURL(process.argv[2]))
  const expected=JSON.parse(readFileSync(process.argv[3],'utf8'))
  const game=createGame().startGame(),lab=game.tree.current_scene
  game.step(1/60)
  const actual=lab.inspect_lab()
  assert.equal(actual.length,expected.length)
  for(let i=0;i<expected.length;i++){
    if(typeof expected[i]==='number')assert.ok(Math.abs(actual[i]-expected[i])<.00001,i+' '+actual[i]+' vs '+expected[i])
    else assert.equal(actual[i],expected[i])
  }
  for(const name of ['Gate','Ball','Cut','Tile','Ring','Wedge','Pin','Beam','Bar',
    'Defaults/Cube','Defaults/Ball','Defaults/Pin','Defaults/Ring','Defaults/Rim','Defaults/Wedge','Defaults/Group']){
    const shape=lab.get_node(name)
    assert.ok(shape.bake_static_mesh().get_surface_count()>0,name)
  }
  const window=lab.get_node('Gate/Window')
  assert.throws(()=>window.set_size(new Vector3()),/Static CSG/)
  assert.throws(()=>{window.operation=0},/Static CSG/)
  assert.throws(()=>window.hide(),/Static CSG/)
  assert.throws(()=>{window.position=new Vector3(0,3,4)},/Static CSG/)
  console.log('PASS Godot 4.8 and exported CSG mesh queries, transforms and properties')
}

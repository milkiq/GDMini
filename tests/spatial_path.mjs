import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {Vector3} from '../dist/value.js'
import {SpatialGame} from '../dist/spatial/runtime.js'
import {Basis,Transform3D,minus,dot,length} from '../dist/spatial/math.js'

const scene={nodes:[{name:'Scene',path:'.',type:'Node3D',props:[]}],connections:[]}
const game=new SpatialGame({
  project:{fps:60,entry:'scene',width:800,height:600},autoloads:[],scenes:{scene},lineage:{},
  textures:{},catalog:{},aliases:{},translations:{},dataFiles:{}
},{classes:[],bind:()=>[]}).startGame()
const make=name=>game.makeNative(name)
const v=(x=0,y=0,z=0)=>new Vector3(x,y,z)
const near=(a,b,tol=1e-5)=>assert.ok(Math.abs(a-b)<=tol,`${a} != ${b}`)
const close=(a,b,tol=1e-5)=>near(length(minus(a,b)),0,tol)
const sceneRoot=game.tree.current_scene,path=make('Path3D'),rider=make('PathFollow3D'),line=make('Curve3D')
assert.equal(line.get_baked_length(),0)
assert.equal(line.get_baked_points().length,0)
line.add_point(v(2))
line.set_point_tilt(0,.6)
close(line.sample_baked(1),v(2))
close(line.sample_baked_with_rotation(1).basis.z,v(0,0,1))
near(line.get_baked_tilts()[0],.6)
assert.equal(line.tessellate_even_length().length,0)
line.add_point(v(2,4))
close(line.get_baked_up_vectors()[0],v(1))
close(line.sample_baked(2),v(2,2))
close(line.get_closest_point(v(3,3)),v(2,3))
near(line.get_closest_offset(v(0,1,1)),1)
const edited=line.get_baked_points()
edited[0]=v(9)
close(line.get_baked_points()[0],v(2))
let changes=0
path.curve_changed.connect(()=>changes++)
path.curve=line
path.add_child(rider)
sceneRoot.add_child(path)
assert.equal(changes,0)
rider.set_rotation_mode(0)
rider.set_cubic_interpolation(false)
rider.set_progress_ratio(.25)
close(rider.position,v(2,1))
rider.set_progress(-4)
close(rider.position,v(2,4))
rider.progress=-1
close(rider.position,v(2,3))
rider.loop=false
rider.progress=12
near(rider.progress,4)
rider.progress=-.5
near(rider.progress,0)
rider.h_offset=.5
rider.v_offset=1
rider.scale=v(1,2,3)
rider.progress=.25
close(rider.position,v(2.5,1.25))
close(rider.scale,v(1,2,3))
line.set_point_position(0,v(2,2))
close(rider.position,v(2.5,3.25))
assert.equal(changes,1)
const loop=make('Curve3D')
loop.bake_interval=.15
loop.closed=true
loop.add_point(v(0,0,0),v(-1,0,-.25),v(1,0,.25))
loop.add_point(v(2,2,0),v(0,-1,.2),v(0,1,-.2))
loop.add_point(v(0,2,-2),v(1,.2,0),v(-1,-.2,0))
loop.add_point(v(-2,0,1),v(0,1,.5),v(0,-1,-.5))
close(loop.sample_baked(loop.get_baked_length()),v())
close(loop.sample_baked_up_vector(0),loop.sample_baked_up_vector(loop.get_baked_length()),2e-4)
for(let i=0;i<=25;i++){
  const t=loop.sample_baked_with_rotation(loop.get_baked_length()*i/25,true,true)
  near(t.basis.determinant(),1)
  near(dot(t.basis.y,t.basis.z),0)
  near(length(t.basis.y),1)
}
path.set_curve(loop)
assert.equal(changes,2)
line.clear_points()
assert.equal(changes,2)
sceneRoot.remove_child(path)
loop.up_vector_enabled=false
assert.equal(loop.get_baked_up_vectors().length,0)
assert.equal(changes,2)
sceneRoot.add_child(path)
loop.set_point_tilt(1,Math.PI/3)
assert.equal(changes,3)
const plain=loop.sample_baked_with_rotation(.5)
const locked=game.staticCall('PathFollow3D','correct_posture',plain,0)
assert.deepEqual(locked,new Transform3D(new Basis(),plain.origin))
assert.equal(loop.duplicate().get_baked_length(),loop.get_baked_length())
console.log('PASS Curve3D baking, orientation continuity, mutation, progress and live path rebinding')

if(process.argv[2]){
  const {createGame}=await import(pathToFileURL(process.argv[2]))
  const expected=JSON.parse(readFileSync(process.argv[3],'utf8'))
  const lab=createGame().startGame().tree.current_scene
  const actual=Array.from(lab.trace),errors=[]
  assert.equal(actual.length,expected.length)
  let peak=0
  for(let i=0;i<actual.length;i++){
    if(typeof expected[i]!=='number'){assert.equal(actual[i],expected[i]);continue}
    const delta=Math.abs(actual[i]-expected[i])
    peak=Math.max(delta,peak)
    if(!(delta<.00002))errors.push([i,actual[i],expected[i]])
  }
  assert.deepEqual(errors,[])
  console.log('PASS',actual.length,'path results against Godot 4.8, maximum error',peak)
}

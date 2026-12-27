import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {Color,Vector2,Vector3} from '../dist/value.js'
import {SpatialGame} from '../dist/spatial/runtime.js'
import {Basis,Transform3D} from '../dist/spatial/math.js'
import {standard} from '../dist/spatial/standard.js'

const scene={nodes:[{name:'Scene',path:'.',type:'Node3D',props:[]}],connections:[]}
const game=new SpatialGame({
  project:{fps:60,entry:'scene',width:800,height:600},autoloads:[],scenes:{scene},lineage:{},
  textures:{},catalog:{},aliases:{},translations:{},dataFiles:{}
},{classes:[],bind:()=>[]}).startGame()
const root=game.tree.current_scene
const make=(name,props={})=>Object.assign(game.makeNative(name),props)
const v=(x=0,y=0,z=0)=>new Vector3(x,y,z)
const near=(a,b,eps=.0001)=>assert.ok(Math.abs(a-b)<eps,a+' != '+b)
const curve=make('Curve')
curve.add_point(new Vector2(1,1));curve.add_point(new Vector2(0,0))
near(curve.sample(.25),.15625)
curve.set_point_right_mode(0,1);curve.set_point_left_mode(1,1)
near(curve.sample(.25),.25);near(curve.sample_baked(.25),.25)
const gradient=make('Gradient')
const map=make('GradientTexture2D',{gradient,width:3,height:1})
gradient.interpolation_color_space=2
near(gradient.sample(.5).r,.38857)
assert.deepEqual([...map.source().rgba8],[0,0,0,255,99,99,99,255,255,255,255,255])
near(map.get_image().get_pixel(1,0).g,99/255)
const held=map.duplicate(true),beforeMap=map.source()
gradient.interpolation_color_space=0
assert.equal(map.source().rgba8[4],128)
assert.notEqual(map.source(),beforeMap)
assert.equal(held.source().rgba8[4],99)
map.repeat=2
map.fill_to=new Vector2(.5,0)
assert.equal(map.source().rgba8[8],0)
gradient.set_color(0,new Color(1,0,0))
gradient.set_color(1,new Color(0,0,1))
near(gradient.sample(.25).b,.25)
const gradientTexture=make('GradientTexture1D',{gradient,width:5})
assert.deepEqual([...gradientTexture.source().rgba8.slice(0,4)],[255,0,0,255])
gradient.reverse()
assert.deepEqual([...gradientTexture.source().rgba8.slice(0,4)],[0,0,255,255])
const tex=make('CurveTexture',{curve,width:32})
near(tex.source().rgba8[16*4]/255,.5,.002)
assert.deepEqual([...make('CurveXYZTexture',{curve_x:curve,width:32}).source().rgba8.slice(124)],[247,0,0,255])

const quad=make('QuadMesh')
const cpu=make('CPUParticles3D',{mesh:quad,amount:3,one_shot:true,explosiveness:1,
  speed_scale:1,spread:0,gravity:v(),color_ramp:gradient,seed:127,use_fixed_seed:true})
cpu.set_param_min(0,2)
cpu.set_param_curve(8,curve)
assert.equal(cpu.get_param_max(0),2)
assert.equal(cpu.get_param_curve(8),curve)
const done=[]
assert.throws(()=>cpu.request_particles_process(Infinity),/particle advance/)
cpu.finished.connect(()=>done.push('burst'))
root.add_child(cpu)
game.step(.25)
let batch=cpu.$particleBatches()[0].multimesh
assert.equal(batch.visible_instance_count,3)
near(batch.get_instance_transform(0).origin.x,.5)
near(batch.get_instance_transform(0).basis.x.x,.25)
near(batch.get_instance_color(0).r,.25)
near(batch.get_instance_custom_data(0).g,.25)
cpu.position=v(5)
game.step(.25)
near(cpu.$particleBatches()[0].multimesh.get_instance_transform(0).origin.x,1)
game.step(.5);game.step(.5)
assert.deepEqual(done,['burst'])
assert.equal(cpu.emitting,false)
assert.equal(cpu.$particleBatches().length,0)
cpu.local_coords=true
cpu.emission_shape=3;cpu.emission_box_extents=v(1,2,3)
cpu.restart();game.step(.25)
const first=cpu.$particleBatches()[0]
assert.equal(first.position.x,5)
const before=first.multimesh.buffer.slice()
cpu.restart();game.step(.25)
assert.deepEqual(cpu.$particleBatches()[0].multimesh.buffer,before)
assert.ok(before.some(n=>n!==0))
cpu.emitting=false

const material=make('ParticleProcessMaterial',{spread:0,gravity:v(),scale_curve:tex})
assert.throws(()=>make('GPUParticles3D',{process_material:make('ShaderMaterial')}),/ParticleProcessMaterial/)
material.set_param(0,new Vector2(1,1))
material.set_particle_flag(2,true)
assert.equal(material.get_particle_flag(2),true)
assert.equal(material.get_param_texture(8),tex)
const gpu=make('GPUParticles3D',{amount:2,draw_passes:2,process_material:material,explosiveness:1,
  use_fixed_seed:true,seed:7,amount_ratio:.5,draw_pass_1:quad,draw_pass_2:make('BoxMesh')})
root.add_child(gpu)
game.step(.2)
const passes=gpu.$particleBatches()
assert.equal(passes.length,2)
assert.equal(passes[0].multimesh,passes[1].multimesh)
assert.equal(passes[0].multimesh.visible_instance_count,1)
near(passes[0].multimesh.get_instance_transform(0).origin.x,.2)
near(passes[0].multimesh.get_instance_transform(0).basis.x.x,.2)
gpu.emitting=false
game.step(1)
gpu.emit_particle(new Transform3D(new Basis(),v(3,2)),v(0,1),new Color(1,0,0),new Color(0,0,.7),31)
gpu.request_particles_process(.1)
game.step(.1)
batch=gpu.$particleBatches()[0].multimesh
near(batch.get_instance_transform(0).origin.y,2.2)
near(batch.get_instance_custom_data(0).b,.7)
near(batch.get_instance_color(0).g,0)
assert.ok(gpu.capture_aabb().size.x>0)
const burst=make('GPUParticles3D',{one_shot:true,amount:1,lifetime:.1,process_material:material,draw_pass_1:quad})
let bursts=0
burst.finished.connect(()=>{if(++bursts===1)burst.restart()})
root.add_child(burst)
game.step(.3)
assert.equal(bursts,1)
game.step(.04)
assert.equal(burst.$particleBatches()[0].multimesh.visible_instance_count,1)
game.step(.2)
assert.equal(bursts,2)
const custom=standard(make('StandardMaterial3D',{billboard_mode:3}),false,false)
assert.ok(custom.vertex.includes('INSTANCE_CUSTOM.z'))
assert.ok(custom.uniforms.has('particles_anim_h_frames'))
const converted=make('CPUParticles3D')
converted.convert_from_particles(gpu)
assert.equal(converted.mesh,quad)
assert.equal(converted.initial_velocity_min,1)
const fixed=make('Curve')
fixed.max_value=10
fixed.add_point(new Vector2(0,2));fixed.add_point(new Vector2(1,2))
const limited=make('ParticleProcessMaterial',{gravity:v(),spread:0,initial_velocity:new Vector2(8,8),
  velocity_limit_curve:make('CurveTexture',{curve:fixed}),scale_over_velocity_curve:tex,
  scale_over_velocity:new Vector2(0,4),use_scale_3d:true,scale_3d_min:v(2,3,4),scale_3d_max:v(2,3,4)})
const stopped=make('GPUParticles3D',{process_material:limited,amount:1,draw_pass_1:quad,fixed_fps:0})
root.add_child(stopped)
game.step(.25)
const pose=stopped.$particleBatches()[0].multimesh.get_instance_transform(0)
near(pose.origin.x,.5)
near(pose.basis.x.x,1);near(pose.basis.y.y,1.5);near(pose.basis.z.z,2)
console.log('PASS CPU/GPU particle emission, lifetime, ramps, fixed seed, manual spawn and draw passes')

if(process.argv[2]){
  const {createGame}=await import(pathToFileURL(process.argv[2]))
  const expected=JSON.parse(readFileSync(process.argv[3],'utf8'))
  const exported=createGame().startGame(),lab=exported.tree.current_scene
  assert.equal(lab.trace.length,expected.length)
  expected.forEach((v,i)=>typeof v==='number'?near(lab.trace[i],v):assert.equal(lab.trace[i],v))
  for(let i=0;i<60;i++)exported.step(1/60)
  const cpu=lab.get_node('CPU').$particleBatches()[0].multimesh
  near(cpu.get_instance_transform(0).origin.x,-2)
  near(cpu.get_instance_transform(0).basis.x.x,.75)
  near(cpu.get_instance_color(0).r,.5)
  const gpu=lab.get_node('GPU').$particleBatches()[0].multimesh
  near(gpu.get_instance_transform(0).basis.x.x,.75)
  near(gpu.get_instance_color(0).b,1)
  console.log('PASS Godot 4.8 and exported particle properties, curves, material and script')
}

import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {Vector2,Vector2i,Vector3,Color} from '../dist/value.js'
import {Transform3D} from '../dist/spatial/math.js'
import {Transform2D} from '../dist/affine.js'
import {Lights,environmentFrame} from '../dist/spatial/lighting.js'
import {WorldRenderer} from '../dist/spatial/world-render.js'
import {standard} from '../dist/spatial/standard.js'
import {shaderSource} from '../dist/spatial/shader.js'
import {SpatialGame} from '../dist/spatial/runtime.js'
import {arrayType} from '../dist/spatial/containers.js'

const scene={nodes:[{name:'Scene',path:'.',type:'Node3D',props:[]}],connections:[]}
const game=new SpatialGame({
  project:{fps:60,entry:'scene',width:800,height:600},autoloads:[],scenes:{scene},lineage:{},
  textures:{},catalog:{},aliases:{},translations:{},dataFiles:{}
},{classes:[],bind:()=>[]}).startGame()
const make=(name,props={})=>Object.assign(game.makeNative(name),props)
const v=(x=0,y=0,z=0)=>new Vector3(x,y,z)
const near=(a,b,eps=.0001,label='value')=>assert.ok(Math.abs(a-b)<=eps,label+': '+a+' vs '+b)
const identity=new Transform3D()

for(const [name,props,count,triangles] of [
  ['PlaneMesh',{subdivide_width:2,subdivide_depth:1},12,12],
  ['QuadMesh',{subdivide_depth:1},6,4],
  ['BoxMesh',{},24,12],['PrismMesh',{},20,8],
  ['SphereMesh',{rings:1,radial_segments:8},27,32],
  ['CylinderMesh',{rings:1,radial_segments:8},47,48],
  ['CylinderMesh',{rings:1,radial_segments:8,top_radius:0},37,40],
  ['CapsuleMesh',{rings:1,radial_segments:8},81,96],
  ['TorusMesh',{rings:12,ring_segments:8},117,192]
]){
  const mesh=make(name,props),surface=mesh.get_surfaces()[0]
  assert.equal(mesh.get_surface_count(),1,name)
  assert.equal(mesh.surface_get_array_len(0),count,name)
  assert.equal(mesh.get_faces().length,triangles*3,name)
  for(const [k,n] of [[0,3],[1,3],[2,4],[4,2]]){
    assert.equal(surface[k].length,count*n,name+' channel '+k)
    assert.ok(surface[k].every(Number.isFinite))
  }
  assert.ok(surface[12].every(i=>i>=0&&i<count))
  assert.equal(mesh.get_surfaces()[0],surface)
  const copy=mesh.duplicate()
  copy.set_flip_faces(true)
  const reversed=copy.get_surfaces()[0]
  assert.notEqual(reversed,surface)
  assert.deepEqual(reversed[1],surface[1].map(n=>-n))
  assert.deepEqual(reversed[12].slice(0,3),[surface[12][1],surface[12][0],surface[12][2]])
  const arrays=mesh.get_mesh_arrays()
  assert.equal(arrayType(arrays[0]),'PackedVector3Array')
  assert.equal(arrayType(arrays[2]),'PackedFloat32Array')
  assert.equal(arrayType(arrays[12]),'PackedInt32Array')
  const arrayMesh=make('ArrayMesh')
  arrayMesh.add_surface_from_arrays(3,arrays)
  assert.deepEqual(arrayMesh.get_faces(),mesh.get_faces())
  arrays[12].length=0
  assert.equal(arrayMesh.surface_get_array_index_len(0),triangles*3)
}
{
  const {CanvasRenderer}=await import('../dist/spatial/canvas-render.js')
  const {Device}=await import('../dist/spatial/gpu.js')
  const {CanvasNode}=await import('../dist/spatial/canvas.js')
  const node=new CanvasNode(game,'Node2D'),red=new Color(1,0,0,.5),blue=new Color(0,0,1,.25)
  const item={node,color:new Color(1,1,1),matrix:[1,0,0,1,0,0]}
  const frame={width:320,height:240,viewport:[0,0,320,240],time:0}
  const line=(x,c)=>game.call(node,'draw_line',new Vector2(x,0),new Vector2(x+10,0),c,2)
  const live=new Set(),uploads=[],draws=[],models=[],reserve=[]
  let vaos=0,buffers=0
  const allocate=()=>{const handle={};live.add(handle);return handle}
  const release=handle=>assert.ok(live.delete(handle))
  const gl=new Proxy({
    ACTIVE_UNIFORMS:1,ARRAY_BUFFER:2,ELEMENT_ARRAY_BUFFER:3,getParameter:()=>16,
    getProgramParameter:(_,key)=>key===1?1:true,
    getActiveUniform:()=>({name:'_gdModel',size:1}),getUniformLocation:()=>({}),
    uniformMatrix4fv:(_,transpose,m)=>models.push(m[12]),
    createVertexArray(){vaos++;return allocate()},createBuffer(){buffers++;return allocate()},
    deleteBuffer:release,deleteVertexArray:release,
    bufferData:(_,bytes)=>reserve.push(bytes),
    bufferSubData(target,offset,data){
      assert.equal(offset,0)
      assert.ok(target===2?data instanceof Float32Array:data instanceof Uint32Array)
      uploads.push(data.slice())
    },
    drawElements:(_,n)=>draws.push(n)
  },{get:(obj,key)=>obj[key]??(()=>({}))})
  const device=new Device(gl),canvas=new CanvasRenderer(device)
  const render=(redraw=true)=>{
    if(redraw)node.queue_redraw()
    device.begin()
    canvas.render(frame,[item])
    device.finish()
  }
  let start=0,size=10
  node._draw=()=>{for(let i=0;i<size;i++)line(start,i%2?blue:red)}
  for(;start<5;start++){
    render()
    assert.equal(device.triangles,20)
    assert.equal(uploads.at(-2)[0],start)
  }
  assert.deepEqual([vaos,buffers,reserve.length],[1,2,2])
  assert.deepEqual(draws,[60,60,60,60,60])
  assert.equal(uploads.reduce((n,v)=>n+v.byteLength,0),6000)
  assert.deepEqual([...uploads[0].slice(2,6)],[1,0,0,.5])
  assert.deepEqual([...uploads[0].slice(26,30)],[0,0,1,.25])
  assert.deepEqual([...uploads[1].slice(0,12)],[0,1,2,1,2,3,4,5,6,5,6,7])
  item.matrix[4]=10
  render(false)
  assert.equal(models.at(-1),10)
  assert.equal(uploads.length,10)
  size=40;render()
  size=2;render()
  assert.deepEqual(draws.slice(-2),[240,12])
  assert.deepEqual([vaos,buffers,reserve.length],[1,2,4])
  assert.equal(uploads.at(-2).length,48)
  const tex=make('ImageTexture',{width:1,height:1})
  node._draw=()=>{
    line(0,red);line(0,blue)
    game.call(node,'draw_texture_rect',tex,{position:new Vector2(),size:new Vector2(1,1)},false)
    line(0,red);line(0,blue)
    game.call(node,'draw_set_transform',new Vector2(5,0))
    game.call(node,'draw_circle',new Vector2(),10,blue)
  }
  render()
  assert.deepEqual(draws.slice(-4),[12,6,12,114])
  assert.deepEqual(models.slice(-4),[10,10,10,15])
  node._draw=()=>{line(0,red);line(0,blue)}
  item.clip=[1,1,10,10]
  render()
  assert.equal(device.draws,2)
  delete item.clip
  node.material={shader:{code:'shader_type canvas_item; void fragment(){ COLOR.r=0.0; }'}}
  render()
  assert.equal(device.draws,2)
  node.material=null
  node._draw=()=>{for(let i=0;i<4097;i++)line(i,red)}
  render()
  assert.deepEqual(draws.slice(-2),[4096*6,6])
  device.finish(true)
  assert.equal(live.size,0)
  const restored=new Device(gl)
  new CanvasRenderer(restored).render(frame,[item])
  assert.equal(restored.triangles,4097*2)
  restored.finish(true)
  assert.equal(live.size,0)
  console.log('PASS spatial canvas batch order, uploads, state boundaries and context replacement')
}

const cap=make('CapsuleMesh')
cap.set_radius(2)
near(cap.height,4)
cap.height=1
near(cap.get_radius(),.5)
assert.deepEqual(make('BoxMesh',{size:v(2,4,6)}).get_aabb().position,v(-1,-2,-3))
const plane=make('PlaneMesh',{size:new Vector2(2,3),orientation:0,center_offset:v(2,3,4)})
assert.deepEqual(plane.get_aabb().position,v(2,1.5,3))
assert.deepEqual(plane.get_aabb().size,v(0,3,2))
const tool=make('SurfaceTool')
tool.begin(3)
const points=[v(-1,1),v(1,1),v(1,-1),v(-1,-1)]
tool.add_triangle_fan(points,[[0,0],[1,0],[1,1],[0,1]].map(a=>new Vector2(...a)))
tool.generate_normals()
tool.index()
tool.generate_tangents()
const surface=tool.commit_to_arrays()
assert.equal(surface[0].length,4)
assert.deepEqual(surface[12],[0,1,2,0,2,3])
for(const n of surface[1])near(n.z,1)
for(let i=0;i<surface[2].length;i+=4){
  near(surface[2][i],1)
  near(surface[2][i+3],1)
}
const brush=make('StandardMaterial3D')
tool.set_material(brush)
const result=tool.commit()
assert.equal(result.surface_get_material(0),brush)
tool.deindex()
assert.equal(tool.commit_to_arrays()[0].length,6)
tool.create_from(result,0)
tool.generate_normals(true)
assert.equal(tool.commit_to_arrays()[1][0].z,-1)
const batch=make('MultiMesh',{mesh:make('BoxMesh'),transform_format:1,use_colors:true,use_custom_data:true,instance_count:2})
batch.set_instance_transform(0,new Transform3D(undefined,v(-1,1,0)))
batch.set_instance_transform(1,new Transform3D(undefined,v(1,1,2)))
batch.set_instance_color(1,new Color(.25,.5,.75,1))
batch.set_instance_custom_data(1,new Color(.5,.5,0,1))
assert.deepEqual(batch.get_aabb().size,v(3,1,3))
assert.equal(batch.get_buffer().length,40)
assert.deepEqual(batch.duplicate().get_buffer(),batch.buffer)
assert.throws(()=>batch.set_buffer([0]),/buffer length/)
assert.throws(()=>batch.get_instance_transform(2),/instance index/)
const flatBatch=make('MultiMesh',{instance_count:1})
const pose=Transform2D.fromAffine([1,2,3,4,5,6])
flatBatch.set_instance_transform_2d(0,pose)
assert.deepEqual(flatBatch.buffer,[1,3,0,5,2,4,0,6])
assert.deepEqual(flatBatch.duplicate().get_instance_transform_2d(0),pose)

const camera=make('Camera3D')
game.tree.current_scene.add_child(camera)
const room=make('SubViewport',{size:new Vector2i(240,120)}),lens=make('Camera3D')
room.add_child(lens)
game.tree.current_scene.add_child(room)
near(lens.frustum().half.y,Math.tan(75*Math.PI/360))
lens.set_orthogonal(2,.1,10)
near(lens.frustum().half.x,2)
camera.set_cull_mask_value(3,false)
assert.equal(camera.get_cull_mask_value(3),false)
assert.ok(camera.is_position_in_frustum(v(0,0,-4)))
assert.ok(!camera.is_position_in_frustum(v(0,0,4)))
assert.deepEqual(camera.project_local_ray_normal(new Vector2(400,300)),v(0,0,-1))
// Godot 4.8's asymmetric camera matrix and screen helpers on an 800x600 viewport.
for(const keep of [0,1]){
  camera.keep_aspect=keep
  camera.set_frustum(2,new Vector2(.3,-.4),.5,10)
  const matrix=camera.frustum().matrix()
  near(matrix[0],.375);near(matrix[5],.5);near(matrix[8],.225);near(matrix[9],-.4)
  const screen=camera.unproject_position(v(0,0,-2))
  near(screen.x,310);near(screen.y,180)
  const world=camera.project_position(new Vector2(),2),ray=camera.project_local_ray_normal(new Vector2())
  near(world.x,-6.533334);near(world.y,2.4)
  near(ray.x,-.766261);near(ray.y,.574696);near(ray.z,-.287348)
  assert.equal(camera.is_position_in_frustum(v(6,0,-2)),true)
  assert.equal(camera.is_position_in_frustum(v(-5,0,-2)),false)
}
const spot=make('SpotLight3D',{position:v(1,2,3),light_cull_mask:2})
spot.set_param(7,30)
near(spot.spot_angle,30)
spot.set_param(4,4)
assert.equal(spot.get_param(4),4)
const sun=make('DirectionalLight3D',{shadow_enabled:true,light_cull_mask:1})
// Model a host rejecting individual framebuffer formats. Each failed probe must
// release its attachments, and even a negative result should last across frames.
function checkShadows(accepted,expected,missingBuffers=false){
  const probes=[],draws=[],live=new Set()
  const allocate=()=>{const handle={};live.add(handle);return handle}
  const release=handle=>assert.ok(live.delete(handle),'unexpected GL resource release')
  const gl={
    DEPTH_COMPONENT24:24,DEPTH_COMPONENT16:16,RGBA8:8,FRAMEBUFFER_COMPLETE:1,
    getParameter:()=>2048,createFramebuffer:allocate,createTexture:allocate,
    deleteFramebuffer:release,deleteTexture:release,bindFramebuffer(){},bindTexture(){},
    texImage2D(target,level,format){probes.push(format)},texParameteri(){},framebufferTexture2D(){},
    checkFramebufferStatus:()=>Number(probes.at(-1)===accepted),
    viewport(){},disable(){},enable(){},depthMask(){},depthFunc(){},clear(){},clearColor(){},
    polygonOffset(){},cullFace(){},blendEquation(){},
  }
  if(!missingBuffers)Object.assign(gl,{
    drawBuffers(){},readBuffer(){},createRenderbuffer:allocate,deleteRenderbuffer:release,
    bindRenderbuffer(){},framebufferRenderbuffer(){},
    renderbufferStorage(target,format){assert.equal(format,gl.DEPTH_COMPONENT16)}
  })
  const world=new WorldRenderer({gl,draw(frame,cmd,depth){
    draws.push(depth?'caster':frame.shadow?'receiver':'lit')
  }},()=>null)
  const mesh=make('MeshInstance3D',{mesh:make('BoxMesh'),position:v(0,0,-4)})
  const view={width:800,height:600,viewport:[0,0,800,600],time:0}
  for(let i=0;i<2;i++)world.render(view,camera,[sun],null,new Color(),[mesh],null)
  assert.deepEqual(probes,expected)
  assert.deepEqual(draws,accepted?['caster','receiver','caster','receiver']:['lit','lit'])
  assert.equal(live.size,accepted===8?3:accepted?2:0)
  world.dispose()
  assert.equal(live.size,0)
}
checkShadows(24,[24])
checkShadows(16,[24,16])
checkShadows(8,[24,16,8])
checkShadows(null,[24,16,8])
checkShadows(null,[24,16],true)
console.log('PASS shadow target fallback, caching and resource disposal')

const point=make('OmniLight3D',{light_color:new Color(1,0,0),light_negative:true})
const lamps=new Lights(identity,[sun,point,spot,make('SpotLight3D',{layers:4}),make('OmniLight3D',{editor_only:true})],camera.cull_mask)
assert.equal(lamps.shadow,sun)
const first=lamps.select(1,v())
assert.equal(lamps.select(1,v(0,2,0)),first)
assert.equal(first.length,32)
assert.equal(first[3],0)
assert.equal(first[14],1)
near(first[16+8],-Math.PI)
const second=lamps.select(2,v())
assert.equal(second.length,32)
near(second[16+3],.25)
near(second[16+7],Math.cos(Math.PI/6))
assert.deepEqual(second.slice(16,19),[1,2,3])
const all=lamps.select(3,v())
assert.equal(all.length,48)
const crowd=Array.from({length:12},(_,i)=>make('OmniLight3D',{position:v(i,0,0)}))
const many=new Lights(identity,crowd,1)
assert.equal(many.select(1,v()).length,8*16)
assert.equal(many.select(1,v())[0],0)
assert.equal(many.select(1,v(11,0,0))[0],11)
const fading=make('SpotLight3D',{distance_fade_enabled:true,distance_fade_begin:5,distance_fade_length:2})
fading.position=v(0,0,6)
near(new Lights(identity,[fading],1).select(1,v())[8],Math.PI/2)
fading.position=v(0,0,7)
assert.equal(new Lights(identity,[fading],1).select(1,v()).length,0)

const paint=make('StandardMaterial3D')
paint.set_feature(0,true)
paint.set_emission(new Color(.4,.3,.2))
paint.set_texture(4,make('ImageTexture'))
paint.set_feature(1,true)
paint.set_flag(21,true)
const shader=standard(paint,false,true)
assert.ok(shader.modes.has('fog_disabled'))
assert.ok(shader.uniforms.has('normal_texture'))
assert.ok(shader.uniforms.has('emission'))
paint.set_roughness(.1)
paint.uv1_offset=v(.2,.3)
assert.equal(standard(paint,false,true),shader)
paint.transparency=2
const clipped=standard(paint,false,true)
assert.ok(clipped.depthFragment)
assert.equal(clipped.alpha,false)
assert.notEqual(shader,clipped)
const custom=shaderSource('shader_type spatial; void light(){DIFFUSE_LIGHT+=LIGHT_COLOR*ATTENUATION/PI;}')
assert.ok(custom.fragment.includes('light();'))
assert.ok(custom.fragment.includes('LIGHT_IS_DIRECTIONAL'))
const env=make('Environment',{ambient_light_source:2,ambient_light_color:new Color(0,0,1),ambient_light_energy:.6})
env.set_fog_enabled(true)
env.set_fog_mode(1)
env.fog_depth_end=0
const frame={}
environmentFrame(frame,env,new Color(),70)
assert.deepEqual(frame.ambient,[0,0,.6])
assert.equal(frame.fog[5],70)
assert.equal(frame.fog[7],1)
console.log('PASS 3D primitive topology, packed mesh arrays, lighting selection, material variants and fog')

if(process.argv[2]){
  // The exporter stores the stock editor's channels exactly. Rebuild every
  // primitive in the JS runtime and compare all components, including seams.
  const {createGame}=await import(pathToFileURL(process.argv[2]))
  const exported=createGame().startGame()
  const lab=exported.tree.current_scene
  near(lab.probe[0],.8)
  assert.deepEqual(lab.probe.slice(1),[18,true,true,120,37,148,3])
  assert.equal(lab.get_node('Point').layers,2)
  assert.equal(lab.get_node('Cylinder').mesh.material.$kind,'ORMMaterial3D')
  assert.equal(lab.get_node('Cylinder').mesh.material.normal_texture.get_width(),4)
  assert.equal(lab.get_node('Cylinder').mesh.material.orm_texture.get_height(),4)
  const multi=lab.get_node('Batch').multimesh
  assert.equal(multi.get_instance_count(),2)
  assert.equal(multi.get_instance_transform(0).origin.x,-.25)
  assert.equal(multi.get_instance_color(1).b,1)
  assert.equal(lab.get_node('World').environment.fog_enabled,true)
  const seen=new Set()
  for(const name of ['Combined','Cylinder','Capsule','Torus','Prism','Plane','Box','Sphere']){
    const mesh=lab.get_node(name).mesh,original=mesh.get_surfaces()[0]
    seen.add(mesh.$kind)
    mesh.request_update()
    const rebuilt=mesh.get_surfaces()[0]
    assert.notEqual(original,rebuilt)
    assert.deepEqual(rebuilt[12],original[12],name+' indices')
    for(const channel of [0,1,2,4]){
      const a=original[channel],b=rebuilt[channel]
      assert.equal(b.length,a.length)
      // Godot packs unit vectors in octahedral 16-bit coordinates.
      const eps=channel===1||channel===2?.00025:.000002
      for(let i=0;i<a.length;i++)near(a[i],b[i],eps,name+' channel '+channel+' at '+i)
    }
  }
  assert.equal(seen.size,8)
  console.log('PASS eight stock Godot 4.8 meshes against runtime generation, GDScript and exported resources')
}

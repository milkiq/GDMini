import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {Vector3} from '../dist/value.js'
import {SpatialGame} from '../dist/spatial/runtime.js'
import {Basis,Transform3D} from '../dist/spatial/math.js'
import {skinShader,SkinDevice} from '../dist/spatial/skin-gpu.js'
import {shaderSource} from '../dist/spatial/shader.js'

const near=(a,b)=>assert.ok(Math.abs(a-b)<.0001,a+' != '+b)

const scene={nodes:[{name:'Scene',path:'.',type:'Node3D',props:[]}],connections:[]}
const runtime=new SpatialGame({
  project:{fps:60,entry:'scene',width:800,height:600},autoloads:[],scenes:{scene},lineage:{},
  textures:{},catalog:{},aliases:{},translations:{},dataFiles:{}
},{classes:[],bind:()=>[]}).startGame()
const make=name=>runtime.makeNative(name)
const rig=make('Skeleton3D'),mesh=make('MeshInstance3D'),attachment=make('BoneAttachment3D')
runtime.tree.current_scene.add_child(rig)
rig.add_child(mesh)
const v=(x=0,y=0,z=0)=>new Vector3(x,y,z)
const pose=(x=0,y=0,z=0)=>new Transform3D(new Basis(),v(x,y,z))
assert.equal(rig.add_bone('Hip'),0)
assert.equal(rig.add_bone('Elbow'),1)
assert.equal(rig.add_bone('Wrist'),2)
assert.equal(rig.add_bone('Wrist'),-1)
rig.set_bone_parent(1,0);rig.set_bone_parent(2,1)
assert.throws(()=>rig.set_bone_parent(0,2),/Cyclic/)
assert.deepEqual([...rig.get_parentless_bones()],[0])
assert.deepEqual([...rig.get_bone_children(1)],[2])
rig.set_bone_meta(2,'socket','tool')
assert.equal(rig.get_bone_meta(2,'socket'),'tool')
rig.set_bone_rest(1,pose(1));rig.set_bone_rest(2,pose(1))
rig.reset_bone_poses()
attachment.set_bone_name('Wrist');rig.add_child(attachment)
assert.equal(attachment.get_skeleton(),rig)
assert.equal(attachment.get_bone_idx(),2)
assert.equal(attachment.position.x,2)
runtime.step(1/60)
attachment.set_override_pose(true)
attachment.rotation=v(.12,.5,1.3)
attachment.position=v(3,2)
runtime.step(1/60)
near(rig.get_bone_global_pose(2).origin.y,2)
const movedRevision=rig.$revision
runtime.step(1/60)
assert.equal(rig.$revision,movedRevision)
attachment.set_override_pose(false)
rig.reset_bone_poses()
runtime.step(1/60)
near(attachment.position.x,2)
assert.equal(rig.get_bone_global_rest(2).origin.x,2)
const skin=rig.create_skin_from_rest_transforms()
assert.equal(skin.get_bind_pose(2).origin.x,-2)
mesh.set_skin(skin)
const reference=rig.register_skin(skin)
assert.equal(mesh.get_skin_reference(),reference)
assert.equal(reference.get_skin(),skin)
assert.ok(reference.get_skeleton().is_valid())
const palette=reference.$resolve(),initial=palette.version
assert.equal(reference.$resolve().version,initial)
rig.set_bone_pose_rotation(1,runtime.make('Quaternion',v(0,0,1),Math.PI/2))
near(rig.get_bone_global_pose(2).origin.x,1);near(rig.get_bone_global_pose(2).origin.y,1)
runtime.step(1/60)
near(attachment.position.y,1)
assert.equal(reference.$resolve(),palette)
assert.equal(palette.version,initial+1)
rig.show_rest_only=true
near(rig.get_bone_global_pose(2).origin.x,2)
rig.show_rest_only=false
rig.set_bone_enabled(1,false)
near(rig.get_bone_global_pose(2).origin.x,2)
rig.set_bone_enabled(1,true)
rig.set_bone_global_pose(2,pose(3,2))
near(rig.get_bone_global_pose(2).origin.x,3)
near(rig.get_bone_global_pose(2).origin.y,2)
rig.reset_bone_poses()
rig.set_bone_pose_position(2,v(1,2))
const source=shaderSource('shader_type spatial; void fragment(){ ALBEDO=vec3(1.0); }')
for(const width of [4,8]){
  const tool=make('SurfaceTool')
  tool.set_skin_weight_count(width===8?1:0)
  tool.begin(3)
  const bones=Array(width).fill(0),weights=Array(width).fill(0)
  bones[width-1]=2;weights[width-1]=.75;weights[0]=.25
  tool.set_bones(bones);tool.set_weights(weights)
  tool.add_vertex(v(2));tool.add_vertex(v(3));tool.add_vertex(v(2,1))
  tool.index()
  mesh.mesh=tool.commit()
  const surface=mesh.mesh.get_surfaces()[0]
  assert.equal(surface[10].length,width*3)
  assert.equal(surface[11].length,width*3)
  const shader=skinShader(source,surface)
  assert.equal(shader,skinShader(source,surface))
  assert.ok(shader.vertex.includes('texelFetch(_gdSkeleton'))
  assert.equal(shader.vertex.includes('location=15'),width===8)
  const baked=mesh.bake_mesh_from_current_skeleton_pose()
  assert.equal(baked.surface_get_arrays(0)[10],null)
  near(baked.surface_get_arrays(0)[0][0].y,1.5)
  near(mesh.mesh.surface_get_arrays(0)[0][0].y,0)
  const clone=make('SurfaceTool')
  clone.create_from(mesh.mesh,0);clone.deindex()
  assert.deepEqual([...clone.commit_to_arrays()[10]],surface[10])
}
const named=make('Skin')
named.add_named_bind('Wrist',pose(-2))
const bound=rig.register_skin(named),row=bound.$resolve()
near(row.data[7],2)
named.set_bind_pose(0,pose(-2,1))
near(bound.$resolve().data[7],3)
assert.equal(named.duplicate().get_bind_name(0),'Wrist')
const uploads=[]
const gl={
  createTexture:()=>({}),getParameter:()=>4096,activeTexture(){},bindSampler(){},bindTexture(){},
  texParameteri(){},uniform1i(){},texImage2D:()=>uploads.push('create'),
  texSubImage2D:()=>uploads.push('update'),deleteTexture:()=>uploads.push('discard')
}
const gpu=new SkinDevice(gl)
gpu.bind(0,{},row,1)
gpu.bind(0,{},row,1)
gpu.bind(0,{},row,2)
rig.set_bone_pose_position(2,v(1,1))
gpu.bind(0,{},bound.$resolve(),3)
gpu.finish(4)
assert.deepEqual(uploads,['create','update','discard'])

const morph=make('ArrayMesh'),face=make('MeshInstance3D'),other=make('MeshInstance3D')
morph.add_blend_shape('Raise');morph.add_blend_shape('Raise')
assert.equal(morph.get_blend_shape_name(1),'Raise 2')
morph.set_blend_shape_name(1,'Side')
const array=vertices=>{
  const a=Array(13).fill(null);a[0]=vertices;return a
}
const base=[v(1),v(0,1),v(0,0,1)]
morph.add_surface_from_arrays(3,array(base),[array(base.map(()=>v(0,2))),array(base.map(()=>v(1)))])
face.mesh=morph;other.mesh=morph
assert.equal(face.get_blend_shape_count(),2)
face.set_blend_shape_value(0,.25)
runtime.set(face,'blend_shapes/Side',.75)
near(runtime.get(face,'blend_shapes/Side'),.75)
const snapshot=face.bake_mesh_from_current_blend_shape_mix()
const mix=face.$morph.surfaces()[0],revision=mix.streamVersion
near(mix[0][0],1.75);near(mix[0][1],.5)
assert.equal(other.$morph.surfaces()[0][0][0],1)
assert.equal(face.$morph.surfaces()[0],mix)
assert.equal(mix.streamVersion,revision)
face.set_blend_shape_value(0,.5)
assert.equal(face.$morph.surfaces()[0],mix)
assert.ok(mix.streamVersion>revision)
near(mix[0][1],1)
near(snapshot.surface_get_arrays(0)[0][0].y,.5)
assert.equal(snapshot.get_blend_shape_count(),0)
morph.blend_shape_mode=0
near(face.$morph.surfaces()[0][0][0],.5)
near(morph.surface_get_blend_shape_arrays(0)[0][0][0].y,2)
near(morph.duplicate().get_blend_shape_count(),2)
const motion=make('Animation'),shapeTrack=motion.add_track(4)
motion.track_set_path(shapeTrack,'Face:Raise')
motion.blend_shape_track_insert_key(shapeTrack,0,0)
motion.blend_shape_track_insert_key(shapeTrack,1,1)
near(motion.blend_shape_track_interpolate(shapeTrack,.375),.375)
console.log('PASS skeleton hierarchy, attachments, four/eight weights, baked pose, morphs and GPU palette')

if(process.argv[2]){
  const {createGame}=await import(pathToFileURL(process.argv[2]))
  const expected=JSON.parse(readFileSync(process.argv[3],'utf8'))
  const game=createGame().startGame(),lab=game.tree.current_scene
  assert.equal(lab.trace.length,expected.length)
  expected.forEach((row,i)=>{
    assert.equal(lab.trace[i].length,row.length)
    row.forEach((value,j)=>{
      if(typeof value==='number')near(lab.trace[i][j],value)
      else assert.equal(lab.trace[i][j],value,[i,j].join('/'))
    })
  })
  const mesh=lab.get_node('Rig/Skeleton3D/Plates')
  for(let i=0;i<30;i++)game.step(1/60)
  const baked=mesh.bake_mesh_from_current_skeleton_pose()
  const source=mesh.mesh.surface_get_arrays(0),actual=baked.surface_get_arrays(0)
  const mixed=mesh.bake_mesh_from_current_blend_shape_mix().surface_get_arrays(0)
  near(mesh.get_blend_shape_value(0),expected[2].at(-1))
  assert.equal(actual[10],null)
  assert.equal(actual[11],null)
  const stride=source[10].length/source[0].length
  for(let i=0;i<source[0].length;i++){
    const from=source[0][i],to=actual[0][i]
    let weight=0,sum=0
    for(let j=i*stride;j<(i+1)*stride;j++){
      if(source[10][j]===1)weight+=source[11][j]
      sum+=source[11][j]
    }
    near(to.x,from.x);near(to.y,from.y+expected[2][2]*weight/sum)
    near(mixed[0][i].y,from.y+(from.x<0?.5*expected[2].at(-1):0))
  }
  console.log('PASS glTF stock bone transforms, attachment, bind poses and exported 3D animation')
}

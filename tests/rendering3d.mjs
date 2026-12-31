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

for(const type of ['spatial','canvas_item']){
  const program=shaderSource('shader_type '+type+';')
  for(const stage of [program.vertex,program.fragment])
    assert.ok(stage.includes('#define OUTPUT_IS_SRGB '+(type==='canvas_item')))
}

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
{
  const {CanvasRenderer}=await import('../dist/spatial/canvas-render.js')
  const {Paint}=await import('../dist/spatial/paint.js')
  const {Rect2}=await import('../dist/value.js')
  const panels=[],gl={enable(){},disable(){},blendFuncSeparate(){}}
  game.project.lineage.Node2D=['CanvasItem']
  const node=make('Node2D'),style=make('StyleBoxFlat')
  game.host.surface=(width,height)=>{
    const fills=[],corners=[]
    const ctx={beginPath(){},moveTo(x,y){corners.push(x-y)},lineTo(){},quadraticCurveTo(){},closePath(){},
      fill(){fills.push([this.fillStyle,this.shadowBlur??0])}}
    panels.push({fills,corners})
    return {width,height,getContext:()=>ctx}
  }
  node._draw=()=>{
    style.bg_color=new Color(1,0,0)
    style.shadow_size=2
    style.set_corner_radius_all(5)
    game.call(node,'draw_style_box',style,new Rect2(new Vector2(),new Vector2(40,40)))
    style.bg_color=new Color(0,1,0)
    style.shadow_size=0
    style.set_corner_radius_all(0)
    style.set_border_width_all(2)
    style.border_color=new Color(0,0,1)
    game.call(node,'draw_style_box',style,new Rect2(new Vector2(40,0),new Vector2(40,40)))
  }
  const renderer=new CanvasRenderer({gl,draw(){}},new Paint())
  const items=[{node,color:new Color(1,1,1),matrix:[1,0,0,1,0,0]}]
  renderer.render({},items)
  renderer.render({},items)
  assert.deepEqual(panels,[
    {fills:[['rgba(255,0,0,1)',2]],corners:[5]},
    {fills:[['rgba(0,0,255,1)',0],['rgba(0,255,0,1)',0]],corners:[0,0]}
  ])
  delete game.host.surface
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

{
  const {InstanceDevice}=await import('../dist/spatial/instance-gpu.js')
  const probe=()=>{
    const writes=[],values=new Float32Array(1024*24)
    const gpu=new InstanceDevice({
      createBuffer:()=>({}),bindBuffer(){},bufferData(){values.fill(NaN)},
      enableVertexAttribArray(){},vertexAttribPointer(){},vertexAttribDivisor(){},
      bufferSubData(_,offset,data){writes.push([offset,data.byteLength]);values.set(data,offset/4)}
    })
    return {values,bind(mesh,count,frame=1){
      gpu.bind(mesh,count,frame)
      return writes.splice(0)
    }}
  }
  const a=probe(),b=probe(),m=make('MultiMesh',{transform_format:1,use_colors:true,use_custom_data:true,instance_count:1024})
  assert.deepEqual(a.bind(m,1024),[[0,98304]])
  assert.deepEqual(b.bind(m,1024),[[0,98304]])
  m.set_instance_color(33,new Color(1,0,0,1))
  assert.deepEqual(a.bind(m,1024,2),[[3072,3072]])
  assert.deepEqual(a.bind(m,1024,2),[]) // depth and color pass
  assert.deepEqual(a.bind(m,1024,3),[])
  assert.equal(a.values[33*24+17],0)
  m.set_instance_transform(69,new Transform3D(undefined,v(4,5,6)))
  m.set_instance_custom_data(150,new Color(.5,0,0,1))
  assert.deepEqual(b.bind(m,1024),[[3072,6144],[12288,3072]])
  assert.equal(b.values[69*24+12],4)
  assert.equal(b.values[150*24+20],.5)
  assert.deepEqual(a.bind(m,64),[])
  m.set_instance_color(47,new Color(0,0,1,1))
  assert.deepEqual(a.bind(m,34),[[3072,2*96]])
  assert.deepEqual(a.bind(m,151),[[3072,119*96]])
  assert.equal(a.values[47*24+16],0)
  assert.equal(a.values[150*24+20],.5)
  m.buffer=m.buffer
  assert.deepEqual(a.bind(m,151),[[0,151*96]])
  m.instance_count=33
  assert.deepEqual(a.bind(m,33),[[0,33*96]])
  assert.equal(a.values[32*24+16],1)
  const flat=make('MultiMesh',{instance_count:40})
  a.bind(flat,40)
  flat.set_instance_transform_2d(39,pose)
  assert.deepEqual(a.bind(flat,40),[[3072,8*96]])
  assert.equal(a.values[39*24+13],6)
  console.log('PASS per-device MultiMesh block uploads, visibility and reallocation')
}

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

{
  const {SpatialRenderer}=await import('../dist/spatial/renderer.js')
  const view={size:{x:720,y:1322},transparent_bg:true}
  // Reuse the viewport across devices to exercise context replacement.
  for(const mode of ['24','16','reject24','incomplete','missing','throw','partial','unbind']){
    const depths=[],live=new Set(),bound=new Map()
    const allocate=()=>{const h={};live.add(h);return h}
    const release=h=>{assert.ok(live.delete(h))}
    const bind=(target,h)=>bound.set(target,h)
    const gl={
      FRAMEBUFFER:1,RENDERBUFFER:2,TEXTURE_2D:3,DEPTH_COMPONENT24:24,DEPTH_COMPONENT16:16,
      FRAMEBUFFER_COMPLETE:1,getParameter:()=>16,pixelStorei(){},frontFace(){},vertexAttrib4f(){},bindVertexArray(){},
      createFramebuffer:allocate,createRenderbuffer:()=>mode==='missing'?null:allocate(),
      createTexture(){if(mode==='partial')throw Error('createTexture');return allocate()},
      bindFramebuffer:bind,bindTexture:bind,bindRenderbuffer(target,h){
        bind(target,h)
        if(!h&&mode==='unbind')throw Error('unbind')
      },
      texImage2D(){},texParameteri(){},framebufferTexture2D(){},framebufferRenderbuffer(){},
      renderbufferStorage(_,format){
        depths.push(format)
        if(mode==='throw'||mode==='reject24'&&format===24)throw Error('renderbufferStorage')
      },
      checkFramebufferStatus:()=>Number(mode!=='incomplete'&&(mode==='24'||depths.at(-1)===16)),
      deleteFramebuffer:release,deleteRenderbuffer:release,deleteTexture:release
    }
    const renderer=new SpatialRenderer(gl)
    if(['24','16','reject24'].includes(mode)){
      const target=renderer.output(view)
      assert.equal(renderer.output(view),target)
      assert.deepEqual(depths,mode==='24'?[24]:[24,16])
      assert.equal(view.$target,target)
      assert.equal(live.size,3)
      view.size.x++
      const resized=renderer.output(view)
      assert.notEqual(resized,target)
      assert.equal(resized.width,view.size.x)
      assert.equal(live.size,3)
    }else{
      assert.throws(()=>renderer.output(view),/SubViewport|renderbufferStorage|createTexture|unbind/)
      assert.equal(view.$target,undefined)
      assert.equal(live.size,0)
    }
    for(const handle of bound.values())assert.equal(handle,null)
    renderer.dispose()
    assert.equal(view.$target,undefined)
    assert.equal(live.size,0)
  }
  console.log('PASS SubViewport depth fallback, failed allocations, resize and device replacement')
}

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

{
  const {BitmapImage}=await import('../dist/spatial/resources.js')
  const {Device}=await import('../dist/spatial/gpu.js')
  const surface=(w,h)=>{
    let pixels=new Uint8ClampedArray(w*h*4)
    const ctx={createImageData:()=>({data:new Uint8ClampedArray(w*h*4)}),
      putImageData:image=>pixels.set(image.data),getImageData:()=>({data:pixels.slice()})}
    return {getContext:()=>ctx,width:w,height:h}
  }
  for(const host of [{surface},{}]){
    const image=new BitmapImage({host},'Image').init(1,1)
    const red=new Color(1,0,0),green=new Color(0,1,0),blue=new Color(0,0,1)
    const uploads=[],textures=new Map()
    let bound,mips=0
    const device=new Device({
      getParameter:()=>16,pixelStorei(){},frontFace(){},vertexAttrib4f(){},activeTexture(){},
      createSampler:()=>({}),samplerParameteri(){},bindSampler(){},deleteSampler(){},
      createTexture:()=>({}),bindTexture:(_,t)=>bound=t,deleteTexture:t=>textures.delete(t),
      texImage2D(...args){uploads.push('new');textures.set(bound,[...args.at(-1)])},
      texSubImage2D(...args){uploads.push('update');textures.set(bound,[...args.at(-1)])},
      generateMipmap(){mips++},bindVertexArray(){}
    })
    const pixel=(tex,srgb=false)=>{
      device.texture(0,tex,srgb,['filter_linear_mipmap'])
      return textures.get(bound)
    }
    image.set_pixel(0,0,red)
    const a=game.staticCall('ImageTexture','create_from_image',image)
    assert.deepEqual(pixel(a),[255,0,0,255])
    image.set_pixel(0,0,green)
    const b=game.staticCall('ImageTexture','create_from_image',image)
    assert.notEqual(a.source(),b.source())
    assert.deepEqual(pixel(b),[0,255,0,255])
    assert.deepEqual(pixel(a),[255,0,0,255])
    assert.deepEqual(uploads,['new','new'])
    assert.deepEqual(pixel(b,true),[0,255,0,255])
    image.set_pixel(0,0,blue)
    game.call(b,'update',image)
    image.set_pixel(0,0,red)
    assert.deepEqual(pixel(b),[0,0,255,255])
    assert.deepEqual(pixel(b,true),[0,0,255,255])
    assert.deepEqual(pixel(b),[0,0,255,255])
    assert.deepEqual(pixel(a),[255,0,0,255])
    assert.deepEqual(a.get_image().get_pixel(0,0),red)
    assert.deepEqual(b.get_image().get_pixel(0,0),blue)
    assert.throws(()=>b.update(new BitmapImage({host},'Image').init(2,1)),/original image size/)
    assert.deepEqual(uploads,['new','new','new','update','update'])
    assert.equal(mips,uploads.length)
    device.finish(true)
    assert.equal(textures.size,0)
  }
  console.log('PASS independent ImageTexture snapshots, explicit GPU updates and mipmaps')
}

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
assert.ok(custom.fragment.includes('_gd_light();'))
const collision=shaderSource(`shader_type spatial;
  void light() { DIFFUSE_LIGHT += ALBEDO; }
  varying vec3 light;
  void vertex() { light = vec3(1.0); }
  void fragment() { ALBEDO = light; }`)
assert.ok(collision.vertex.includes('out vec3 light;'))
assert.ok(collision.vertex.includes('light = vec3(1.0);'))
assert.ok(collision.fragment.includes('in vec3 light;'))
assert.ok(collision.fragment.includes('ALBEDO = light;'))
assert.ok(collision.fragment.includes('void _gd_light()'))
assert.ok(collision.fragment.includes('_gd_light();'))
const reserved=shaderSource('shader_type spatial; uniform float _gd_light; void light(){DIFFUSE_LIGHT+=vec3(_gd_light);}')
assert.ok(reserved.fragment.includes('void _gd_light1()'))
assert.ok(reserved.fragment.includes('_gd_light1();'))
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

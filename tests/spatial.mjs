import assert from 'node:assert/strict'
import {Vector2,Vector3} from '../dist/value.js'
import {Basis,Transform3D,CameraProjection,multiply4,normalized,minus} from '../dist/spatial/math.js'
import {array,arrayType,indexOf,Dictionary} from '../dist/spatial/containers.js'
import {binary,makeValue} from '../dist/spatial/values.js'
import {GDObject} from '../dist/object.js'
import {triangulate} from '../dist/spatial/geometry.js'
import {SpatialGame} from '../dist/spatial/runtime.js'
import {shaderSource} from '../dist/spatial/shader.js'
import {Device} from '../dist/spatial/gpu.js'

function near(actual,expected,epsilon=0.0001){
  if(typeof actual==='number'){
    assert.ok(Math.abs(actual-expected)<epsilon,actual+' != '+expected)
  }else for(const k of Object.keys(expected))near(actual[k],expected[k],epsilon)
}

const angles=new Vector3(-.54,.2,.37),origin=new Vector3(.3,2,6)
// Serialized script constants and scene transforms are column-major, even
// when the first column resembles an axis-angle argument list.
const tilt=-59*Math.PI/180,cs=Math.cos(tilt),sn=Math.sin(tilt)
const columns=[1,0,0,0,cs,sn,0,-sn,cs]
const expectedTilt=Basis.fromAxis(new Vector3(1,0,0),tilt)
near(makeValue('Basis',...columns),expectedTilt)
near(makeValue('Basis',new Vector3(1,0,0),tilt),expectedTilt)
near(makeValue('Transform3D',...columns,.3,2,6),new Transform3D(expectedTilt,origin))
near(makeValue('Basis',0,2,0,-3,0,0,0,0,4).transform(new Vector3(1,2,3)),new Vector3(-6,2,12))
const eye=new Transform3D(Basis.from_euler(angles),origin)
near(eye.basis.get_euler(),angles)
const pose=eye.compose(new Transform3D(Basis.from_scale(new Vector3(2,3,4))))
const pt=new Vector3(4.5,2.5,-7)
near(pose.affine_inverse().transform(pose.transform(pt)),pt)
near(multiply4(pose.matrix(),pose.affine_inverse().matrix()),new Transform3D().matrix())
assert.throws(()=>Basis.from_scale(new Vector3(1,0,1)).inverse(),/Singular/)
for(const size of [new Vector2(432,936),new Vector2(1920,1080)]){
  for(const ortho of [true,false])for(const keepWidth of [true,false]){
    const camera=new CameraProjection(eye,size,ortho,keepWidth,ortho?8:54,.1,200)
    for(const pixel of [new Vector2(),size,size.times(.5),new Vector2(260,480)]){
      const world=camera.project(pixel,4.5)
      near(camera.unproject(world),pixel,.001)
      near(camera.direction(pixel),normalized(minus(world,camera.origin(pixel))))
    }
  }
}
assert.deepEqual(array('PackedByteArray',[256,-1,42]),[0,255,42])
assert.equal(arrayType(array('PackedVector3Array',[pt])),'PackedVector3Array')
assert.equal(indexOf([1,2,3],-1),2)
assert.throws(()=>indexOf([1],2),RangeError)
// Keep the 64-bit reference implementation in tests only. A JS shift masks
// the shift count to five bits, while GDScript keeps six.
const inputs=[0,1,-1,0x80000000,-0x80000001,0x100000001,-0x100000002,Number.MAX_SAFE_INTEGER,Number.MIN_SAFE_INTEGER]
for(const a of inputs){
  const x=BigInt(a)
  for(const b of inputs){
    const y=BigInt(b)
    for(const [op,expected] of [['&',x&y],['|',x|y],['^',x^y]])
      assert.equal(binary(op,a,b),Number(BigInt.asIntN(64,expected)),[a,op,b].join(' '))
  }
  for(const b of [-1,0,1,15,31,32,33,48,62,63,64,127]){
    const shift=BigInt(b&63)
    assert.equal(binary('<<',a,b),Number(BigInt.asIntN(64,x<<shift)),a+' << '+b)
    assert.equal(binary('>>',a,b),Number(x>>shift),a+' >> '+b)
  }
}
assert.throws(()=>binary('<<',2.5,1),RangeError)
const meta=new GDObject()
for(const key of ['_a1','关卡_2','éclair','A\u0301']){
  meta.set_meta(key,42)
  assert.equal(meta.get_meta(key),42)
}
for(const key of ['','1key','a b','a.b','a-b','$a'])assert.throws(()=>meta.set_meta(key,1),TypeError)
assert.equal(JSON.stringify(new Dictionary(['__proto__',42,'plain',3])),'{"__proto__":42,"plain":3}')
const shape=[[0,0],[4,0],[4,4],[2,2],[0,4]].map(([x,y])=>new Vector2(x,y))
assert.equal(triangulate(shape).length,9)
{
  const {CanvasRenderer}=await import('../dist/spatial/canvas-render.js')
  const {Color}=await import('../dist/value.js')
  const white=new Color(1,1,1)
  const gl={enable(){},disable(){},blendFuncSeparate(){}}
  for(const reverse of [false,true])for(const closed of [false,true]){
    const points=[[0,40],[40,40],[40,80],[0,80]].map(p=>new Vector2(...p))
    if(reverse)points.reverse()
    if(closed)points.push(new Vector2(points[0].x,points[0].y))
    const uv=points.map(p=>p.times(1/80))
    const surfaces=[],canvas=new CanvasRenderer({gl,draw(_,draw){surfaces.push(draw.surface)}})
    const drawing=simple()
    drawing.project.lineage.Node2D=['CanvasItem']
    const node=drawing.makeNative('Node2D')
    node._draw=()=>node.$ops.push(
      {name:'draw_colored_polygon',args:[points,white]},
      {name:'draw_colored_polygon',args:[points,white,uv]},
      {name:'draw_polyline',args:[points,white,2]})
    canvas.render({},[{node,color:white,matrix:[1,0,0,1,0,0]}])
    const [fill,textured,line]=surfaces
    assert.equal(fill[12].length,6)
    assert.deepEqual(textured[12],fill[12])
    assert.deepEqual(textured[0],points.slice(0,4).flatMap(p=>[p.x,p.y,0]))
    assert.deepEqual(textured[4],uv.slice(0,4).flatMap(p=>[p.x,p.y]))
    assert.equal(line[12].length,closed?24:18)
    assert.equal(points.length,closed?5:4)
    assert.equal(uv.length,points.length)
  }
}

function simple(){
  const scene={nodes:[{type:'Node3D',path:'.',name:'Root',props:[]},
    {type:'Camera3D',path:'./Main',name:'Main',props:[],owner:'.',unique_name_in_owner:true}],connections:[]}
  const data={project:{fps:60,width:432,height:936,entry:'entry',aspect:'keep',seed:14},
    autoloads:[],scenes:{entry:scene},textures:{},catalog:{},aliases:{},lineage:{},translations:{},dataFiles:{}}
  return new SpatialGame(data,{classes:[],bind:()=>[]}).startGame()
}

const game=simple(),root=game.tree.current_scene,camera=root.get_node('%Main')
assert.equal(game.root.get_camera_3d(),camera)
const other=game.makeNative('Camera3D')
root.add_child(other)
other.make_current()
assert.equal(game.camera,other)
assert.equal(camera.current,false)
other.clear_current()
assert.equal(game.camera,camera)
const sub=game.makeNative('SubViewport'),subCam=game.makeNative('Camera3D')
sub.size=new Vector2(120,80)
sub.add_child(subCam)
root.add_child(sub)
assert.equal(subCam.get_viewport(),sub)
assert.equal(sub.get_camera_3d(),subCam)
assert.equal(game.camera,camera)
near(subCam.get_viewport_rect().size,new Vector2(120,80))
near(subCam.unproject_position(new Vector3(0,0,-2)),new Vector2(60,40))
sub.remove_child(subCam)
assert.equal(sub.get_camera_3d(),null)
assert.equal(subCam.get_viewport(),null)
assert.equal(game.camera,camera)
{
  const preview=simple()
  preview.project.lineage.SubViewportContainer=['Control','CanvasItem']
  const box=preview.makeNative('SubViewportContainer')
  const tall=preview.makeNative('SubViewport'),wide=preview.makeNative('SubViewport')
  preview.tree.current_scene.add_child(box)
  box.stretch=false
  box.add_child(tall)
  tall.size=new Vector2(720,1322)
  preview.step(1/60)
  near(box.get_combined_minimum_size(),tall.size)
  near(box.size,tall.size)
  box.add_child(wide)
  wide.size=new Vector2(800,200)
  preview.step(1/60)
  near(box.size,new Vector2(800,1322))
  tall.size=new Vector2(100,300)
  box.custom_minimum_size=new Vector2(320,400)
  preview.step(1/60)
  near(box.size,new Vector2(800,400))
  box.stretch=true
  preview.step(1/60)
  near(box.size,new Vector2(320,400))
  near(tall.size,box.size)
  near(wide.size,box.size)
}
const parent=game.makeNative('Node3D'),child=game.makeNative('MeshInstance3D')
parent.transform=pose
child.position=pt
parent.add_child(child)
root.add_child(parent)
near(child.global_position,pose.transform(pt))
child.reparent(root,true)
near(child.global_position,pose.transform(pt))
child.position=new Vector3()
child.create_tween().tween_property(child,'position',new Vector3(1,4,2),1)
for(let i=0;i<30;i++)game.step(1/60)
near(child.position,new Vector3(.5,2,1))
assert.equal(simple().frame,0)

{
  const base={path:'res://base.gd',base:'Node2D',methods:{},static:{},access:{},refs:{},
    fields:[],variables:[],signals:[],constants:{PRICE:17,FREE:false}}
  const item={...base,path:'res://item.gd',parent:0,constants:{TINT:{k:'Color',v:[1,0,0,1]}}}
  const data=simple().project
  data.lineage.Node2D=['CanvasItem']
  const world=new SpatialGame(data,{classes:[base,item],bind:()=>[]})
  for(const owner of [world.scripts[1],world.scripts[1].new()]){
    assert.equal(world.get(owner,'PRICE'),17)
    assert.equal(world.get(owner,'FREE'),false)
    assert.equal(world.get(owner,'TINT').r,1)
    assert.throws(()=>world.set(owner,'PRICE',0),/Read-only script constant PRICE/)
    assert.equal(world.get(owner,'PRICE'),17)
    assert.throws(()=>world.get(owner,'MISSING'),/Unknown property/)
  }
  assert.throws(()=>world.get(world.scripts[0].new(),'TINT'),/Unknown property/)
}

const surface=game.makeNative('SurfaceTool')
surface.begin(4)
for(const v of [[0,0],[1,0],[0,1],[1,1]])surface.add_vertex(new Vector3(...v,0))
const mesh=surface.commit().get_surfaces()[0]
assert.deepEqual(mesh[12],[0,1,2,2,1,3])
assert.equal(mesh[1].length,12)
assert.equal(mesh[4].length,8)
const shader=shaderSource('shader_type spatial; instance uniform float amount=1.0; uniform vec3 palette[2]; '+
  'void vertex(){VERTEX.y+=amount;} void fragment(){ALBEDO=palette[0];}')
assert.equal(shader.uniforms.get('amount').instance,true)
assert.equal(shader.uniforms.get('amount').value,1)
assert.ok(shader.vertex.includes('VERTEX.y+=amount'))
assert.ok(shader.fragment.includes('ALBEDO=palette[0]'))
assert.throws(()=>shaderSource('shader_type sky;'),/Expected spatial/)
assert.throws(()=>shaderSource('shader_type spatial; uniform sampler2D maps[2];'),/array declaration/)
assert.throws(()=>shaderSource('shader_type spatial; void fragment(){'),/Missing/)

// TapTap Android exposes vertexAttrib4f but not vertexAttrib3f.
const defaults={}
new Device({
  getParameter:()=>16,pixelStorei(){},frontFace(){},
  vertexAttrib4f:(index,...values)=>{defaults[index]=values}
})
assert.deepEqual(defaults,{1:[0,0,1,1],4:[1,1,1,1],11:[1,0,0,1]})

// Shadow and color passes reuse the same shader program for many materials.
// Inspect writes for consecutive draws where one material omits part of an array.
const writes=[],active=[{name:'amount',size:1},{name:'palette[0]',size:2}]
const gl=new Proxy({
  ACTIVE_UNIFORMS:1,getParameter:()=>16,
  getProgramParameter:(_,key)=>key===1?active.length:true,
  getActiveUniform:(_,index)=>active[index],getUniformLocation:(_,name)=>name,
  uniform3fv:(name,value)=>writes.push([name,value]),uniform1f:(name,value)=>writes.push([name,value])
},{get:(obj,k)=>obj[k]??(()=>({}))})
const device=new Device(gl),frame={width:320,height:240,viewport:[0,0,320,240],time:0}
device.begin()
const draw={surface:mesh,shader,model:eye.matrix(),instance:{amount:3},params:{palette:[pt,pt]}}
device.draw(frame,draw)
device.draw(frame,{...draw,instance:{},params:{amount:4,palette:[new Vector3(1,2,3)]}})
device.draw(frame,{...draw,params:{}})
assert.deepEqual(writes.slice(2),[
  ['amount',1],['palette[0]',[1,2,3,0,0,0]],
  ['amount',3],['palette[0]',[0,0,0,0,0,0]]
])
assert.equal(device.triangles,6)
assert.throws(()=>device.draw(frame,{...draw,surface:{0:[0,0,0],12:[0,1,2]}}),/index out of range/)
device.finish(true)

// Column order must survive both the material API and the device upload.
{
  const mat=game.makeNative('ShaderMaterial')
  mat.shader=game.makeNative('Shader')
  for(const defaults of [false,true]){
    mat.shader.code=`shader_type spatial;
      uniform mat3 basis ${defaults?'= mat3(1.0)':''};
      uniform mat4 pose ${defaults?'= mat4(1.0)':''};
      void vertex(){VERTEX=(pose * vec4(basis * VERTEX,1.0)).xyz;}`
    assert.deepEqual(mat.get_shader_parameter('basis'),new Basis())
    assert.deepEqual(mat.get_shader_parameter('pose'),new Transform3D())
  }
  const basis=new Basis(new Vector3(0,2,0),new Vector3(-3,0,0),new Vector3(0,0,4))
  mat.set_shader_parameter('basis',basis)
  mat.set_shader_parameter('pose',new Transform3D(basis,new Vector3(5,6,7)))
  active.splice(0,active.length,{name:'basis',size:1},{name:'pose',size:1})
  const matrices=[]
  gl.uniformMatrix3fv=gl.uniformMatrix4fv=(name,transpose,values)=>matrices.push([name,transpose,[...values]])
  const cmd={...draw,shader:shaderSource(mat.shader.code),params:mat.$params}
  device.begin()
  device.draw(frame,cmd)
  mat.set_shader_parameter('basis',null)
  mat.set_shader_parameter('pose',null)
  device.draw(frame,cmd)
  assert.deepEqual(matrices,[
    ['basis',false,[0,2,0,-3,0,0,0,0,4]],
    ['pose',false,[0,2,0,0,-3,0,0,0,0,0,4,0,5,6,7,1]],
    ['basis',false,[1,0,0,0,1,0,0,0,1]],
    ['pose',false,[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]]
  ])
  mat.set_shader_parameter('pose',basis)
  assert.throws(()=>device.draw(frame,cmd),/mat4 pose expects Transform3D/)
  device.finish(true)
  for(const decl of ['mat2 offset','mat3 offset[2]','mat4 offset=mat4(2.0)','mat3 offset=mat4(1.0)'])
    assert.throws(()=>shaderSource('shader_type spatial; uniform '+decl+';'),/matrix uniform mat[234] offset/)
}
console.log('PASS spatial transforms, camera projections, subviewports, mesh, tween and shader uniforms')

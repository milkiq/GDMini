import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {Node2D,CanvasLayer,Polygon2D,CanvasModulate,DirectionalLight2D,PointLight2D,
  LightOccluder2D,OccluderPolygon2D,Gradient,GradientTexture1D,GradientTexture2D,Curve,
  CurveTexture,CurveXYZTexture,Color,Vector2,Vector3,Texture2D,CanvasTexture,CanvasItemMaterial,Renderer2D,
  Sprite2D,Viewport2D} from '@gdmini/engine2d'
import {CanvasShadows} from '../dist/light-shadows.js'
import {CanvasLighting} from '../dist/canvas-lighting.js'
import {identity} from '../dist/affine.js'

const v=(x,y)=>new Vector2(x,y)
function near(a,b,epsilon=1e-5){assert.ok(Math.abs(a-b)<epsilon,`${a} vs ${b}`)}
const curve=new Curve()
assert.equal(curve.add_point(v(1,1)),0)
assert.equal(curve.add_point(v(0,0)),0)
curve.set_point_left_mode(1,1)
curve.set_point_right_mode(0,1)
near(curve.sample_baked(.25),.25)
const strip=Object.assign(new CurveTexture(),{curve})
const data=strip.runtimePixels()
assert.equal(data.data[255*4],254)
const xyz=Object.assign(new CurveXYZTexture(),{curve_x:curve,curve_y:curve})
assert.deepEqual(xyz.sample(.25),new Vector3(.25,.25,0))
const copy=strip.duplicate(true)
curve.set_point_value(1,.5)
near(curve.sample_baked(.25),.125)
assert.equal(strip.runtimePixels().data[255*4],127)
assert.notEqual(strip.runtimePixels(),data)
assert.equal(copy.runtimePixels().data[255*4],254)

const gradient=new Gradient()
gradient.set_interpolation_color_space(2)
near(gradient.sample(.5).r,.38857,.0001)
gradient.interpolation_color_space=0
gradient.add_point(.5,new Color(0,1,0))
assert.deepEqual(gradient.get_offsets().slice(),[0,1,.5])
assert.equal(gradient.get_offset(1),.5)
assert.deepEqual(gradient.get_offsets().slice(),[0,.5,1])
assert.deepEqual(gradient.sample(.5),new Color(0,1,0))
const raster=new GradientTexture2D()
assert.equal(raster.gradient,null)
assert.equal(new GradientTexture1D().width,256)
raster.gradient=gradient
raster.set_width(3)
raster.height=1
assert.deepEqual([...raster.runtimePixels().data],[0,0,0,255,0,255,0,255,255,255,255,255])
const pixels=raster.runtimePixels()
assert.equal(raster.runtimePixels(),pixels)
gradient.reverse()
assert.equal(raster.runtimePixels().data[0],255)
raster.fill_to=v(.5,0)
raster.set_repeat(2)
assert.equal(raster.runtimePixels().data[8],255)
assert.equal(raster.duplicate().gradient,gradient)
assert.notEqual(raster.duplicate(true).gradient,gradient)

const layer=new CanvasLayer()
let changes=0
layer.visibility_changed.connect(()=>changes++)
layer.hide()
layer.hide()
layer.show()
assert.equal(changes,2)
layer.follow_viewport_enabled=true
layer.follow_viewport_scale=.5
layer.offset=v(240,272)
assert.deepEqual(layer.get_final_transform().origin,v(120,136))
const square=[v(0,0),v(16,0),v(16,16),v(0,16)]
function polygon(properties={}){return Object.assign(new Polygon2D(),{polygon:square,...properties})}
function draw(node){
  const items=[]
  node.drawCommands(identity,items)
  assert.equal(items.length,1)
  return items[0]
}
const mapped=draw(polygon({texture:new Texture2D('','tile',32,16),uv:square,texture_scale:v(2,1),
  offset:v(4,2),polygons:[[0,1,2],[0,2,3]]}))
assert.deepEqual(mapped.points[0],v(4,2))
assert.equal(mapped.mesh.indices.length,6)
assert.deepEqual(mapped.mesh.uv[2],v(1,1))
for(const outline of [square,[...square].reverse()]){
  const {points,mesh}=draw(polygon({polygon:outline,invert_enabled:true,invert_border:8}))
  let area=0
  for(let i=0;i<mesh.indices.length;i+=3){
    const [a,b,c]=mesh.indices.slice(i,i+3).map(k=>points[k])
    area+=Math.abs((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x))/2
  }
  near(area,32*32-16*16,.001)
}
assert.throws(()=>draw(polygon({polygons:[[0,1,7]]})),/face index/)
console.log('PASS mutable gradients, curve textures, follow layer, textured faces and both polygon windings')

const wall=Object.assign(new LightOccluder2D(),{occluder:Object.assign(new OccluderPolygon2D(),
  {polygon:[v(88,32),v(88,64)],closed:false})})
const point=Object.assign(new PointLight2D(),{shadow_enabled:true,texture:new Texture2D('','point',64,64)})
const sun=Object.assign(new DirectionalLight2D(),{shadow_enabled:true})
const lamps=[{node:point,point:true,x:64,y:48,range:256,shadowRow:-1},
  {node:sun,point:false,x:1,y:0,range:576,shadowRow:-1}]
const atlas=new CanvasShadows(),owner={},screen=v(256,192)
atlas.add(wall,identity)
const shadow=atlas.atlas(screen,owner,lamps)
assert.equal(atlas.atlas(screen,owner,lamps),shadow)
function depth(texture,light,index){
  const {width,height,data}=texture.runtimePixels()
  const k=(Math.floor(height*light.shadowRow)*width+index)*4
  return (data[k]*256+data[k+1])*light.range/65535
}
near(depth(shadow,lamps[0],512),24,.01)
near(depth(shadow,lamps[1],665),376,.01)
assert.equal(depth(shadow,lamps[0],0),256)
lamps[0].x=48
const moved=atlas.atlas(screen,owner,lamps)
assert.notEqual(moved,shadow)
assert.equal(moved.asset,shadow.asset)
near(depth(moved,lamps[0],512),40,.01)
point.shadow_item_cull_mask=2
assert.equal(depth(atlas.atlas(screen,owner,lamps),lamps[0],512),256)

const root=new Node2D(),ambient=Object.assign(new CanvasModulate(),{color:new Color(.1,.2,.3)})
const floor=polygon(),unlit=polygon({material:new CanvasItemMaterial(0,'',1)}),hud=new CanvasLayer()
hud.add_child(polygon())
for(const item of [ambient,floor,point,unlit,hud])root.add_child(item)
const renderer=new Renderer2D(new Viewport2D(256,192))
let frame=renderer.collect(root)
assert.equal(frame[0].effect.values.get('gmCookie0'),point.texture)
assert.equal(frame[0].effect.values.get('gmAmbient'),ambient.color)
for(const command of frame.slice(1)){
  assert.equal(command.effect,undefined)
  assert.deepEqual(command.color,new Color(1,1,1))
}
floor.light_mask=2
frame=renderer.collect(root)
assert.equal(frame[0].effect,undefined)
assert.deepEqual(frame[0].color,ambient.color)
floor.material=new CanvasItemMaterial(0,'',2)
assert.equal(renderer.collect(root)[0].color.a,0)
const clipped=new Node2D(),clip=polygon({clip_children:2})
clip.add_child(polygon())
clipped.add_child(Object.assign(new CanvasModulate(),{color:ambient.color}))
clipped.add_child(clip)
const mask=renderer.collect(clipped)[0]
assert.deepEqual(mask.color,new Color(1,1,1))
assert.deepEqual(mask.mask.items.map(c=>c.color),[ambient.color,ambient.color])
const lighting=new CanvasLighting(screen,clipped)
lighting.add(ambient,identity,0,identity)
const command=draw(polygon())
command.effect={program:{common:'',vertex:'',fragment:'COLOR=vec4(1.);return;',uniforms:[]},values:new Map()}
lighting.apply([{command,layer:0,order:0,z:0}])
assert.equal(command.effect.values.get('gmAmbient'),ambient.color)
assert.ok(command.effect.program.fragment.includes('gmPaint();\nCOLOR*=gmAmbient;'))
console.log('PASS cached point/directional shadow atlas, moving lights, masks and independent canvases')

const pool=new Node2D(),surface=new CanvasTexture()
assert.deepEqual(surface.get_size(),v(1,1))
assert.deepEqual([...surface.runtimePixels().data],[255,255,255,255])
assert.throws(()=>surface.set_normal_texture(surface),/non-nested/)
surface.diffuse_texture=new Texture2D('','diffuse',32,16)
surface.normal_texture=new Texture2D('','normal',32,16)
surface.specular_texture=new Texture2D('','shine',32,16)
surface.specular_shininess=.25
surface.texture_filter=1
const lit=Object.assign(new Sprite2D(),{position:v(16,16),texture:surface,hframes:2,frame:1,flip_h:true})
assert.equal(surface.duplicate().normal_texture,surface.normal_texture)
pool.add_child(lit)
for(let i=0;i<11;i++)pool.add_child(Object.assign(new PointLight2D(),
  {texture:point.texture,position:v(180,16)}))
const inside=Object.assign(new PointLight2D(),{texture:point.texture,position:v(16,16),height:23})
pool.add_child(inside)
const sprite=renderer.collect(pool)[0]
assert.deepEqual(sprite.texture.source,[16,0,16,16])
assert.equal(sprite.sampling,'nearest')
assert.equal(sprite.effect.values.get('gmNormal'),surface.normal_texture)
assert.equal(sprite.effect.values.get('gmSpecular'),surface.specular_texture)
assert.equal(sprite.effect.values.get('gmHeight0'),23)
assert.equal(sprite.effect.values.get('gmAxes').x,-1)
assert.equal(sprite.effect.values.get('gmCookie1'),undefined)
surface.diffuse_texture=new Texture2D('','other',32,16)
surface.normal_texture=null
const changed=renderer.collect(pool)[0]
assert.equal(changed.texture.asset,'other')
assert.equal(changed.effect.values.get('gmNormal'),undefined)
inside.range_z_min=1
assert.equal(renderer.collect(pool)[0].effect,undefined)
console.log('PASS mapped sprites, live diffuse/normal changes, frame flips, z ranges and light culling')

if(process.argv[2]){
  const {createGame}=await import(pathToFileURL(process.argv[2]))
  const game=createGame()
  const trace=game.tree.current_scene.trace
  const stock=JSON.parse(readFileSync(process.argv[3],'utf8'))
  assert.equal(trace.length,stock.length)
  for(let i=0;i<trace.length;i++){
    if(typeof stock[i]==='number')near(trace[i],stock[i])
    else assert.equal(trace[i],stock[i])
  }
  console.log('PASS 2D light, gradient, polygon, particle and layer GDScript API against Godot 4.8')
}

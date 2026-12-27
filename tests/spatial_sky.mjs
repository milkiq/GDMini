import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {Vector2,Vector3,Color} from '../dist/value.js'
import {CameraProjection,Transform3D} from '../dist/spatial/math.js'
import {skyFrame} from '../dist/spatial/sky-render.js'
import {SpatialGame} from '../dist/spatial/runtime.js'
import {HDRTexture,uploadHDR} from '../dist/spatial/hdr.js'
import {toneParameters} from '../dist/spatial/tonemap.js'

const scene={nodes:[{name:'Scene',path:'.',type:'Node3D',props:[]}],connections:[]}
const game=new SpatialGame({
  project:{fps:60,entry:'scene',width:800,height:600},autoloads:[],scenes:{scene},lineage:{},
  textures:{},catalog:{},aliases:{},translations:{},dataFiles:{}
},{classes:[],bind:()=>[]}).startGame()
const make=(name,props={})=>Object.assign(game.makeNative(name),props)
const camera=new CameraProjection(new Transform3D(),new Vector2(800,600),false,false,90,.1,100)
const sky=make('Sky'),material=make('ProceduralSkyMaterial')
const env=make('Environment',{sky,background_mode:2})
assert.deepEqual(toneParameters(env),[0,1,0,0])
env.set_tonemapper(1)
env.set_tonemap_white(2)
assert.deepEqual(toneParameters(env),[1,.25,0,0])
env.set_tonemap_white(.5)
assert.equal(toneParameters(env)[1],1)
env.set_tonemapper(2)
assert.ok(Math.abs(toneParameters(env)[1]*(.942/1.54-1/30)-1)<1e-7)
env.set_tonemapper(3)
assert.ok(Math.abs(toneParameters(env)[1]*((1.8*(1.8+.0245786)-.000090537)/(1.8*(1.8*.983729+.432951)+.238081))-1)<1e-7)
env.set_tonemapper(4)
env.set_tonemap_agx_white(1)
env.set_tonemap_agx_contrast(1.2)
const [,contrast,toe,shoulder]=toneParameters(env)
assert.equal(contrast,1.2)
assert.ok(Math.abs(.18**contrast/(.18**contrast+toe)-.18)<1e-7)
assert.ok(Math.abs(1.82*contrast*(1+1.82/shoulder)/(1+1.82*contrast)-1)<1e-7)
env.set_tonemapper(0)
const lights=[make('DirectionalLight3D',{sky_mode:1}),make('DirectionalLight3D',{layers:2}),
  make('OmniLight3D'),make('DirectionalLight3D',{editor_only:true}),make('DirectionalLight3D',{sky_mode:2})]
assert.equal(sky.get_material(),null)
assert.throws(()=>sky.set_material(make('ShaderMaterial')),/Expected/)
sky.set_material(material)
assert.equal(sky.duplicate().get_material(),material)
assert.notEqual(sky.duplicate(true).get_material(),material)
const frame={}
skyFrame(frame,env,camera,lights,1)
assert.equal(frame.sky.data.length,80)
assert.equal(frame.sky.data[27],1)
assert.deepEqual(frame.sky.data.slice(0,4),[1,1,1,1])
assert.ok(Math.abs(frame.sky.data[68]-4/3)<.00001)
skyFrame(frame,env,camera,lights.concat(Array(8).fill(lights[4])),1)
assert.equal(frame.sky.data[27],4)
env.set_reflection_source(1)
env.set_ambient_light_sky_contribution(.6)
env.set_sky_rotation(new Vector3(0,Math.PI/2,0))
env.set_sky_custom_fov(60)
const panorama=make('PanoramaSkyMaterial',{panorama:make('Texture2D')})
panorama.set_filtering_enabled(false)
sky.set_material(panorama)
skyFrame(frame,env,camera,[],1)
assert.equal(frame.sky.nearest,true)
assert.equal(frame.sky.texture,panorama.panorama)
assert.deepEqual(frame.sky.data.slice(0,4),[2,.6,0,1])
assert.ok(Math.abs(frame.sky.data[69]-Math.tan(Math.PI/6))<.00001)
assert.equal(frame.sky.data[6],-1)
const bytes=new Uint8Array(44)
for(let i=0;i<bytes.length;i+=4)bytes.set([0,33,0,145],i) // Godot Color(4, 0.25, 1)
const hdr=Object.assign(new HDRTexture(game,'Texture2D'),{width:4,height:2,$image:{rgba8:bytes}})
const raw=hdr.get_image()
assert.equal(raw.get_format(),16)
assert.deepEqual(raw.get_pixel(2,1),new Color(4,.25,1))
raw.set_pixel(2,1,new Color(.125,2,4))
assert.deepEqual(raw.get_pixel(2,1),new Color(.125,2,4))
assert.deepEqual(hdr.get_image().get_pixel(2,1),new Color(4,.25,1))
raw.convert(5)
assert.equal(raw.get_format(),5)
assert.equal(raw.get_pixel(2,1).b,1)
const levels=[]
const gl={texImage2D(_t,level,_f,w,h,_border,_format,_type,values){
  levels.push([level,w,h,values.length])
  assert.equal(values[0],0x91002100)
}}
uploadHDR(gl,hdr,bytes)
assert.deepEqual(levels,[[0,4,2,8],[1,2,1,2],[2,1,1,1]])
assert.throws(()=>uploadHDR(gl,hdr,bytes.subarray(0,40)),/mip chain/)
console.log('PASS Sky resources, camera FOV, ambient and reflection sources, light selection and panorama')

if(process.argv[2]){
  const {createGame}=await import(pathToFileURL(process.argv[2]))
  const runtime=createGame().startGame()
  const trace=runtime.tree.current_scene.trace
  const actual=JSON.parse(readFileSync(process.argv[3],'utf8'))
  assert.equal(trace.length,actual.length)
  for(let i=0;i<trace.length;i++){
    if(typeof actual[i]==='number')assert.ok(Math.abs(trace[i]-actual[i])<.00001,i+' '+trace[i]+' vs '+actual[i])
    else assert.equal(trace[i],actual[i])
  }
  console.log('PASS sky material defaults, methods, imported texture and GDScript against Godot 4.8')
}

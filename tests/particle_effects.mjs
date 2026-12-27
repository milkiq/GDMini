import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {buildSync} from 'esbuild'
import {CPUParticles2D,GPUParticles2D,ParticleProcessMaterial,CurveTexture,Curve,Gradient,GradientTexture1D,Color,Vector2,Vector3,
  Transform2D,Texture2D,CanvasItemMaterial} from '@gdmini/engine2d'
import {internalStep} from '../dist/tree.js'

const emitter=new GPUParticles2D()
const params=emitter.process_material=new ParticleProcessMaterial()
assert.equal(params.particle_flag_disable_z,true)
assert.deepEqual(params.gravity,new Vector3(0,98))
params.gravity=new Vector3()
params.spread=0
params.initial_velocity=new Vector2(8,8)
assert.equal(params.get_param_min(0),8)
params.set_param_max(0,12)
assert.deepEqual(params.initial_velocity,new Vector2(8,12))
params.emission_shape=3
params.emission_box_extents=new Vector3(16,16,1)
params.color_ramp=new GradientTexture1D('','',8,new Gradient())
params.scale_curve=Object.assign(new CurveTexture(),{curve:new Curve('',[[0,.25,0,0,0,0],[1,1,0,0,0,0]])})
Object.assign(emitter,{amount:6,lifetime:1,one_shot:true,explosiveness:1,amount_ratio:.5,preprocess:.25,
  use_fixed_seed:true,seed:51,speed_scale:0,fixed_fps:32,local_coords:true})
const tick=(node=emitter,dt=1/32)=>node[internalStep](false,dt)
function draw(node=emitter){
  const commands=[]
  node.drawCommands(node.screenMatrix(),commands)
  return commands
}
tick()
const start=draw()
assert.equal(start.length,3)
assert.ok(start[0].transform[0]>.25&&start[0].transform[0]<.5)
assert.ok(Math.abs(start[0].color.g-.25)<1e-4)
assert.deepEqual(draw(),start)
emitter.restart(true)
tick()
assert.deepEqual(draw(),start)
emitter.seed=27
emitter.restart(true)
tick()
assert.notDeepEqual(draw(),start)
let finished=0
emitter.finished.connect(()=>finished++)
emitter.request_particles_process(.75)
tick()
assert.equal(emitter.emitting,false)
assert.equal(finished,1)
assert.equal(draw().length,0)
tick()
assert.equal(finished,1)
const manual=new GPUParticles2D()
Object.assign(manual,{emitting:false,local_coords:true,texture:new Texture2D('','sheet',32,16),
  material:new CanvasItemMaterial(0,'',0,[2,1,false])})
manual.emit_particle(new Transform2D(0,new Vector2(12,20)),new Vector2(2,0),new Color(1,0,0),new Color(0,0,.75),31)
const image=draw(manual)[0]
assert.deepEqual(image.texture.source,[16,0,16,16])
assert.deepEqual(image.tint,new Color(1,0,0))
assert.deepEqual(manual.capture_rect().size,new Vector2(16,16))
assert.deepEqual(manual.capture_rect().position,new Vector2(4,12))
tick(manual,.5)
assert.ok(Math.abs(draw(manual)[0].transform[4]-13)<1e-4)
assert.throws(()=>{emitter.process_material=new CanvasItemMaterial()},/ParticleProcessMaterial/)
const accelerated=new GPUParticles2D()
const accel=accelerated.process_material=new ParticleProcessMaterial()
const flat=(n)=>Object.assign(new CurveTexture(),{curve:new Curve('',[[0,n,0,0,0,0],[1,n,0,0,0,0]],0,1,0,n)})
Object.assign(accel,{gravity:new Vector3(),spread:0,initial_velocity:new Vector2(40,40),
  velocity_limit_curve:flat(8),scale:new Vector2(7,7),use_scale_3d:true,
  scale_3d_min:new Vector3(2,4,1),scale_3d_max:new Vector3(2,4,1)})
accel.set_param(17,new Vector2(0,16))
accel.set_param_texture(17,Object.assign(new CurveTexture(),{curve:new Curve('',[[0,0,1,1,1,1],[1,1,1,1,1,1]])}))
Object.assign(accelerated,{local_coords:true,amount:1,fixed_fps:0,texture:new Texture2D('','dot',1,1)})
tick(accelerated,.25)
const pose=()=>draw(accelerated)[0].transform.map(n=>+n.toFixed(5))
assert.deepEqual(pose(),[1,0,0,2,2,0])
accel.velocity_limit_curve=null
tick(accelerated,.25)
assert.deepEqual(pose(),[2,0,0,4,12,0])
const cpu=new CPUParticles2D()
cpu.convert_from_particles(emitter)
assert.equal(cpu.get_param_min(0),8)
assert.equal(cpu.get_param_max(0),12)
assert.equal(cpu.get_param_curve(8),params.scale_curve.curve)
assert.equal(cpu.get_color_ramp(),params.color_ramp.gradient)
assert.deepEqual(cpu.emission_rect_extents,new Vector2(16,16))
cpu.set_param_min(6,7.5)
assert.equal(cpu.get_param_max(6),7.5)
cpu.set_param_max(6,0)
assert.equal(cpu.get_param_min(6),0)
cpu.emission_points=[new Vector2(1,2)]
const points=cpu.get_emission_points()
points.length=0
assert.equal(cpu.emission_points.length,1)
console.log('PASS 2D particle curves, seeds, one-shot, manual emission, sprite sheet and GPU-to-CPU conversion')

if(process.argv[2]){
  const root=resolve(process.argv[2]),module=resolve(root,'game.mjs')
  const {createGame}=await import(pathToFileURL(module))
  const sim=createGame()
  const trace=sim.tree.current_scene.trace
  assert.deepEqual(trace,JSON.parse(readFileSync(process.argv[3],'utf8')))
  console.log('PASS GPUParticles2D and ParticleProcessMaterial GDScript against Godot 4.8')
  if(process.argv.includes('--chrome'))await render(root,module)
}

async function render(root,module){
  const home=fileURLToPath(new URL('../',import.meta.url))
  const require=createRequire(resolve(home,'compat/package.json'))
  const {chromium}=require(process.env.PW_CORE||'playwright-core')
  const bundle=buildSync({alias:{'@gdmini/engine2d':resolve(home,'dist/index.js'),game:module},
    platform:'browser',format:'iife',target:'es2020',bundle:true,write:false,
    stdin:{resolveDir:home,contents:`import * as game from 'game'
      import {canvasTarget} from './hosts/canvas.mjs'
      window.particleFixture={game,canvasTarget}`}}).outputFiles[0].text
  const browser=await chromium.launch({headless:true,
    executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args:['--use-angle=swiftshader','--disable-background-networking']})
  try{
    const page=await browser.newPage()
    await page.route('**/*',r=>{
      const url=new URL(r.request().url())
      if(url.origin!=='https://particles.test')return r.abort()
      if(url.pathname==='/')return r.fulfill({contentType:'text/html',body:'<!doctype html><title>Particles</title>'})
      if(!/^\/assets\/[a-f0-9]{64}\.png$/.test(url.pathname))return r.abort()
      return r.fulfill({contentType:'image/png',path:resolve(root,url.pathname.slice(1))})
    })
    await page.goto('https://particles.test/')
    await page.addScriptTag({content:bundle})
    const shots=await page.evaluate(async()=>{
      const {game,canvasTarget}=window.particleFixture
      const shots=[]
      for(const gpu of [false,true]){
        window.GDMINI_WEBGL2=gpu
        const screen=document.createElement('canvas')
        screen.width=game.config.width;screen.height=game.config.height
        const target=canvasTarget(screen,()=>new Image(),game.config,()=>document.createElement('canvas'))
        await Promise.all(game.assets.map(key=>target.loadImage(key)))
        const sim=game.createGame(),frame=sim.frame(1/60)
        target.present(frame)
        const reader=document.createElement('canvas').getContext('2d')
        reader.drawImage(screen,0,0)
        shots.push([[32,32],[80,32],[16,32],[100,32],[160,64]].map(([x,y])=>[...reader.getImageData(x,y,1,1).data].slice(0,3)))
        if(gpu&&screen.getContext('webgl2').getError())throw Error('WebGL error')
        target.dispose()
      }
      return shots
    })
    for(const shot of shots){
      assert.deepEqual(shot.slice(0,4),[[0,255,0],[20,140,245],[0,0,0],[0,0,0]])
      assert.ok(shot[4].every((c,i)=>Math.abs(c-[12,120,0][i])<=1),JSON.stringify(shot))
    }
    console.log('PASS actual Canvas2D and WebGL2 particle movement, color ramp and sprite sheet')
  }finally{await browser.close()}
}

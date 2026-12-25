import assert from 'node:assert/strict'
import {buildSync} from 'esbuild'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'

const home=fileURLToPath(new URL('../',import.meta.url))
const work=resolve(process.argv[2])
const shared={alias:{'@gdmini/engine2d':resolve(process.env.GDMINI_DIST??'dist','index.js'),
  game:resolve(work,'gradient.mjs')},target:'es2020',bundle:true,minify:true}
const module=resolve(work,'gradient-probe.mjs')
buildSync({...shared,stdin:{resolveDir:home,contents:'export * from "game"; export {Color,Gradient,GradientTexture2D,AtlasTexture} from "@gdmini/engine2d"'},
  platform:'neutral',format:'esm',outfile:module})
const api=await import(pathToFileURL(module))
const scene=api.createGame().tree.current_scene
const images=['A','B','C','D'].map(n=>scene.get_node(n).texture)
for(const t of images){
  assert.ok(t instanceof api.GradientTexture2D)
  assert.equal(t.gradient,images[0].gradient)
  assert.equal(t.runtimePixels(),undefined)
}
let worst=0,checks=0
const last=new Map()
const atlas=new api.AtlasTexture(images[0],[0,0,16,16])
for(const [label,color] of [['ramp'],['flat',[.2,.4,.8,1]],['alpha',[.9,.3,.7,.5]]]){
  if(color)scene.repaint(new api.Color(...color))
  else scene.highlight()
  for(const [i,t] of images.entries()){
    const expected=readFileSync(resolve(work,'gradient-probe/.godot',label+'-'+'ABCD'[i]+'.rgba'))
    const frame=t.runtimePixels()
    assert.equal(t.runtimePixels(),frame)
    assert.notEqual(last.get(t),frame)
    last.set(t,frame)
    assert.equal(frame.data.length,expected.length)
    for(let j=0;j<expected.length;j++){
      const error=Math.abs(expected[j]-frame.data[j])
      assert.ok(error<=1,'gradient '+i+' '+label+' channel '+j+' got '+frame.data[j]+' expected '+expected[j])
      worst=Math.max(worst,error)
      checks++
    }
  }
  assert.equal(atlas.runtimePixels(),images[0].runtimePixels())
}
const ramp=images[0].gradient
assert.equal(ramp.get_point_count(),1)
assert.throws(()=>{ramp.colors=[1,2,3]})
const copy=ramp.colors
copy.length=0
assert.equal(ramp.get_point_count(),1)
images[1].gradient=new api.Gradient()
assert.notEqual(images[1].runtimePixels(),last.get(images[1]))
assert.equal(images[0].runtimePixels(),last.get(images[0]))
console.log('GradientTexture2D stock channels:',checks,'max delta:',worst)
if(process.argv.includes('--native-window'))await browserCheck()

async function browserCheck(){
  const require=createRequire(resolve(home,'compat/package.json'))
  const {chromium}=require(process.env.PW_CORE||'playwright-core')
  const bundle=buildSync({...shared,platform:'browser',format:'iife',write:false,
    stdin:{resolveDir:home,contents:'import * as game from "game";import {Color} from "@gdmini/engine2d";'+
      'import {canvasTarget} from "./hosts/canvas.mjs";window.gradientProbe={game,Color,canvasTarget}'}}).outputFiles[0].text
  const browser=await chromium.launch({headless:true,
    executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args:['--use-angle=swiftshader','--disable-background-networking']})
  try{
    const page=await browser.newPage()
    await page.route('**/*',route=>{
      const url=new URL(route.request().url())
      if(url.origin!=='https://colors.test')return route.abort()
      if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Gradient test</title>'})
      if(!/^\/assets\/[a-f0-9]{64}\.png$/.test(url.pathname))return route.abort()
      return route.fulfill({contentType:'image/png',path:resolve(work,url.pathname.slice(1))})
    })
    await page.goto('https://colors.test/')
    await page.addScriptTag({content:bundle})
    const captures=await page.evaluate(async()=>{
      const {game,Color,canvasTarget}=window.gradientProbe
      const captures=[]
      for(const webgl of [false,true]){
        window.GDMINI_WEBGL2=webgl
        const screen=document.createElement('canvas')
        screen.width=128;screen.height=32
        const host=canvasTarget(screen,()=>new Image(),game.config,()=>document.createElement('canvas'))
        await Promise.all(game.assets.map(k=>host.loadImage(k)))
        const sim=game.createGame(),scene=sim.tree.current_scene
        const resolve=document.createElement('canvas').getContext('2d')
        host.present(sim.frame(1/60))
        for(const color of [[.2,.4,.8,1],[.9,.3,.7,.5],[.2,.4,.8,1]]){
          scene.repaint(new Color(...color))
          const commands=sim.frame(1/60)
          host.present(commands)
          resolve.drawImage(screen,0,0)
          for(let x=16;x<128;x+=32)captures.push([...resolve.getImageData(x,16,1,1).data])
        }
        for(const key of game.assets)host.releaseImage(key)
        host.dispose()
      }
      return captures
    })
    assert.equal(captures.length,24)
    for(const [i,rgba] of captures.entries()){
      const target=Math.floor(i/4)%3===1?[115,38,89,255]:[51,102,204,255]
      assert.ok(rgba.every((channel,j)=>Math.abs(channel-target[j])<=2),'dynamic render '+i+' got '+rgba+' expected '+target)
    }
    console.log('Canvas2D and WebGL2 repaint checks:',captures.length)
  }finally{await browser.close()}
}

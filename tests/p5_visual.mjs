// Run a trusted test driver against the actual public module. Use the same
// production canvasTarget as each host; the driver controls only input and time.
import {buildSync} from 'esbuild'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs'
import {resolve,relative} from 'node:path'
import assert from 'node:assert/strict'
const home=fileURLToPath(new URL('../',import.meta.url))
const require=createRequire(resolve(home,'compat/package.json'))
const {chromium}=require(process.env.PW_CORE||'playwright-core')
const [payload,dest,driver,steps]=process.argv.slice(2).map(x=>resolve(x))
const script=readFileSync(driver,'utf8'),actions=readFileSync(steps,'utf8')
const labels=JSON.parse(actions)
const browser=await chromium.launch({headless:true,
  executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--disable-background-networking']})
try{
  for(const backend of ['canvas2d','webgl2']){
    const text=buildSync({
      stdin:{resolveDir:home,contents:`
        import * as pkg from 'exported'
        import {canvasTarget} from './hosts/canvas.mjs'
        window.capture=async actions=>{
          const surface=()=>document.createElement('canvas')
          const screen=surface()
          screen.width=pkg.config.width
          screen.height=pkg.config.height
          const target=canvasTarget(screen,()=>new Image(),pkg.config,surface)
          await Promise.all(pkg.assets.map(k=>target.loadImage(k)))
          const shots=[],process={argv:['',actions]}
          const gl=GDMINI_WEBGL2?screen.getContext('webgl2'):null
          if(GDMINI_WEBGL2?!gl:!screen.getContext('2d'))throw Error('Wrong renderer')
          const present=(index,label,commands)=>{
            if(index!==shots.length)throw Error('Missing event '+index)
            target.present(commands)
            shots.push({label,src:screen.toDataURL('image/png').split(',')[1]})
            if(gl&&gl.getError()!==gl.NO_ERROR)throw Error('WebGL2 failure')
          }
          let state=null
          const console={log:v=>{state=JSON.parse(v)}}
          ${script}
          target.dispose()
          return {state,shots}
        }
      `},
      alias:{'exported':resolve(payload,'game.mjs'),'@gdmini/engine2d':resolve(home,'dist/index.js')},
      define:{GDMINI_WEBGL2:JSON.stringify(backend==='webgl2')},
      bundle:true,platform:'browser',target:'es2020',format:'iife',write:false
    }).outputFiles[0].text
    const page=await browser.newPage(),errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.route('**/*',route=>{
      const u=new URL(route.request().url())
      if(u.origin!=='https://p5.test')return route.abort()
      if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html>'})
      const f=resolve(payload,u.pathname.slice(1))
      if(relative(payload,f).startsWith('..')||!existsSync(f))return route.abort()
      return route.fulfill({path:f})
    })
    await page.goto('https://p5.test/')
    await page.addScriptTag({content:text})
    const {shots,state}=await page.evaluate(data=>window.capture(data),actions)
    assert.equal(shots.length,labels.length+1)
    assert.deepEqual(shots.map(s=>s.label),['ready',...labels.map(step=>step[0])])
    assert.deepEqual(errors,[])
    const folder=resolve(dest,backend)
    mkdirSync(folder,{recursive:true})
    shots.forEach((s,i)=>writeFileSync(resolve(folder,'event-'+String(i).padStart(3,'0')+'.png'),Buffer.from(s.src,'base64')))
    writeFileSync(resolve(folder,'states.json'),JSON.stringify(state))
    await page.close()
  }
}finally{await browser.close()}

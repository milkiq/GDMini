// Browser driver for a single generated package, possibly several display profiles.
const assert=require('node:assert/strict')
const path=require('node:path')
const fs=require('node:fs')
const {buildSync}=require('esbuild')
const {chromium}=require(process.env.PW_CORE||'playwright-core')
const [work,configFile]=process.argv.slice(2)
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'))
const write=(file,data)=>fs.writeFileSync(file,JSON.stringify(data,null,2)+'\n')
const home=path.resolve(__dirname,'..')
const payload=path.join(work,'payload')
const jobs=read(configFile)
const plan=read(path.join(work,'report','linked.json'))
const embedded=path.join(work,'report/image-urls.json')
const generated=path.join(work,'report','generated.mjs')
const probe=buildSync({
  absWorkingDir:home,entryPoints:[path.join(__dirname,'probe.mjs')],write:false,
  alias:{'@gdmini/engine2d':path.join(home,'dist/index.js'),'generated-game':generated},
  bundle:true,platform:'neutral',format:'iife',target:'es2020',minify:true,legalComments:'none',
  define:{GDMINI_IMAGES:fs.existsSync(embedded)?fs.readFileSync(embedded,'utf8'):'null',
          GDMINI_ZONES:JSON.stringify(plan.features.some(f=>f.id==='zones')),
          GDMINI_TINT:JSON.stringify(plan.features.some(f=>f.id==='tint')),
          GDMINI_GAMEPAD:JSON.stringify(Object.values(plan.actions).some(a=>a.events.some(e=>['axis','pad'].includes(e.kind)))),
          GDMINI_TOUCH:JSON.stringify(plan.features.some(f=>f.id==='touch')),
          GDMINI_ACTIONS:JSON.stringify(plan.features.some(f=>f.id==='actions'))}
}).outputFiles[0].contents
const origin='https://gdmini.test'

function environment({spec,fault}){
  window.plan=spec
  // Synthesize standard controller snapshots at the browser API, not engine actions.
  const devices=[]
  if(spec.pads)Object.defineProperty(navigator,'getGamepads',{value:()=>devices})
  window.inject=fault
  window.rafQueue=[]
  window.timestamps=[]
  window.requestAnimationFrame=fn=>window.rafQueue.push(fn)
  let current=0,previous,afterEvent=false
  window.step=n=>{
    current=n
    for(const [f,id,type,index,v] of spec.pads??[]){
      if(n!==f)continue
      const pad=devices[id]??={connected:true,mapping:'standard',index:id,
        axes:Array(4).fill(0),buttons:Array.from({length:17},()=>({value:0,pressed:false}))}
      if(type==='axis')pad.axes[index]=v
      else{
        const physical=[0,1,2,3,8,16,9,10,11,4,5,12,13,14,15][index]
        pad.buttons[physical]={value:v,pressed:!!v}
      }
    }
    if(window.rafQueue.length!==1)throw Error('Unexpected frame queue at '+n)
    const time=spec.times_ms?.[n]??n*1000/spec.render_hz
    window.rafQueue.shift()(time)
    if(n>0)window.timestamps.push(time)
    const signal=n>0&&window.probe?.end()
    const sparse=n>0&&window.probe&&spec.behavior?.snapshots==='events'
    const selected=spec.capture.includes(n)||sparse&&(signal||afterEvent)
    if(!sparse&&!selected)return []
    const image=document.querySelector('canvas').toDataURL('image/png').split(',')[1]
    const shots=selected?[[n,image]]:[]
    if(sparse){
      if(signal&&previous)shots.unshift([n-1,previous])
      previous=image
      afterEvent=signal
    }
    return shots
  }
  // Probe the previous exported image, independently of the scene and viewport
  // implementation. Pointer coordinates are always sent through the browser.
  window.pickTarget=cmd=>{
    const canvas=document.querySelector('canvas'),{width:w,height:h}=canvas
    const {rgb,tolerance}=spec.target
    const data=canvas.getContext('2d').getImageData(0,0,w,h).data
    let l=w,t=h,r=0,b=0
    for(let i=0;i<w*h;i++){
      const k=i*4
      if(Math.abs(data[k]-rgb[0])>tolerance||Math.abs(data[k+1]-rgb[1])>tolerance||
         Math.abs(data[k+2]-rgb[2])>tolerance||data[k+3]!==255)continue
      const x=i%w,y=(i/w)|0
      l=Math.min(l,x);t=Math.min(t,y);r=Math.max(r,x+1);b=Math.max(b,y+1)
    }
    if(l>=r||t>=b)throw Error('No visible hit target')
    const box=canvas.getBoundingClientRect()
    const ratios={left:0,inner_right:31/32,right:1,outer:33/32}
    const x=l+(r-l)*(ratios[cmd.aim]??.5)
    const y=cmd.aim==='bottom'?b:(t+b)/2
    const screen=cmd.aim==='bar'?cmd.screen:[box.left+x*box.width/w,box.top+y*box.height/h]
    return {frame:cmd.frame,aim:cmd.aim,down:cmd.down,box:[l,t,r,b],screen}
  }
  if(fault?.kind==='shift'||fault?.kind==='desync'){
    const transform=CanvasRenderingContext2D.prototype.transform
    CanvasRenderingContext2D.prototype.transform=function(a,b,c,d,x,y){
      const offset=fault.kind==='shift'||current===fault.frame?fault.x:0
      return transform.call(this,a,b,c,d,x+offset,y)
    }
  }else if(fault?.kind==='clip'){
    const rect=CanvasRenderingContext2D.prototype.rect
    CanvasRenderingContext2D.prototype.rect=function(x,y,w,h){
      const root=x===0&&y===0&&w===spec.size[0]&&h===spec.size[1]
      return rect.call(this,x,y,root?w:w+fault.width_delta,h)
    }
  }else if(fault?.kind==='sampler'){
    const draw=CanvasRenderingContext2D.prototype.drawImage
    CanvasRenderingContext2D.prototype.drawImage=function(...args){
      this.imageSmoothingEnabled=false
      return draw.apply(this,args)
    }
  }else if(fault?.kind==='seam'){
    const draw=CanvasRenderingContext2D.prototype.drawImage
    CanvasRenderingContext2D.prototype.drawImage=function(...args){
      this.save()
      const m=this.getTransform()
      this.resetTransform()
      this.beginPath()
      this.rect(0,0,this.canvas.width,this.canvas.height)
      this.rect(...fault.clip)
      this.clip('evenodd')
      this.setTransform(m)
      draw.apply(this,args)
      this.restore()
    }
  }
}

async function replay(browser,job,mode){
  const {spec,dest}=job
  const sparse=spec.behavior?.snapshots==='events'
  const capture=[]
  const observe=mode!=='export',fault=mode==='fault'?spec.fault:null
  const [width,height]=spec.screen
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:spec.dpr,serviceWorkers:'block'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(7000)
  const folder=path.join(dest,fault?'fault':'js')
  fs.mkdirSync(folder,{recursive:true})
  try{
    await page.addInitScript(environment,{spec,fault})
    await page.route('**/*',route=>{
      const url=new URL(route.request().url())
      if(url.origin!==origin||!/^\/(index\.html|game\.js|assets\/[a-f0-9]{64}\.png)$/.test(url.pathname)){
        errors.push('Unexpected request '+url.pathname)
        return route.abort()
      }
      if(observe&&url.pathname==='/game.js')return route.fulfill({contentType:'text/javascript',body:Buffer.from(probe)})
      return route.fulfill({path:path.join(payload,url.pathname.slice(1))})
    })
    await page.goto(origin+'/index.html')
    await page.waitForFunction(()=>window.rafQueue.length||!document.querySelector('pre').hidden,null,{polling:20})
    assert.equal(await page.locator('pre').innerText(),'')
    await page.evaluate(()=>window.step(0))
    const inputs=[],picks=[]
    for(let frame=1;frame<=spec.frames;frame++){
      if(observe)await page.evaluate(n=>window.probe.begin(n),frame)
      for(const cmd of (spec.keys??[]).filter(c=>c.frame===frame)){
        if(spec.behavior)inputs.push({frame,at_ms:await page.evaluate(()=>window.timestamps.at(-1)??0),down:cmd.down,code:cmd.code})
        if(cmd.down)await page.keyboard.down(cmd.key)
        else await page.keyboard.up(cmd.key)
      }
      for(const cmd of spec.inputs.filter(c=>c.frame===frame)){
        if(spec.behavior)inputs.push({frame,at_ms:await page.evaluate(()=>window.timestamps.at(-1)??0),down:cmd.down})
        const pick=cmd.aim?await page.evaluate(c=>window.pickTarget(c),cmd):null
        if(pick)picks.push(pick)
        const coords=pick?.screen??cmd.screen
        await page.mouse.move(...coords)
        if(cmd.down)await page.mouse.down()
        else {
          if(cmd.cancel)await page.evaluate(([clientX,clientY])=>{
            document.querySelector('canvas').dispatchEvent(new PointerEvent('pointercancel',{clientX,clientY,pointerId:1}))
          },coords)
          await page.mouse.up()
        }
      }
      const shots=await page.evaluate(n=>window.step(n),frame)
      for(const [id,png] of shots){
        if(capture.at(-1)===id)continue
        capture.push(id)
        const bytes=Buffer.from(png,'base64')
        const file=path.join(folder,'frame-'+String(id).padStart(4,'0')+'.png')
        if(mode===(sparse?'export':'observe'))assert(bytes.equals(fs.readFileSync(file)),'Observer changed output at frame '+frame)
        else fs.writeFileSync(file,bytes)
      }
    }
    assert.equal(await page.locator('pre').innerText(),'')
    assert.deepEqual(errors,[])
    if(observe){
      const data=await page.evaluate(()=>window.probe.result())
      if(spec.behavior)write(path.join(folder,'timeline.json'),{inputs,present_ms:await page.evaluate(()=>window.timestamps)})
      for(const [k,v] of Object.entries(data))write(path.join(folder,k+'.json'),v)
      write(path.join(folder,'environment.json'),{driver:'canvas2d',browser:browser.version(),
        platform:process.platform,arch:process.arch,screen:spec.screen,dpr:spec.dpr,
        ...(picks.length?{picks}:{}),color:'srgb',clock:'requestAnimationFrame',observerVerified:!fault})
    }
    return capture
  }finally{await page.close()}
}
async function main(){
  const browser=await chromium.launch({headless:true,
    executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args:['--disable-background-networking','--disable-sync','--no-first-run',
          '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--force-color-profile=srgb']})
  try{
    for(const job of jobs){
      try{
        if(job.spec.behavior?.snapshots==='events'){
          const capture=await replay(browser,job,'observe')
          await replay(browser,{...job,spec:{...job.spec,capture}},'export')
        }else{
          await replay(browser,job,'export')
          await replay(browser,job,'observe')
        }
        if(job.spec.fault)await replay(browser,job,'fault')
      }catch(e){
        fs.writeFileSync(path.join(job.dest,'browser-error.txt'),String(e.stack||e))
        process.exitCode=1
      }
    }
  }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})

// The reference and collector share no JS state. All playback runs use the real host.
'use strict'
const assert=require('node:assert/strict')
const crypto=require('node:crypto')
const fs=require('node:fs')
const path=require('node:path')
const {build}=require('esbuild')
const {chromium}=require(process.env.PW_CORE||'playwright-core')
const home=path.resolve(__dirname,'..')
const origin='https://gdmini.test'
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'))
const write=(file,data)=>fs.writeFileSync(file,JSON.stringify(data,null,2)+'\n')
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex')

async function buildObserver(work){
  const entry=path.join(__dirname,'probe.mjs')
  const plan=read(path.join(work,'report','linked.json'))
  const result=await build({
    absWorkingDir:home,entryPoints:[entry],write:false,
    alias:{'@gdmini/engine2d':path.join(home,'dist/index.js'),
           'generated-game':path.join(work,'report','generated.mjs')},
    bundle:true,platform:'neutral',format:'iife',target:'es2020',minify:true,legalComments:'none',
    plugins:[{name:'draw-faults',setup(b){
      b.onResolve({filter:/^\.\.\/hosts\/browser\.mjs$/},args=>{
        if(args.importer===entry)return {path:path.join(__dirname,'p5_faults.mjs')}
      })
    }}],
    define:require('../build/defines.cjs')(work,plan,'browser','webgl2')
  })
  return Buffer.from(result.outputFiles[0].contents)
}

function environment({spec,fault}){
  window.plan=spec
  window.inject=fault
  window.__p5Mutations=0
  window.timestamps=[]
  const devices=[],raf=[]
  window.requestAnimationFrame=fn=>raf.push(fn)
  window.p5Ready=()=>raf.length>0
  if(spec.pads)Object.defineProperty(navigator,'getGamepads',{value:()=>devices})
  let gl,draws=0,clears=0,presents=0,pick,previous,afterEvent=false
  const original=HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext=function(type,...args){
    const ctx=original.call(this,type,...args)
    if(this!==document.querySelector('canvas'))return ctx
    if(type!=='webgl2'||!(ctx instanceof WebGL2RenderingContext))throw Error('Main canvas must use WebGL2')
    if(gl&&gl!==ctx)throw Error('Multiple game contexts')
    if(gl)return ctx
    gl=ctx
    for(const name of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced','clear']){
      const call=ctx[name].bind(ctx)
      ctx[name]=(...a)=>{
        if(ctx.getParameter(ctx.DRAW_FRAMEBUFFER_BINDING)===null){
          if(name==='clear'){if(a[0]&ctx.COLOR_BUFFER_BIT)clears++}
          else if((name.startsWith('drawArrays')?a[2]:a[1])>0)draws++
        }
        return call(...a)
      }
    }
    return ctx
  }
  function requireSurface(){
    if(!gl||gl.canvas!==document.querySelector('canvas'))throw Error('No WebGL2 drawing on the visible canvas')
    const rect=gl.canvas.getBoundingClientRect()
    if(!rect.width||!rect.height||Number(getComputedStyle(gl.canvas).opacity)===0||
       document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)!==gl.canvas)
      throw Error('Main WebGL2 canvas hidden or obscured')
    if(gl.isContextLost())throw Error('Lost WebGL2 context')
    const err=gl.getError()
    if(err!==gl.NO_ERROR)throw Error('GL error 0x'+err.toString(16))
    if(gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING)!==null)throw Error('Presentation ended on a private framebuffer')
    if(gl.drawingBufferWidth!==gl.canvas.width||gl.drawingBufferHeight!==gl.canvas.height)
      throw Error('Unexpected drawing buffer size')
  }
  // readPixels must happen synchronously in the same JS turn as rendering.
  // Retain the hit rectangle only. Never force preserveDrawingBuffer on a game.
  function boxForNextInput(n){
    const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight
    const data=new Uint8Array(4*w*h)
    gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,data)
    const {rgb,tolerance}=spec.target
    let l=w,t=h,r=0,b=0
    for(let i=0;i<w*h;i++){
      const k=i*4
      if(Math.abs(data[k]-rgb[0])>tolerance||Math.abs(data[k+1]-rgb[1])>tolerance||
         Math.abs(data[k+2]-rgb[2])>tolerance||data[k+3]!==255)continue
      const x=i%w,y=h-1-Math.floor(i/w)
      l=Math.min(l,x);t=Math.min(t,y);r=Math.max(r,x+1);b=Math.max(b,y+1)
    }
    if(l>=r||t>=b)throw Error('No visible hit target at '+n)
    pick={n,w,h,l,t,r,b}
  }
  window.pickTarget=cmd=>{
    if(!pick||cmd.frame!==pick.n+1)throw Error('No prior drawing for pick')
    const {w,h,l,t,r,b}=pick
    const bounds=gl.canvas.getBoundingClientRect()
    const x=l+(r-l)*({left:0,inner_right:31/32,right:1,outer:33/32}[cmd.aim]??.5)
    const y=cmd.aim==='bottom'?b:(t+b)/2
    const screen=cmd.aim==='bar'?cmd.screen:[bounds.left+x*bounds.width/w,bounds.top+y*bounds.height/h]
    return {frame:cmd.frame,aim:cmd.aim,down:cmd.down,box:[l,t,r,b],screen}
  }
  window.p5Step=n=>{
    window.__p5Frame=n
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
    if(raf.length!==1)throw Error('Unexpected frame queue at '+n)
    const time=spec.times_ms?.[n]??n*1000/spec.render_hz
    const prior=clears+draws
    raf.shift()(time)
    requireSurface()
    if(clears+draws===prior)throw Error('No default-framebuffer work at '+n)
    presents++
    if(n>0)window.timestamps.push(time)
    const signal=n>0&&window.probe?.end()
    const sparse=n>0&&window.probe&&spec.behavior?.snapshots==='events'
    const selected=spec.capture.includes(n)||sparse&&(signal||afterEvent)
    if(!selected&&!sparse)return []
    if(spec.target&&spec.inputs.some(c=>c.frame===n+1&&c.aim))boxForNextInput(n)
    const image=gl.canvas.toDataURL('image/png').split(',')[1]
    requireSurface()
    const shots=selected?[[n,image]]:[]
    if(sparse){
      if(signal&&previous)shots.unshift([n-1,previous])
      previous=image
      afterEvent=signal
    }
    return shots
  }
  window.p5Proof=()=>{
    requireSurface()
    const ext=gl.getExtension('WEBGL_debug_renderer_info')
    return {type:'webgl2',version:gl.getParameter(gl.VERSION),
      renderer:gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL??gl.RENDERER),
      size:[gl.drawingBufferWidth,gl.drawingBufferHeight],screen:[innerWidth,innerHeight],dpr:devicePixelRatio,
      contextLost:gl.isContextLost(),attributes:gl.getContextAttributes(),glError:gl.getError(),
      draws,clears,presents,mutations:window.__p5Mutations}
  }
}

async function play(browser,payload,script,job,mode){
  const {spec,dest}=job,observe=mode!=='export',fault=mode==='fault'?spec.fault:null
  const [width,height]=spec.screen
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:spec.dpr,serviceWorkers:'block'})
  const errors=[],images={},picks=[],inputs=[]
  page.setDefaultTimeout(16000)
  page.on('pageerror',e=>errors.push(e.message))
  const folder=path.join(dest,fault?'fault':'js')
  fs.mkdirSync(folder,{recursive:true})
  let supplied=0
  try{
    await page.addInitScript(environment,{spec,fault})
    await page.route('**/*',route=>{
      const url=new URL(route.request().url())
      if(url.origin!==origin||!/^\/(index\.html|game\.js|assets\/[a-f0-9]{64}\.png)$/.test(url.pathname)){
        errors.push('Unexpected request '+url.pathname)
        return route.abort()
      }
      if(url.pathname==='/game.js'){
        supplied++
        return route.fulfill({contentType:'text/javascript',body:script})
      }
      return route.fulfill({path:path.join(payload,url.pathname.slice(1))})
    })
    await page.goto(origin+'/index.html')
    await page.waitForFunction(()=>window.p5Ready()||!document.querySelector('pre').hidden,null,{polling:20})
    assert.equal(await page.locator('pre').innerText(),'')
    assert.equal(supplied,1,'game.js not served exactly once')
    await page.evaluate(()=>window.p5Step(0))
    for(let frame=1;frame<=spec.frames;frame++){
      if(observe)await page.evaluate(n=>window.probe.begin(n),frame)
      for(const c of (spec.keys??[]).filter(c=>c.frame===frame)){
        if(spec.behavior)inputs.push({frame,at_ms:await page.evaluate(()=>window.timestamps.at(-1)??0),down:c.down,code:c.code})
        if(c.down)await page.keyboard.down(c.key)
        else await page.keyboard.up(c.key)
      }
      for(const c of spec.inputs.filter(c=>c.frame===frame)){
        if(spec.behavior)inputs.push({frame,at_ms:await page.evaluate(()=>window.timestamps.at(-1)??0),down:c.down})
        const pick=c.aim?await page.evaluate(cmd=>window.pickTarget(cmd),c):null
        if(pick)picks.push(pick)
        const coords=pick?.screen??c.screen
        await page.mouse.move(...coords)
        if(c.down)await page.mouse.down()
        else{
          if(c.cancel)await page.evaluate(([clientX,clientY])=>{
            document.querySelector('canvas').dispatchEvent(new PointerEvent('pointercancel',{clientX,clientY,pointerId:1}))
          },coords)
          await page.mouse.up()
        }
      }
      for(const [id,png] of await page.evaluate(n=>window.p5Step(n),frame)){
        const bytes=Buffer.from(png,'base64'),name='frame-'+String(id).padStart(4,'0')+'.png'
        const hash=sha(bytes)
        if(name in images){assert.equal(images[name],hash);continue}
        images[name]=hash
        // The observer runs first. Only keep the production pixels on success.
        if(mode==='export')assert.equal(sha(fs.readFileSync(path.join(folder,name))),hash,
                                        'Observer changed WebGL rendering at '+id)
        fs.writeFileSync(path.join(folder,name),bytes)
      }
    }
    assert.equal(await page.locator('pre').innerText(),'')
    assert.deepEqual(errors,[])
    const proof=await page.evaluate(()=>window.p5Proof())
    if(observe){
      const data=await page.evaluate(()=>window.probe.result())
      if(spec.behavior)write(path.join(folder,'timeline.json'),{inputs,present_ms:await page.evaluate(()=>window.timestamps)})
      for(const [k,v] of Object.entries(data))write(path.join(folder,k+'.json'),v)
      write(path.join(folder,'environment.json'),{driver:'webgl2',browser:browser.version(),
        platform:process.platform,arch:process.arch,screen:proof.screen,dpr:proof.dpr,picks,
        color:'srgb',clock:'requestAnimationFrame',observerVerified:false})
    }
    return {...proof,browser:browser.version(),script:sha(script),picks,images}
  }finally{await page.close()}
}

async function launch(){
  return chromium.launch({headless:true,
    executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args:['--disable-background-networking','--disable-sync','--no-first-run',
          '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--force-color-profile=srgb']})
}

async function main(work,configFile){
  const payload=path.join(work,'payload')
  const observer=await buildObserver(work)
  const production=fs.readFileSync(path.join(payload,'game.js'))
  const browser=await launch()
  try{
    for(const job of read(configFile)){
      try{
        const observe=await play(browser,payload,observer,job,'observe')
        const capture=Object.keys(observe.images).map(f=>Number(f.slice(6,-4)))
        const real=await play(browser,payload,production,{...job,spec:{...job.spec,capture}},'export')
        assert.deepEqual(real.images,observe.images,'Different release and observer screenshots')
        assert.deepEqual(real.picks,observe.picks,'Different release and observer target picks')
        const env=path.join(job.dest,'js/environment.json')
        write(env,{...read(env),observerVerified:true})
        const evidence={export:real,observe}
        if(job.spec.fault)evidence.fault=await play(browser,payload,observer,job,'fault')
        write(path.join(job.dest,'driver.json'),evidence)
      }catch(e){
        fs.writeFileSync(path.join(job.dest,'browser-error.txt'),String(e.stack||e))
        process.exitCode=1
      }
    }
  }finally{await browser.close()}
}

module.exports={environment,launch}
if(require.main===module)main(...process.argv.slice(2)).catch(e=>{console.error(e);process.exitCode=1})

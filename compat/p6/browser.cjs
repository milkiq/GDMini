'use strict'
// No injected game API or modified bundles. Route the local files, drive
// real pointer contacts and capture the composited canvas after each gesture.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {launch}=require('../p5_browser.cjs')
const origin='https://packages.gdmini.test/'
const spec=JSON.parse(fs.readFileSync(path.join(__dirname,'islands.json')))
const reference=JSON.parse(fs.readFileSync(path.join(__dirname,'reference/index.json')))
const sdkNames={douyin:'tt',wechat:'wx',taptap:'tap'}
const json=name=>JSON.parse(fs.readFileSync(name,'utf8'))
const save=(out,data)=>fs.writeFileSync(out,JSON.stringify(data,null,2)+'\n')

function instrumentation({sdkName,groups,diagnostic,feedback}){
  const events=window.__monitor={mounts:[],errors:[],draws:0,clips:0,frames:[],marks:{},wake:0}
  events.decoding=0
  events.failed=0
  events.received=[]
  events.completed=[]
  events.reads=[]
  const nativeFetch=window.fetch
  window.fetch=async(...args)=>{
    events.reads.push([new URL(args[0],location.href).pathname.slice(1),events.draws,performance.now()])
    const result=await nativeFetch.apply(window,args)
    if(!result.ok)events.failed++
    else{
      const consume=result.arrayBuffer.bind(result)
      result.arrayBuffer=async()=>{
        const bytes=await consume()
        events.received.push(new URL(result.url).pathname.slice(1))
        if(diagnostic)events.completed.push([events.received.at(-1),bytes.byteLength,performance.now()])
        return bytes
      }
    }
    return result
  }
  const image=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src')
  Object.defineProperty(HTMLImageElement.prototype,'src',{...image,set(source){
    events.decoding++
    const complete=()=>{events.decoding--}
    this.addEventListener('load',complete,{once:true})
    this.addEventListener('error',complete,{once:true})
    image.set.call(this,source)
  }})
  const decode=BaseAudioContext.prototype.decodeAudioData
  BaseAudioContext.prototype.decodeAudioData=function(...args){
    events.decoding++
    const result=decode.apply(this,args)
    const done=()=>{events.decoding--}
    result.then(done,done)
    return result
  }
  const now=()=>performance.now()
  const mark=key=>events.marks[key]??=now()
  if(diagnostic){
    // Page time begins at navigation. The game entry has run by the first
    // successful canvas acquisition, before any game resources are decoded.
    const context=HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext=function(...args){
      const value=context.call(this,...args)
      if(value&&this===document.querySelector('canvas'))mark('canvasReady')
      return value
    }
    addEventListener('pointerdown',()=>mark('input'),true)
    addEventListener('pointerup',()=>mark('released'),true)
    // Observe the actual draw submission at the native first-input location.
    // No pixels, synchronous GPU reads or game instrumentation in timed runs.
    const draw=CanvasRenderingContext2D.prototype.drawImage
    CanvasRenderingContext2D.prototype.drawImage=function(source,...args){
      const result=draw.call(this,source,...args)
      if(source.width===44&&source.height===36&&!events.marks.feedback&&this.canvas.width===768){
        const [x,y,w=44,h=36]=args.slice(args.length===8?4:0)
        const p=this.getTransform().transformPoint({x:x+w/2,y:y+h/2})
        if(events.marks.released&&p.x===feedback[0]&&p.y===feedback[1])mark('feedback')
      }
      return result
    }
  }
  addEventListener('unhandledrejection',e=>events.errors.push(String(e.reason?.stack||e.reason)))
  addEventListener('error',e=>events.errors.push(String(e.message)))
  const play=AudioBufferSourceNode.prototype.start
  AudioBufferSourceNode.prototype.start=function(...args){
    events.clips++
    return play.apply(this,args)
  }
  // The game is the only animation client on the shipped page. The observer
  // uses polling by time and does not request any animation callbacks itself.
  const raf=window.requestAnimationFrame.bind(window)
  window.requestAnimationFrame=fn=>raf(ts=>{
    const start=now()
    fn(ts)
    const end=now()
    events.draws++
    if(diagnostic){
      mark('firstPresentation')
      if(events.marks.released!=null)mark('firstFrameAfterRelease')
      events.frames.push([start,end])
    }
  })
  if(!sdkName)return
  const listeners={},mounted=new Set()
  function channel(name,callback){(listeners[name]??=[]).push(callback)}
  const send=(name,value)=>{for(const fn of listeners[name]||[])fn(value)}
  const info=()=>({windowWidth:innerWidth,windowHeight:innerHeight,pixelRatio:devicePixelRatio})
  const check=file=>{
    if(file.startsWith('packs/')&&!Array.from(mounted).some(prefix=>file.startsWith(prefix)))
      throw Error('access before mount '+file)
  }
  let first=true
  const sdk=window[sdkName]={
    createCanvas(){
      if(!first)return document.createElement('canvas')
      first=false
      return document.querySelector('canvas')
    },
    createImage:()=>new Image(),
    getFileSystemManager:()=>({readFile({filePath,success,fail}){
      check(filePath)
      fetch(filePath).then(r=>{if(!r.ok)throw Error('read '+r.status);return r.arrayBuffer()})
          .then(data=>success({data})).catch(fail)
    }}),
    loadSubpackage({name,success,fail}){
      events.mounts.push(name)
      const group=groups.find(g=>g.name===name)
      if(!group)return fail({errMsg:'unknown group'})
      fetch(group.root+'game.js').then(async res=>{
        if(!res.ok)throw Error('mount '+res.status)
        await res.arrayBuffer()
        mounted.add(group.root)
        success({})
      }).catch(fail)
    },
    ...(sdkName==='tt'?{getAudioContext:()=>new AudioContext()}:{createWebAudioContext:()=>new AudioContext()}),
    onWindowResize:fn=>channel('resize',fn),
    onMemoryWarning:fn=>channel('warning',fn),
    onHide:fn=>channel('hide',fn),onShow:fn=>channel('show',fn),
    onTouchStart:fn=>channel('down',fn),onTouchEnd:fn=>channel('up',fn),
    onTouchMove:fn=>channel('move',fn),onTouchCancel:fn=>channel('cancel',fn)
  }
  if(sdkName==='wx')sdk.getWindowInfo=info
  else sdk.getSystemInfoSync=info
  for(const type of ['down','up','move','cancel']){
    addEventListener('pointer'+type,e=>send(type,
        {changedTouches:[{clientX:e.clientX,clientY:e.clientY,identifier:e.pointerId}]}))
  }
  events.memory=()=>send('warning')
  events.background=()=>{
    send('hide');send('show')
    events.wake++
  }
}

async function run(browser,dir,dest,opts={}){
  const {offline=false,diagnostic=false}=opts
  const out=path.join(dir,'payload')
  const summary=json(path.join(dir,'report/packages.json'))
  const target=summary.target,sdkName=sdkNames[target]
  const groups=sdkName?json(path.join(out,'game.json')).subpackages||[]:[]
  if(sdkName)assert.deepEqual(groups,summary.subpackages)
  const group=summary.resources['res://reef/lagoon.tscn'].package
  const split=group!=='main'
  const parts=split?(summary.mounts?.[group]??[group]):[]
  const lateFiles=parts.flatMap(part=>summary.packages[part].files)
  const isLate=key=>parts.some(part=>key.startsWith(summary.packages[part].root))
  const prefetch=(summary.prefetch??summary.rules.packages.filter(g=>g.prefetch==='first_present').map(g=>g.name)).includes(group)
  const page=await browser.newPage({viewport:{width:768,height:432},deviceScaleFactor:1,hasTouch:true,serviceWorkers:'block'})
  const requests=[],errors=[],failures=[]
  const positions=[]
  let state='boot',disabled=offline
  fs.mkdirSync(dest,{recursive:true})
  page.on('pageerror',e=>errors.push(String(e.stack)))
  const memory=[]
  let cdp
  if(diagnostic){
    cdp=await page.context().newCDPSession(page)
    await cdp.send('Performance.enable')
  }
  await page.addInitScript(instrumentation,{sdkName,groups,diagnostic,feedback:reference.events[1].skiff})
  await page.route('**/*',async route=>{
    const url=route.request().url()
    if(!url.startsWith(origin))return route.abort()
    const key=decodeURIComponent(url.slice(origin.length))||'index.html'
    if(key==='favicon.ico')return route.fulfill({status:204,body:''})
    if(sdkName&&key==='index.html')return route.fulfill({contentType:'text/html',
      body:'<!doctype html><style>*{margin:0}canvas{display:block;width:100vw;height:100vh;touch-action:none}</style><canvas></canvas><script src="game.js"></script>'})
    const late=isLate(key)
    if(late&&disabled){
      failures.push({state,key})
      return route.fulfill({status:503,body:'intentionally offline'})
    }
    if(key.split('/').includes('..')||!fs.existsSync(path.join(out,key))){
      errors.push('unexpected URL '+key)
      return route.abort()
    }
    const file=path.join(out,key)
    const body=fs.readFileSync(file)
    requests.push({state,key,bytes:body.length})
    const type={'.js':'text/javascript','.png':'image/png','.html':'text/html','.wav':'audio/wav'}[path.extname(file)]
    return route.fulfill({contentType:type||'application/octet-stream',body,headers:{'cache-control':'no-store'}})
  })
  const monitor=()=>page.evaluate(()=>({...window.__monitor,memory:undefined,background:undefined}))
  const waitFrames=async(n=2)=>{
    const count=await page.evaluate(()=>window.__monitor.draws)
    await page.waitForFunction(min=>window.__monitor.draws>=min||window.__monitor.errors.length,
        count+n,{polling:16,timeout:8000})
    const failures=await page.evaluate(()=>window.__monitor.errors)
    assert.deepEqual([...errors,...failures],[])
  }
  const image=async key=>{
    if(!diagnostic)await page.screenshot({path:path.join(dest,key+'.png'),animations:'allow'})
  }
  const tap=coords=>page.touchscreen.tap(...coords)
  try{
    await page.goto(origin,{waitUntil:'load'})
    await waitFrames()
    for(const step of spec.events){
      state=step.name
      if(state==='reef-arrival'&&split){
        if(!prefetch)assert(!requests.some(x=>isLate(x.key)))
        if(offline){
          state='offline'
          await tap(step.tap)
          await page.waitForFunction(()=>window.__monitor.failed>0,undefined,{polling:16,timeout:5000})
          await waitFrames()
          assert(failures.length>0)
          await image('offline')
          state='continued'
          await tap([504,383])
          await waitFrames()
          await image('continued')
          disabled=false
          state=step.name
        }
      }
      const before=await page.evaluate(()=>performance.now())
      if(step.tap)await tap(step.tap)
      if(state==='reef-arrival'&&split){
        await page.waitForFunction(names=>{
          const completed=new Set(window.__monitor.received)
          return names.every(name=>completed.has(name))&&window.__monitor.decoding===0
        },lateFiles,{polling:12,timeout:8000})
        await waitFrames()
        const late=Array.from(new Set(requests.filter(x=>isLate(x.key)).map(x=>x.key))).sort()
        assert.deepEqual(late,lateFiles.slice().sort())
      }
      await waitFrames()
      if(state==='reef-hop'&&sdkName){
        await page.evaluate(()=>{window.__monitor.memory();window.__monitor.background()})
        await waitFrames()
      }
      if(state==='reef-beacon'){
        await page.waitForFunction(()=>window.__monitor.clips===1,undefined,{polling:25,timeout:1500})
      }
      await image(step.name)
      const end=await page.evaluate(()=>performance.now())
      positions.push({name:step.name,before,end})
      if(diagnostic){
        const {metrics}=await cdp.send('Performance.getMetrics')
        memory.push({event:step.name,js_heap_used:metrics.find(m=>m.name==='JSHeapUsedSize').value})
      }
    }
    const info=await monitor()
    assert.equal(info.clips,1)
    assert.deepEqual([...info.errors,...errors],[])
    if(sdkName){
      const expected=[...(summary.startup??[]),...parts,...(offline?parts:[])]
      assert.deepEqual(info.mounts.slice().sort(),expected.sort())
    }
    if(diagnostic)assert(info.marks.feedback>=info.marks.released,'no first input response draw')
    if(prefetch)assert(info.reads.some(([key,count,when])=>isLate(key)&&count>0&&when<positions[3].end))
    const report={target,mode:sdkName?'SDK contract in Chromium':'browser',offline,diagnostic,
      requests,failures,events:positions,observed:info,memory,prefetch,chrome:browser.version()}
    save(path.join(dest,'replay.json'),report)
    console.log(target,offline?'retry':'direct',positions.length,'events',failures.length,'offline reads')
    return report
  }catch(e){
    const diag=await monitor().catch(()=>null)
    save(path.join(dest,'failure.json'),{state,requests,failures,errors,diag,detail:String(e.stack)})
    await image('failure').catch(()=>{})
    throw e
  }finally{await page.close()}
}

async function main(jobs){
  const browser=await launch()
  try{
    for(const job of jobs)await run(browser,path.resolve(job.dir),path.resolve(job.dest),job)
  }finally{await browser.close()}
}
module.exports={run,main,instrumentation,sdkNames}
if(require.main===module)main(json(process.argv[2])).catch(e=>{console.error(e);process.exitCode=1})

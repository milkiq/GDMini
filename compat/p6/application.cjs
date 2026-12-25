'use strict'
// Drive the unmodified release bundles and observe actual texture submissions.
// This is a local browser SDK harness, never a substitute for a device SDK.
const fs=require('node:fs')
const path=require('node:path')
const assert=require('node:assert/strict')
const {launch}=require('../p5_browser.cjs')
const {instrumentation,sdkNames}=require('./browser.cjs')
const origin='https://application.gdmini.test/'
const read=key=>JSON.parse(fs.readFileSync(key,'utf8'))
const markers={
  menu:'开始界面/大蜜蜂.png',actor:'蜂巢 本体.png',dialogue:'教程对话框/教程对话框.png',
  tutorial:'教程图片/教程 01.png',playing:'倒计时/倒计时.png',
  spent:'普通子嗣单位  空.png',shot:'单体蜜蜂.png',notice:'警觉感叹号.png'
}
function monitor(wanted){
  const clips=new WeakMap(),imageIds=new Map(),bindings=new WeakMap()
  const events=window.observations={first:{},recent:{},notifications:[],frame:0,frames:[],clicks:[]}
  const request=window.requestAnimationFrame.bind(window)
  window.requestAnimationFrame=fn=>request(ts=>{
    events.frame++
    fn(ts)
  })
  const make=URL.createObjectURL.bind(URL)
  URL.createObjectURL=blob=>{
    const url=make(blob)
    imageIds.set(url,blob.size)
    return url
  }
  const proto=WebGL2RenderingContext.prototype
  const original=Object.fromEntries(['texImage2D','bindTexture','activeTexture','drawArrays'].map(n=>[n,proto[n]]))
  function state(gl){
    if(!bindings.has(gl))bindings.set(gl,{unit:gl.TEXTURE0,slots:new Map()})
    return bindings.get(gl)
  }
  proto.activeTexture=function(unit){state(this).unit=unit;return original.activeTexture.call(this,unit)}
  proto.bindTexture=function(target,t){
    const s=state(this)
    if(target===this.TEXTURE_2D)s.slots.set(s.unit,t)
    return original.bindTexture.call(this,target,t)
  }
  proto.texImage2D=function(...args){
    const src=args[5],s=state(this),t=s.slots.get(s.unit)
    if(t&&args.length===6&&src?.src){
      const index=wanted.find(m=>src.src.endsWith(m.file)||m.size===imageIds.get(src.src))
      if(index)clips.set(t,index.key)
    }
    return original.texImage2D.apply(this,args)
  }
  proto.drawArrays=function(...args){
    const result=original.drawArrays.apply(this,args)
    const name=clips.get(state(this).slots.get(this.TEXTURE0))
    if(name){
      const frame=events.frame
      if(['playing','spent','shot'].includes(name)&&!events.first.tutorial)return result
      if(!events.first[name])events.first[name]={ms:performance.now(),frame}
      events.recent[name]=frame
    }
    return result
  }
  const error=console.error
  console.error=function(...args){
    events.notifications.push(args.map(v=>v instanceof Error?String(v.stack):v))
    return error.apply(console,args)
  }
}

async function run(browser,dir,out){
  const payload=path.join(dir,'payload')
  const ir=read(path.join(dir,'report/linked.json')),plan=read(path.join(dir,'report/packages.json'))
  const sdkName=sdkNames[plan.target]
  // A valid single-package manifest omits subpackages entirely.
  const groups=sdkName?(read(path.join(payload,'game.json')).subpackages??[]):[]
  if(sdkName)assert.deepEqual(groups,plan.subpackages??[],'delivery groups differ from the package plan')
  const wanted=Object.entries(markers).map(([key,last])=>{
    const keys=Object.keys(ir.textures).filter(k=>k.endsWith(last))
    assert.equal(keys.length,1,'ambiguous marker '+key)
    const asset=plan.files[ir.textures[keys[0]].asset]
    assert.equal(Object.values(plan.files).filter(v=>v.bytes===asset.bytes).length,1,'ambiguous asset length '+key)
    return {key,file:asset.path,size:asset.bytes}
  })
  const page=await browser.newPage({viewport:{width:960,height:540},deviceScaleFactor:1,hasTouch:true,
    locale:'zh-CN',serviceWorkers:'block'})
  const failures=[],reads=[],messages=[]
  fs.mkdirSync(out,{recursive:true})
  page.on('pageerror',e=>failures.push(String(e.stack)))
  page.on('console',e=>{
    if(e.type()==='error'||e.type()==='warning'){
      if(!messages.includes(e.text()))messages.push(e.text())
    }
  })
  await page.addInitScript(instrumentation,{sdkName,groups,diagnostic:false})
  await page.addInitScript(monitor,wanted)
  await page.route('**/*',route=>{
    const url=route.request().url()
    if(!url.startsWith(origin))return route.abort()
    const key=decodeURIComponent(new URL(url).pathname.slice(1))||'index.html'
    if(key==='favicon.ico')return route.fulfill({status:204,body:''})
    if(sdkName&&key==='index.html')return route.fulfill({contentType:'text/html',
      body:'<!doctype html><style>*{margin:0}canvas{display:block;width:100vw;height:100vh;touch-action:none}</style><canvas></canvas><script src="game.js"></script>'})
    const file=path.resolve(payload,key)
    if(!file.startsWith(payload+path.sep)||!fs.existsSync(file)){failures.push('missing '+key);return route.abort()}
    reads.push({key,bytes:fs.statSync(file).size})
    return route.fulfill({path:file})
  })
  const capture=key=>page.screenshot({path:path.join(out,key+'.png'),timeout:10000})
  const waitFor=async(key,delay=1)=>{
    await page.waitForFunction(({key,delay})=>{
      const e=window.observations
      return window.__monitor.errors.length||e?.first[key]&&e.frame>=e.first[key].frame+delay
    },{key,delay},{polling:30,timeout:40000})
    assert.deepEqual(await page.evaluate(()=>window.__monitor.errors),[])
  }
  const tap=async(x,y)=>{
    await page.evaluate(([x,y])=>observations.clicks.push({x,y,frame:observations.frame,ms:performance.now()}),[x,y])
    await page.touchscreen.tap(x,y)
  }
  const charge=async(x,y)=>{
    const driver=await page.context().newCDPSession(page)
    try{
      await page.evaluate(([x,y])=>observations.clicks.push({x,y,frame:observations.frame,ms:performance.now()}),[x,y])
      await driver.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{id:1,x,y}]})
      await page.evaluate(()=>observations.press={frame:observations.frame,ms:performance.now()})
      await page.waitForFunction(()=>performance.now()-observations.press.ms>=640,null,{polling:10,timeout:5000})
      await page.evaluate(()=>observations.release={frame:observations.frame,ms:performance.now()})
      await driver.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
    }finally{await driver.detach()}
  }
  let passed=false
  try{
    await page.goto(origin,{waitUntil:'load',timeout:40000})
    await waitFor('menu',18)
    await capture('menu')
    await tap(722,370)
    await waitFor('actor',12)
    await waitFor('dialogue',16)
    await capture('dialogue')
    for(let i=0;i<25;i++){
      await page.waitForFunction(()=>{
        const e=observations
        return e.first.tutorial||e.frame-e.recent.dialogue<2||__monitor.errors.length
      },null,{timeout:15000,polling:30})
      if(await page.evaluate(()=>!!observations.first.tutorial||__monitor.errors.length))break
      await tap(480,270)
      await page.waitForFunction(()=>{
        const e=observations
        return !!e.first.tutorial||e.frame>=e.clicks.at(-1).frame+17||__monitor.errors.length
      },null,{timeout:6000,polling:40})
    }
    await waitFor('tutorial',2)
    await capture('tutorial')
    await tap(480,270)
    await waitFor('playing',25)
    await capture('playing')
    assert.equal(await page.evaluate(()=>!!observations.first.notice),false,'enemy warned before the cast')
    await charge(730,246)
    await waitFor('spent',2)
    await waitFor('shot',6)
    await capture('shot')
    await waitFor('notice',5)
    await capture('notice')
    const trace=await page.evaluate(()=>window.__monitor.received)
    const files=Object.values(plan.files).filter(r=>!r.roles.includes('notice')).map(r=>r.path)
    if(sdkName)files.push(...groups.map(g=>g.root+'game.js'))
    assert.deepEqual(trace.sort(),files.sort(),'delivery reads differ from the real package manifest')
    assert.deepEqual(failures,[])
    passed=true
  }catch(e){
    failures.push(String(e.stack))
    await capture('failure').catch(()=>{})
    throw e
  }finally{
    const evidence=await page.evaluate(()=>{
      const {errors,mounts,clips,reads}=window.__monitor
      return {errors,mounts,clips,reads,events:window.observations}
    }).catch(()=>null)
    fs.writeFileSync(path.join(out,'observed.json'),JSON.stringify(
      {target:plan.target,passed,scope:sdkName?'browser-sdk-adapter':'browser',reads,failures,messages,evidence},null,2)+'\n')
    await page.close()
    console.log(plan.target,passed,reads.length,evidence?.mounts,evidence?.events?.first,messages.slice(0,3))
  }
}

async function main(jobs){
  const browser=await launch()
  try{for(const j of jobs)await run(browser,path.resolve(j.dir),path.resolve(j.dest))}
  finally{await browser.close()}
}
if(require.main===module)main(read(process.argv[2])).catch(e=>{console.error(e);process.exitCode=1})

// Render an unmodified game.js through Chrome's offline Web Audio graph.
// SDK calls and HTTPS responses are confined to files in this export.
const assert=require('node:assert/strict')
const path=require('node:path')
const fs=require('node:fs')
const {chromium}=require(process.env.PW_CORE||'../compat/node_modules/playwright-core')
const [folder,target,reference]=process.argv.slice(2)
const payload=path.resolve(folder),origin='https://audio.gdmini.test'
const sdkName={wechat:'wx',douyin:'tt',taptap:'tap'}[target]

function install(sdkName){
  const frames=new Map(),events=new Map(),sources=[],reads=[]
  let next=0,now=0,canvas,decodeCount=0
  const samples=4096,hz=44100
  const offline=new OfflineAudioContext(2,20*samples,hz)
  // Don't expose OfflineAudioContext's scheduling pauses to the host's
  // user-gesture code. Only an explicit test event can hide this window.
  const ctx={
    destination:offline.destination,sampleRate:hz,state:'running',
    get currentTime(){return offline.currentTime},
    createBufferSource(){
      const source=offline.createBufferSource(),start=source.start.bind(source)
      source.start=(when,offset)=>{sources.push(offset);start(when,offset)}
      return source
    },
    decodeAudioData(data,...callbacks){
      decodeCount++
      return offline.decodeAudioData(data,...callbacks)
    }
  }
  for(const name of ['createGain','createChannelMerger','createChannelSplitter','createBiquadFilter','createBuffer'])
    ctx[name]=offline[name].bind(offline)
  window.AudioContext=function(){return ctx}
  window.requestAnimationFrame=fn=>{frames.set(++next,fn);return next}
  window.cancelAnimationFrame=id=>frames.delete(id)
  const emit=(name,arg)=>events.get(name)?.forEach(fn=>fn(arg))
  const screen=()=>canvas??document.querySelector('canvas')
  function step(){
    if(!frames.size)throw Error('Missing game frame')
    const fns=[...frames.values()]
    frames.clear()
    now+=1000/60
    for(const fn of fns)fn(now)
  }
  function select(i){
    const touch={identifier:2,clientX:i+.25,clientY:50}
    if(sdkName){
      emit('TouchStart',{changedTouches:[touch]})
      emit('TouchEnd',{changedTouches:[touch]})
    }else for(const type of ['pointerdown','pointerup'])
      screen().dispatchEvent(new PointerEvent(type,{...touch,pointerId:2,pointerType:'touch'}))
  }
  window.lab={errors:[],ready:()=>frames.size>0,async render(){
    step();step()
    if(sources.length!==1)throw Error('Expected one physics-started voice')
    const cuts=Array.from({length:19},(_,i)=>offline.suspend((i+1)*samples/hz))
    const result=offline.startRendering()
    for(let i=0;i<cuts.length;i++){
      await cuts[i]
      if(i===0){
        screen().dispatchEvent(new Event('webglcontextlost',{cancelable:true}))
        if(sdkName){emit('Hide');emit('Show')}
        else for(const kind of ['pagehide','pageshow'])window.dispatchEvent(new PageTransitionEvent(kind,{persisted:true}))
        if(frames.size||sources.length!==1)throw Error('Show resumed a lost context')
      }else if(i===1){
        screen().dispatchEvent(new Event('webglcontextrestored'))
        step();step()
      }else{select(i-1);step()}
      await offline.resume()
    }
    const buffer=await result
    const peaks=Array.from({length:20},(_,block)=>[0,1].map(channel=>{
      const data=buffer.getChannelData(channel)
      let peak=0
      for(let i=(block+.5)*samples;i<(block+1)*samples;i++)peak=Math.max(peak,Math.abs(data[i]))
      return peak
    }))
    return {peaks,sources,reads,decodeCount,errors:lab.errors}
  }}
  if(!sdkName)return
  const info=()=>({windowWidth:256,windowHeight:128,pixelRatio:1,language:'en'})
  const sdk=window[sdkName]={
    createCanvas(){
      const c=document.createElement('canvas')
      if(!canvas){canvas=c;document.body.append(c)}
      return c
    },
    createOffscreenCanvas:()=>document.createElement('canvas'),
    getSystemInfoSync:info,getWindowInfo:info,
    [sdkName==='tt'?'getAudioContext':'createWebAudioContext']:()=>ctx,
    getFileSystemManager:()=>({readFile({filePath,success,fail}){
      reads.push(filePath)
      fetch(filePath).then(res=>res.arrayBuffer()).then(data=>success({data}),fail)
    }}),
    loadSubpackage:({success})=>success(),
    getStorageSync:key=>localStorage.getItem(key),
    showModal:({content})=>lab.errors.push(content)
  }
  for(const name of ['Hide','Show','TouchStart','TouchEnd','TouchMove','TouchCancel','WindowResize']){
    const handlers=new Set()
    events.set(name,handlers)
    sdk['on'+name]=fn=>handlers.add(fn)
    sdk['off'+name]=fn=>handlers.delete(fn)
  }
}

async function test(){
  const browser=await chromium.launch({headless:true,
    executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args:['--disable-background-networking','--disable-sync','--enable-unsafe-swiftshader']})
  try{
    const page=await browser.newPage({viewport:{width:256,height:128}})
    const errors=[]
    page.on('pageerror',error=>errors.push(error.message))
    page.on('console',message=>{if(message.type()==='error')errors.push(message.text())})
    await page.route('**/*',route=>{
      const url=new URL(route.request().url())
      if(url.origin!==origin)return route.abort()
      const key=decodeURIComponent(url.pathname.slice(1))
      if(!key&&sdkName)return route.fulfill({contentType:'text/html',
        body:'<!doctype html><body style="margin:0"><script src="game.js"></script>'})
      const file=path.resolve(payload,key||'index.html')
      if(!file.startsWith(payload+path.sep)||!fs.statSync(file,{throwIfNoEntry:false})?.isFile()){
        errors.push('Missing local asset '+key)
        return route.abort()
      }
      return route.fulfill({path:file})
    })
    await page.addInitScript(install,sdkName)
    await page.goto(origin+'/',{waitUntil:'domcontentloaded'})
    await page.waitForFunction(()=>lab.ready()||lab.errors.length||document.querySelector('pre')?.textContent,
      undefined,{polling:30,timeout:20000})
    assert.deepEqual(errors,[])
    const {peaks,sources,reads,decodeCount,errors:failures}=await page.evaluate(()=>lab.render())
    assert.deepEqual([...errors,...failures],[])
    assert.equal(reads.length,sdkName?1:0)
    assert.equal(decodeCount,1)
    assert.equal(sources.length,2)
    assert.equal(sources[0],.03125)
    assert.ok(Math.abs(sources[1]-(.03125+96/44100))<1e-6,'hide/show lost position '+sources[1])
    assert.deepEqual(peaks[1],[0,0])
    assert.deepEqual(peaks[2],peaks[0])
    const [,rows]=JSON.parse(fs.readFileSync(reference,'utf8'))
    rows.forEach(([,l,r],index)=>{
      const [left,right]=peaks[index+2]
      assert.ok(Math.abs(left-l)<.0002&&Math.abs(right-r)<.0002,
        'stage '+index+' got '+[left,right]+' expected '+[l,r])
    })
    console.log('PASS',target,'Chrome',browser.version(),'real game.js, 36 channel peaks, decode reuse and suspend/restore')
  }finally{await browser.close()}
}
test().catch(error=>{console.error(error);process.exitCode=1})

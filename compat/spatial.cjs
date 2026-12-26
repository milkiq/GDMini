// Run an unmodified spatial payload in Chromium without a server. SDK shims
// exercise the packaged startup, storage, decoding, input and rendering paths.
// They do not substitute for a vendor's developer tools or physical device.
const assert=require('node:assert/strict')
const path=require('node:path')
const fs=require('node:fs')
const {chromium}=require(process.env.PW_CORE||'playwright-core')
const [directory,target='browser',...flags]=process.argv.slice(2)
assert.ok(directory,'Usage: node compat/spatial.cjs <payload> [browser|wechat|douyin|taptap] [--knotlings] [--restore] [--campaign] [--tray] [--deferred [--prefetch]]')
const payload=path.resolve(directory)
const origin='https://gdmini.test'
const sdkName={wechat:'wx',douyin:'tt',taptap:'tap'}[target]
assert.ok(sdkName||target==='browser',target)
const manifest=sdkName?JSON.parse(fs.readFileSync(path.join(payload,'game.json'),'utf8')):{}
const packages=manifest.subpackages??manifest.subPackages??[]
const knotlings=flags.includes('--knotlings')
const campaign=flags.includes('--campaign')
const includeTray=flags.includes('--tray')
const deferred=flags.includes('--deferred'),prefetch=flags.includes('--prefetch')
const startup=packages.filter(p=>/^gmboot\d+$/.test(p.name))
assert.ok(!deferred||sdkName&&packages.length>startup.length,'--deferred requires a mini-game with optional packs')
assert.ok(!prefetch||deferred,'--prefetch requires --deferred')
assert.ok(!campaign||knotlings&&!sdkName,'--campaign requires browser --knotlings')
assert.ok(!includeTray||knotlings&&target==='wechat','--tray requires wechat --knotlings')

function environment({sdkName,packages}){
  const pending=new Map(),events=new Map()
  let next=0,now=0,screen
  window.requestAnimationFrame=fn=>{pending.set(++next,fn);return next}
  window.cancelAnimationFrame=id=>pending.delete(id)
  const emit=(key,e)=>events.get(key)?.forEach(f=>f(e))
  const canvas=()=>screen??document.querySelector('canvas')
  const test=window.test={
    mounted:[],requested:[],failures:[],emit,ready:()=>pending.size>0,
    async restore(){
      const c=canvas(),gl=c.getContext('webgl2')
      const ext=gl.getExtension('WEBGL_lose_context')
      if(!ext)throw Error('WEBGL_lose_context not available')
      const once=event=>new Promise(resolve=>c.addEventListener(event,()=>resolve(),{once:true}))
      const lost=once('webglcontextlost')
      ext.loseContext()
      await lost
      if(pending.size)throw Error('Renderer kept drawing with no context')
      await new Promise(resolve=>setTimeout(resolve,150))
      const restored=once('webglcontextrestored')
      ext.restoreContext()
      await restored
      if(!pending.size||gl.isContextLost())throw Error('Renderer failed to restore')
    },
    advance(count){
      while(count-->0){
        const batch=[...pending.values()]
        if(!batch.length)throw Error('Game stopped: '+test.failures.join(', ')+document.querySelector('pre')?.textContent)
        pending.clear()
        now+=1000/60
        for(const f of batch)f(now)
      }
      const gl=canvas().getContext('webgl2')
      const status=gl.getError()
      if(status)throw Error('WebGL error '+status)
      if(!pending.size)throw Error('Missing next frame')
    },
    capture(){
      test.advance(1)
      const c=canvas(),gl=c.getContext('webgl2')
      const pixels=new Uint8Array(c.width*c.height*4)
      gl.readPixels(0,0,c.width,c.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
      const colors=new Set()
      for(let i=0;i<pixels.length;i+=4*29)colors.add(pixels[i]*65536+pixels[i+1]*256+pixels[i+2])
      return {width:c.width,height:c.height,colors:colors.size,status:gl.getError(),
        png:c.toDataURL('image/png')}
    }
  }
  if(!sdkName)return
  const windowInfo=()=>({windowWidth:innerWidth,windowHeight:innerHeight,pixelRatio:1,language:'zh_CN'})
  const read=async file=>{
    const res=await fetch(file)
    if(!res.ok)throw Error('Missing '+file)
    return res.arrayBuffer()
  }
  const sdk=window[sdkName]={
    getWindowInfo:windowInfo,getSystemInfoSync:windowInfo,
    createCanvas(){
      const c=document.createElement('canvas')
      if(!screen){screen=c;document.body.append(c)}
      return c
    },
    createOffscreenCanvas:()=>document.createElement('canvas'),
    createImage:()=>new Image(),
    async loadFont(file){
      const family='TestFace'+document.fonts.size
      document.fonts.add(await new FontFace(family,'url('+JSON.stringify(file)+')').load())
      return family
    },
    getFileSystemManager:()=>({
      readFile:({filePath,success,fail})=>read(filePath).then(data=>success({data}),fail)
    }),
    [sdkName==='tt'?'getAudioContext':'createWebAudioContext']:()=>new AudioContext(),
    loadSubpackage({name,success,fail}){
      const pack=packages.find(p=>p.name===name)
      test.requested.push(name)
      if(!pack||test.mounted.includes(name))throw Error('Unexpected subpackage '+name)
      const script=document.createElement('script')
      script.src=pack.root.replace(/\/?$/,'/')+'game.js'
      script.onload=()=>{test.mounted.push(name);success()}
      script.onerror=fail
      document.head.append(script)
    },
    getStorageSync:key=>localStorage.getItem(key),
    setStorageSync:(key,value)=>localStorage.setItem(key,value),
    removeStorageSync:key=>localStorage.removeItem(key),
    showModal:({content})=>test.failures.push(content)
  }
  for(const key of ['Show','Hide','WindowResize','TouchStart','TouchMove','TouchEnd','TouchCancel']){
    const listeners=new Set()
    events.set(key,listeners)
    sdk['on'+key]=fn=>listeners.add(fn)
    sdk['off'+key]=fn=>listeners.delete(fn)
  }
}

async function run(tray=false){
  const browser=await chromium.launch({headless:true,
    executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args:['--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required']})
  try{
    const viewport=knotlings?{width:432,height:936}:{width:800,height:600}
    const page=await browser.newPage({viewport,locale:'zh-CN',deviceScaleFactor:1})
    const errors=[]
    page.on('pageerror',error=>errors.push(error.message))
    page.on('console',m=>{
      if(m.type()==='error'||/WebGL: INVALID|GL_INVALID|Font not loaded|Audio failed/.test(m.text()))
        errors.push(m.text().slice(0,400))
    })
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url())
      if(url.origin!==origin)return route.abort()
      const key=decodeURIComponent(url.pathname.slice(1))
      if(!key&&sdkName)return route.fulfill({contentType:'text/html',
        body:'<!doctype html><body style="margin:0"><script src="game.js"></script>'})
      const file=path.resolve(payload,key||'index.html')
      if(!file.startsWith(payload+path.sep)||!fs.statSync(file,{throwIfNoEntry:false})?.isFile()){
        errors.push('Missing packaged file '+key)
        return route.abort()
      }
      await route.fulfill({path:file})
    })
    await page.addInitScript(environment,{sdkName,packages})
    if(tray){
      // The level-four replay owns its browser session and save file. A
      // navigation in the first replay could abort its asynchronous audio.
      await page.addInitScript(()=>localStorage.setItem('gdmini/绳结谜境/save.json',JSON.stringify({
        version:2,level:4,stars:{1:3,2:3,3:3},settings:{locale:'zh',music:false,sfx:false}
      })))
    }
    await page.goto(origin+(campaign?'/?gdmini_debug=1':'/'),{waitUntil:'domcontentloaded'})
    await page.waitForFunction(()=>test.ready()||test.failures.length||document.querySelector('pre')?.textContent,
      undefined,{polling:40,timeout:60000})
    assert.deepEqual(errors,[])
    assert.deepEqual(await page.evaluate(()=>test.failures),[])
    const startups=startup.map(p=>p.name).sort()
    assert.deepEqual(await page.evaluate(()=>test.mounted.slice().sort()),startups)
    const advance=count=>page.evaluate(n=>test.advance(n),count)
    async function capture(suffix){
      const {png,width,height,colors,status}=await page.evaluate(()=>test.capture())
      assert.deepEqual({width,height},viewport)
      assert.equal(status,0)
      assert.ok(colors>25,'Empty scene: '+colors+' colors')
      if(process.env.GDMINI_CAPTURE){
        fs.mkdirSync(process.env.GDMINI_CAPTURE,{recursive:true})
        fs.writeFileSync(path.join(process.env.GDMINI_CAPTURE,target+'-'+suffix+'.png'),Buffer.from(png.split(',')[1],'base64'))
      }
      return png
    }
    if(deferred){
      const all=packages.map(p=>p.name).sort()
      const requested=()=>page.evaluate(()=>test.requested.slice().sort())
      assert.deepEqual(await requested(),startups)
      // This fixture uses frame five for the actual scripted request.
      // Prefetch may start after drawing the first frame, never before it.
      const leftOnly=await capture('before-request')
      if(prefetch)await page.waitForFunction(n=>test.requested.length===n,all.length,{polling:25,timeout:5000})
      assert.deepEqual(await requested(),prefetch?all:startups)
      await advance(4)
      await page.waitForFunction(n=>test.mounted.length===n,all.length,{polling:25,timeout:10000})
      await page.waitForFunction(()=>{
        test.advance(1)
        const gl=document.querySelector('canvas').getContext('webgl2'),px=new Uint8Array(4*64*64)
        gl.readPixels(Math.floor(gl.drawingBufferWidth*0.63),Math.floor(gl.drawingBufferHeight/2)-32,
          64,64,gl.RGBA,gl.UNSIGNED_BYTE,px)
        return new Set(new Uint32Array(px.buffer)).size>100
      },undefined,{polling:35,timeout:10000})
      assert.notEqual(await capture('later'),leftOnly)
      assert.deepEqual(await requested(),all,'a physical package was mounted twice')
      console.log('PASS deferred scene visible after',prefetch?'first-frame prefetch':'script request',
        'with',all.length-startups.length,'physical parts')
    }else await advance(knotlings?229:59)
    const before=await capture(tray?'tray-home':'start')
    if(sdkName){
      assert.equal(await page.evaluate(()=>{test.emit('Hide');return test.ready()}),false)
      await page.evaluate(()=>{
        test.emit('Show')
        test.emit('WindowResize',{windowWidth:360,windowHeight:800,pixelRatio:2})
        const canvas=document.querySelector('canvas')
        if(canvas.width!==720||canvas.height!==1600)throw Error('Incorrect pixel ratio after resize')
        test.advance(2)
        test.emit('WindowResize',{})
      })
      await advance(2)
    }
    if(!tray&&flags.includes('--restore')){
      await page.evaluate(()=>Promise.race([test.restore(),
        new Promise((_,reject)=>setTimeout(()=>reject(Error('Context restore timed out')),10000))]))
      await advance(2)
      await capture('restored')
    }
    if(knotlings){
      async function touch(event,x,y){
        if(!sdkName){
          await page.mouse.move(x,y)
          if(event==='Start')await page.mouse.down()
          if(event==='End')await page.mouse.up()
        }else await page.evaluate(({event,x,y})=>test.emit('Touch'+event,
          {changedTouches:[{identifier:7,clientX:x,clientY:y}]}),{event,x,y})
      }
      async function drag(x,y,u=x,v=y){
        await touch('Start',x,y)
        await advance(5)
        if(x!==u||y!==v)for(let i=1;i<=20;i++){
          await touch('Move',x+(u-x)*i/20,y+(v-y)*i/20)
          await advance(1)
        }
        await touch('End',u,v)
      }
      if(!tray){
        await drag(307,358,125,358)
        await advance(425)
        const after=await capture('next')
        assert.ok(before!==after,'Frame did not change')
        const level=await page.evaluate(()=>{
          const key=Object.keys(localStorage).find(k=>k.endsWith('/save.json'))
          return key&&JSON.parse(localStorage.getItem(key)).level
        })
        assert.equal(level,2,'Expected progress saved after solving level one')
      }else{
        await advance(35)
        await drag(216,760);await advance(270)
        await drag(85,840);await advance(150)
        await drag(331.48,459.05,177.5,459.05);await advance(140)
        await drag(109.6,306.6,252.9,379.7);await advance(225)
        await capture('tray-4-fixed')
        const height=await page.evaluate(()=>{
          test.advance(1)
          const gl=document.querySelector('canvas').getContext('webgl2')
          const pixels=new Uint8Array(74*77*4)
          gl.readPixels(68,gl.drawingBufferHeight-722,74,77,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
          // At 432x936, count rows occupied by orange yarn in slot one.
          // Exclude the tan felt and the occasional isolated particle.
          let rows=0
          for(let y=0;y<77;y++){
            let count=0
            for(let x=0;x<74;x++){
              const i=4*(y*74+x),r=pixels[i],g=pixels[i+1],b=pixels[i+2]
              if(r>180&&g<165&&b<90&&r>g*1.35)count++
            }
            if(count>=6)rows++
          }
          return rows
        })
        assert.ok(height>=48&&height<=66,'Unexpected tray yarn height '+height)
        console.log('PASS level 4 projected orange yarn height',height,'pixels')
      }
    }
    if(campaign)await require('./spatial-campaign.cjs')(page)
    assert.deepEqual(await page.evaluate(()=>test.failures),[])
    assert.deepEqual(errors,[])
    console.log('PASS',target,'WebGL2,',startup.length,'startup packages'+(tray?', tray replay':knotlings?', level 1 drag and level 2 save':''))
  }finally{await browser.close()}
}
run().then(()=>includeTray?run(true):undefined).catch(error=>{console.error(error);process.exitCode=1})

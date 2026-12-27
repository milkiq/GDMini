// python -B -X utf8 tests/web_label.py --chrome
const assert=require('node:assert/strict')
const {resolve}=require('node:path')
const {chromium}=require(process.env.PW_CORE||'../compat/node_modules/playwright-core')

async function exercise(browser,renderer){
  const page=await browser.newPage({viewport:{width:400,height:240},hasTouch:true})
  page.setDefaultTimeout(6000)
  const errors=[],events=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='log')events.push(m.text())})
  const frame=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
  const tap=async step=>{
    await page.touchscreen.tap(280,164)
    await frame()
    assert.equal(events.at(-1),'step '+step)
  }
  const sample=()=>page.evaluate(mode=>new Promise(resolve=>requestAnimationFrame(()=>{
    const canvas=document.querySelector('canvas')
    if(!canvas){resolve(null);return}
    const w=canvas.width,h=canvas.height
    const gl=mode==='webgl2'?canvas.getContext('webgl2'):null
    const data=new Uint8Array(w*h*4)
    if(gl)gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,data)
    else data.set(canvas.getContext('2d').getImageData(0,0,w,h).data)
    const pixel=(x,y)=>((gl?h-1-y:y)*w+x)*4
    const ink=(x,y,width,height)=>{
      let first=Infinity,last=-Infinity,n=0,top=Infinity,bottom=-Infinity
      for(let i=x;i<x+width;i++)for(let j=y;j<y+height;j++){
        if(data[pixel(i,j)]<175)continue
        n++;first=Math.min(first,i);last=Math.max(last,i);top=Math.min(top,j);bottom=Math.max(bottom,j)
      }
      return n?{n,first,last,top,bottom}:{n}
    }
    const index=pixel(22,14)
    resolve({bg:[...data.subarray(index,index+3)],body:ink(20,12,112,90),demo:ink(168,12,138,50),
      rich:ink(20,140,150,70),after:ink(306,12,80,50)})
  })),renderer)
  try{
    await page.route('**/*',route=>{
      const url=new URL(route.request().url()),key=url.pathname.slice(1)
      if(url.origin!=='https://gdmini.test'||!/^([\w-]+\/)*[\w.-]+$/.test(key))return route.abort()
      return route.fulfill({path:resolve(process.argv[2],renderer,'payload',key)})
    })
    await page.goto('https://gdmini.test/index.html')
    let a
    for(let n=0;n<80;n++){
      a=await sample()
      if(a?.body.n>0||errors.length)break
    }
    assert.equal(await page.locator('pre').textContent(),'')
    assert.ok(a.bg[0]===0&&a.bg[1]===0&&Math.abs(a.bg[2]-128)<=1,JSON.stringify(a))
    assert.equal(a.demo.n,0)
    assert.ok(a.body.top>=18&&a.body.first>=30&&a.body.bottom>70,JSON.stringify(a.body))
    assert.ok(a.rich.top>=146&&a.rich.first>=30,JSON.stringify(a.rich))
    await tap(1)
    const first=await sample()
    assert.ok(first.demo.n>0&&first.demo.first>=178&&first.demo.last<222,JSON.stringify(first.demo))
    assert.ok(first.body.n>0&&first.body.bottom<a.body.bottom-10)
    await tap(2)
    const second=await sample()
    assert.ok(second.demo.first>first.demo.first+20&&second.demo.last<290,JSON.stringify(second.demo))
    assert.ok(second.body.n>0&&second.body.bottom<first.body.bottom-10)
    await tap(3)
    const full=await sample()
    assert.ok(full.demo.n>second.demo.n*2&&full.demo.last<=296)
    await tap(4)
    assert.equal((await sample()).demo.n,0)
    await tap(5)
    const ellipsis=await sample()
    assert.equal(ellipsis.after.n,0)
    assert.ok(ellipsis.demo.n>0&&ellipsis.demo.n<first.demo.n)
    await tap(6)
    const trimmed=await sample()
    assert.equal(trimmed.after.n,0)
    assert.ok(trimmed.demo.n>ellipsis.demo.n*4)
    assert.deepEqual(errors,[])
    assert.equal(await page.locator('pre').textContent(),'')
  }finally{await page.close()}
}

async function main(){
  const browser=await chromium.launch({headless:true,
    executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args:['--disable-background-networking','--disable-sync']})
  try{
    await exercise(browser,'canvas2d')
    await exercise(browser,'webgl2')
    console.log('PASS Chrome',browser.version(),'Canvas2D and WebGL2 Label line clipping, character reveal, uppercase and ellipsis')
  }finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1})

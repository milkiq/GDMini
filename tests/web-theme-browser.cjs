// python -B -X utf8 tests/web_theme.py --chrome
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
    const color=(x,y)=>{
      const i=pixel(x,y)
      return [data[i],data[i+1],data[i+2]].map(c=>Number(c>175)).join('')
    }
    const ink=(left,right)=>{
      for(let x=left;x<right;x++)for(let y=15;y<64;y++){
        const c=color(x,y)
        if(c!=='000')return {x,c}
      }
      return {x:-1,c:''}
    }
    resolve({caption:ink(8,182),fixed:ink(230,364),panel:color(92,135)})
  })),renderer)
  try{
    await page.route('**/*',route=>{
      const url=new URL(route.request().url()),key=url.pathname.slice(1)
      if(url.origin!=='https://gdmini.test'||!/^([\w-]+\/)*[\w.-]+$/.test(key))return route.abort()
      return route.fulfill({path:resolve(process.argv[2],renderer,'payload',key)})
    })
    await page.goto('https://gdmini.test/index.html')
    for(let n=0;n<80;n++){
      const a=await sample()
      if(a?.caption.c||errors.length)break
    }
    assert.equal(await page.locator('pre').textContent(),'')
    const colors=[
      ['100','110','100'],['010','110','100'],['010','110','010'],['001','110','001'],
      ['101','110','001'],['111','001','001'],['101','001','010'],['001','001','010'],
      ['001','001','010'],['010','010','010'],['111','111','000'],['010','010','010']
    ]
    const xs=[]
    for(let i=0;i<colors.length;i++){
      if(i)await tap(i)
      const current=await sample()
      const {caption,fixed,panel}=current
      xs.push(caption.x)
      assert.deepEqual([caption.c,fixed.c,panel],colors[i],i+' '+JSON.stringify(current))
    }
    assert.equal(xs[1]-xs[0],18)
    assert.equal(xs[3]-xs[0],8)
    assert.equal(xs[10]-xs[0],-12)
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
    console.log('PASS Chrome',browser.version(),'Canvas2D and WebGL2 live theme colors, style boxes and inherited margins')
  }finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1})

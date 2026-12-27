// python -B -X utf8 tests/web_label_settings.py --chrome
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
    const ink=(left,right)=>{
      const counts={}
      for(let x=left;x<right;x++)for(let y=2;y<112;y++){
        const i=pixel(x,y)
        const rgb=[data[i],data[i+1],data[i+2]]
        if(!rgb.some(c=>c>=126))continue
        const key=rgb.map(c=>Number(c>=126)).join('')
        counts[key]=(counts[key]||0)+1
      }
      return Object.keys(counts).filter(c=>counts[c]>=16).sort()
    }
    resolve([ink(4,182),ink(200,390)])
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
      if(a?.[0].length||errors.length)break
    }
    assert.equal(await page.locator('pre').textContent(),'')
    const red=['001','010','011','100','101'],white=['001','010','011','101','111']
    const expected=[
      [red,red],[white,white],[['110'],white],[['110'],['111']],[['010'],['111']],
      [['101'],['111']],[['001'],['001']],[['111'],['111']]
    ]
    for(let i=0;i<expected.length;i++){
      if(i)await tap(i)
      const actual=await sample()
      assert.deepEqual(actual,expected[i],renderer+' step '+i+' '+JSON.stringify(actual))
    }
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
    console.log('PASS Chrome',browser.version(),'Canvas2D and WebGL2 LabelSettings masks, stacked outlines and shadows')
  }finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1})

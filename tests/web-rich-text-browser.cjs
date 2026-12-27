// python -B -X utf8 tests/web_rich_text.py --chrome
const assert=require('node:assert/strict')
const {resolve}=require('node:path')
const {chromium}=require(process.env.PW_CORE||'../compat/node_modules/playwright-core')

async function exercise(browser,renderer){
  const page=await browser.newPage({viewport:{width:320,height:230}})
  page.setDefaultTimeout(6000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  try{
    // Give the HTML and baked font pages the same origin, as on a web host.
    await page.route('**/*',route=>{
      const url=new URL(route.request().url()),key=url.pathname.slice(1)
      if(url.origin!=='https://gdmini.test'||!/^([\w-]+\/)*[\w.-]+$/.test(key))return route.abort()
      return route.fulfill({path:resolve(process.argv[2],renderer,'payload',key)})
    })
    await page.goto('https://gdmini.test/index.html')
    const frame=()=>page.evaluate(mode=>new Promise(resolve=>requestAnimationFrame(()=>{
      const canvas=document.querySelector('canvas')
      if(!canvas){resolve([]);return}
      const gl=mode==='webgl2'?canvas.getContext('webgl2'):null
      if(mode==='webgl2'&&!gl){resolve([]);return}
      const {width,height}=canvas
      const pixels=gl?new Uint8Array(width*height*4):canvas.getContext('2d').getImageData(0,0,width,height).data
      if(gl)gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
      const bounds=Array.from({length:4},()=>({x:width,y:height,x2:-1,y2:-1,total:0,stroke:0}))
      for(let y=0;y<height;y++){
        let previous=-1,count=0
        for(let x=0;x<width;x++){
          const i=((gl?height-1-y:y)*width+x)*4
          const r=pixels[i],g=pixels[i+1],b=pixels[i+2]
          const color=r>60&&g>60&&b<5?3:r>60&&g<5&&b<5?0:g>60&&r<5&&b<5?1:b>60&&r<5&&g<5?2:-1
          count=color===previous?count+1:1
          previous=color
          if(color<0)continue
          const box=bounds[color]
          box.x=Math.min(box.x,x);box.y=Math.min(box.y,y)
          box.x2=Math.max(box.x2,x);box.y2=Math.max(box.y2,y)
          box.total++;box.stroke=Math.max(box.stroke,count)
        }
      }
      resolve(bounds)
    })),renderer)
    let bounds
    for(let i=0;i<75;i++){
      bounds=await frame()
      if(errors.length||bounds[0]?.total)break
    }
    assert.deepEqual(errors,[])
    assert.equal(await page.locator('pre').textContent(),'')
    const [red,green,blue,yellow]=bounds
    const detail=renderer+' '+JSON.stringify(bounds)
    assert.ok(red?.total>110&&Math.abs((red.x2+red.x)/2-160)<3&&red.y>=10&&red.y2<=33,detail)
    assert.ok(green.total>250&&green.x>205&&green.x2>=305&&green.y>=33&&green.y2<=75,detail)
    assert.ok(blue.total>60&&blue.x<=11&&blue.stroke>=31&&blue.y>=75&&blue.y2<99,detail)
    assert.ok(yellow.total>75&&yellow.stroke>=39&&Math.abs((yellow.x+yellow.x2)/2-160)<3&&yellow.y>=98,detail)
  }finally{await page.close()}
}
async function main(){
  const browser=await chromium.launch({headless:true,
    executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args:['--disable-background-networking','--disable-sync']})
  try{
    await exercise(browser,'canvas2d')
    await exercise(browser,'webgl2')
    console.log('PASS Chrome',browser.version(),'Canvas2D and WebGL2 type, color, alignment, underline and strike pixels')
  }finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1})

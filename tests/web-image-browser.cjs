// python -B -X utf8 tests/web_image.py --chrome
const assert=require('node:assert/strict')
const {resolve}=require('node:path')
const {pathToFileURL}=require('node:url')
const {chromium}=require(process.env.PW_CORE||'../compat/node_modules/playwright-core')

async function exercise(browser,renderer){
  const page=await browser.newPage({viewport:{width:256,height:160}})
  page.setDefaultTimeout(6000)
  const messages=[],errors=[]
  page.on('console',message=>{if(message.type()==='log')messages.push(message.text())})
  page.on('pageerror',e=>errors.push(e.message))
  try{
    await page.goto(pathToFileURL(resolve(process.argv[2],renderer,'payload/index.html')).href)
    const sample=()=>page.evaluate(mode=>new Promise(resolve=>requestAnimationFrame(()=>{
      const canvas=document.querySelector('canvas')
      if(!canvas){resolve([]);return}
      const gl=mode==='webgl2'?canvas.getContext('webgl2'):null
      const ctx=gl?null:canvas.getContext('2d')
      const out=[]
      for(const [x,y] of [[24,24],[56,24],[88,24],[24,56],[168,24],[200,24],[120,88]]){
        const rgb=new Uint8Array(4)
        if(gl)gl.readPixels(x,canvas.height-1-y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,rgb)
        else rgb.set(ctx.getImageData(x,y,1,1).data)
        out.push(Array.from(rgb.slice(0,3)))
      }
      resolve(out)
    })),renderer)
    let first=[]
    for(let i=0;i<60;i++){
      first=await sample()
      if(first[0]?.[0]===255||errors.length)break
    }
    assert.equal(await page.locator('pre').textContent(),'')
    assert.deepEqual(errors,[])
    const r=[255,0,0],g=[0,255,0],b=[0,0,255],black=[0,0,0],y=[255,255,0],m=[255,0,255]
    assert.deepEqual(first,[r,g,b,black,g,b,r])
    await page.mouse.click(182,131)
    let second=[]
    for(let i=0;i<45;i++){
      second=await sample()
      if(second[1]?.[0]===255||errors.length)break
    }
    assert.deepEqual(errors,[])
    assert.equal(await page.locator('pre').textContent(),'')
    assert.deepEqual(second.slice(0,6),[r,y,m,black,y,m])
    assert.equal(second[6][0],0)
    for(const channel of second[6].slice(1))assert.ok(Math.abs(channel-128)<=1)
    assert.equal(messages.length,1)
    const parts=messages[0].split(' ')
    assert.deepEqual(parts.slice(0,3),['uploaded','1','12'])
    assert.ok(Math.abs(Number(parts[3])-Number(process.argv[3]))<.005,messages[0])
  }finally{await page.close()}
}
async function main(){
  const browser=await chromium.launch({headless:true,
    executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args:['--disable-background-networking','--disable-sync']})
  try{
    await exercise(browser,'canvas2d')
    await exercise(browser,'webgl2')
    console.log('PASS Chrome',browser.version(),'Canvas2D + WebGL2 RGBA uploads, readback, cropped sprites and live changes')
  }finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1})

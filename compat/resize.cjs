// Black-box resize test for the stock aim browser ZIP. Only pixels and
// pointer events cross the boundary. There is no SDK import or observer.
const {chromium}=require(process.env.PW_CORE||'playwright-core')
const fs=require('node:fs')
const path=require('node:path')
const assert=require('node:assert/strict')
const [dir,output]=process.argv.slice(2)
const origin='https://gdmini.test'
const payload=path.resolve(dir)
const out=path.resolve(output)
const errors=[]
const DPR=1.25

async function exercise(page){
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(8000)
  await page.route('**/*',route=>{
    const u=new URL(route.request().url())
    if(u.origin!==origin||!['/index.html','/game.js'].includes(u.pathname)){
      errors.push(u.pathname)
      return route.abort()
    }
    return route.fulfill({path:path.join(payload,u.pathname.slice(1))})
  })
  await page.goto(origin+'/index.html')
  const records=[]
  async function pose(name,world,hud){
    const handle=await page.waitForFunction(([tx,ty,hud,dpr])=>{
      const c=document.querySelector('canvas')
      const {width:w,height:h}=c,box=c.getBoundingClientRect()
      if(w!==Math.round(box.width*dpr)||h!==Math.round(box.height*dpr))return false
      const rgba=c.getContext('2d').getImageData(0,0,w,h).data
      const scale=Math.min(w/256,h/144),left=(w-scale*256)/2,top=(h-scale*144)/2
      function locate(red,green,blue,x,y,ww,hh){
        let l=w,t=h,r=0,b=0
        for(let i=0;i<rgba.length;i+=4){
          if(Math.abs(rgba[i]-red)>4||Math.abs(rgba[i+1]-green)>4||Math.abs(rgba[i+2]-blue)>4)continue
          const px=i/4%w,py=Math.floor(i/4/w)
          l=Math.min(l,px);r=Math.max(r,px+1);t=Math.min(t,py);b=Math.max(b,py+1)
        }
        const err=Math.max(Math.abs((r+l)/2-left-scale*x),Math.abs((b+t)/2-top-scale*y))
        if(l>=r||t>=b||err>.51||Math.abs(r-l-ww*scale)>2.01||Math.abs(b-t-hh*scale)>2.01)return
        return {bounds:[l,t,r,b],error:err,cssCenter:[box.left+(r+l)*box.width/2/w,box.top+(b+t)*box.height/2/h]}
      }
      const token=locate(26,230,122,tx,ty,64,32)
      const flag=locate(245,82,31,hud,16,8,8)
      if(!token||!flag)return false
      return {rect:[box.left,box.top,box.width,box.height],backing:[w,h],token,flag}
    },[...world,hud,DPR])
    const sample=await handle.jsonValue()
    await handle.dispose()
    records.push({name,world,hud,...sample})
    const png=await page.evaluate(()=>document.querySelector('canvas').toDataURL('image/png').split(',')[1])
    fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(png,'base64'))
    return sample.token.cssCenter
  }
  const start=[152,88],moved=[104,72]
  let point=await pose('wide',start,16)
  await page.mouse.move(...point)
  await page.mouse.down()
  await pose('held',start,24)
  await page.setViewportSize({width:317,height:591})
  await pose('portrait-held',start,24)
  await page.mouse.up()
  point=await pose('portrait-release',moved,24)
  await page.mouse.click(...point)
  await pose('portrait-hit',moved,32)
  // This touches only the top letterbox. A bad hit also breaks the next
  // positive assertion, which prevents sampling the previous frame too early.
  await page.mouse.click(110,8)
  await page.setViewportSize({width:777,height:333})
  point=await pose('odd',moved,32)
  await page.mouse.click(...point)
  await pose('odd-hit',moved,40)
  // Exercise a canvas whose client rect does not start at the page origin.
  await page.evaluate(()=>{
    const c=document.querySelector('canvas')
    c.style.cssText='position:absolute;left:53px;top:67px;width:476px;height:246px'
    window.dispatchEvent(new Event('resize'))
  })
  point=await pose('inset',moved,40)
  await page.mouse.click(...point)
  await pose('inset-hit',moved,48)
  assert.equal(await page.locator('pre').innerText(),'')
  assert.deepEqual(errors,[])
  return records
}

async function main(){
  fs.mkdirSync(out,{recursive:true})
  const browser=await chromium.launch({headless:true,
    executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args:['--disable-background-networking','--disable-sync','--no-first-run',
          '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--force-color-profile=srgb']})
  try{
    const page=await browser.newPage({viewport:{width:640,height:288},deviceScaleFactor:DPR,serviceWorkers:'block'})
    const records=await exercise(page)
    const peak=Math.max(...records.flatMap(r=>[r.token.error,r.flag.error]))
    const report={passed:true,version:browser.version(),dpr:DPR,peak,records}
    fs.writeFileSync(path.join(out,'resize.json'),JSON.stringify(report,null,2)+'\n')
    console.log('PASS',records.length,'live surfaces and gestures, max center error',peak,'physical px')
  }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})

const fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url')
const {chromium}=require(process.env.PW_CORE||'playwright-core')
const assert=require('node:assert/strict')
const here=path.resolve(__dirname,'..')
const read=(rel)=>pathToFileURL(path.join(here,rel)).href
async function main(){
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--disable-background-networking','--disable-sync','--no-first-run','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
 try{
  const p=await b.newPage({viewport:{width:800,height:440}})
  p.setDefaultTimeout(4600)
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  const results=[]
  for(const [file,kind] of [['examples/handwritten.html','handwritten'],['artifacts/verified/switch-browser/payload/index.html','generated'],['artifacts/verified/textures/payload/index.html','textures']]){
    if(kind==='textures')await p.addInitScript(()=>{const draw=CanvasRenderingContext2D.prototype.drawImage;window.textures=0;CanvasRenderingContext2D.prototype.drawImage=function(...args){const result=draw.apply(this,args);window.textures++;return result}})
    await p.goto(read(file))
    if(kind==='textures')await p.waitForFunction(()=>window.textures>=2)
    else await p.waitForFunction(()=>{const c=document.querySelector('canvas');return c?.width===800&&c.getContext('2d').getImageData(400,220,1,1).data[3]===255})
    const before=kind==='textures'?null:await p.evaluate(()=>document.querySelector('canvas').toDataURL())
    if(kind!=='textures'){
      await p.mouse.click(120,220)
      await p.waitForFunction(prev=>document.querySelector('canvas').toDataURL()!==prev,before)
    }
    const status=await p.evaluate(()=>({error:document.querySelector('pre').textContent,canvas:!!document.querySelector('canvas'),width:document.querySelector('canvas').width}))
    assert.equal(status.error,'')
    results.push({file,drawn:status.canvas,changed:kind==='textures'?null:true})
  }
  await p.setViewportSize({width:360,height:640})
  const modern='artifacts/verified/modern-browser/payload/index.html'
  await p.goto(read(modern))
  await p.waitForFunction(()=>{
    const c=document.querySelector('canvas')
    if(c?.width!==360||c.height!==640)return false
    const rgba=c.getContext('2d').getImageData(180,320,1,1).data
    return rgba[1]>200 && rgba[0]<120
  })
  const dial=await p.evaluate(()=>document.querySelector('canvas').toDataURL())
  await p.waitForFunction(s=>document.querySelector('canvas').toDataURL()!==s,dial)
  results.push({file:modern,drawn:true,changed:true})
  await p.goto(read('design/inline.html'))
  const heights={}
  for(const w of [728,390]){
   await p.setViewportSize({width:w,height:660});heights[w]=[]
   assert.equal(await p.locator('button').count(),5)
   for(let i=0;i<5;i++){
    await p.locator('button').nth(i).click()
    const metrics=await p.evaluate(()=>({content:document.body.getBoundingClientRect().height,overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth}))
    assert.ok(metrics.overflow<2)
    heights[w].push(metrics.content)
   }
  }
  assert.deepEqual(errors,[])
  const record={results,heights,errors}
  fs.writeFileSync(path.join(here,'records/offline-preview.json'),JSON.stringify(record,null,2))
  console.log(record)
 }finally{await b.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})

const fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url')
const {chromium}=require(process.env.PW_CORE||'playwright-core')
const assert=require('node:assert/strict')
const here=path.resolve(__dirname,'..')
async function run(){
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--disable-background-networking','--disable-sync','--no-first-run','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
 try{
  const p=await b.newPage({viewport:{width:1280,height:900}})
  const errs=[]
  p.on('pageerror',e=>errs.push(e.message))
  p.setDefaultTimeout(3800)
  await p.goto(pathToFileURL(path.join(here,'design/coverage.html')).href)
  const get=n=>p.locator(n).innerText()
  assert.equal(await p.locator('#list .row').count(),22)
  assert.equal(await get('#caseTitle'),'pong')
  assert.match(await get('#info'),/Area2D.*Camera2D.*CollisionShape2D.*ColorRect/)
  assert.match(await get('#caseMeta'),/6 条持久连接/)
  const widths=[]
  for(const width of [1280,975,768,390,360]){
   await p.setViewportSize({width,height:860})
   const overflow=await p.evaluate(()=>({body:document.body.scrollWidth-document.documentElement.clientWidth,rows:[...document.querySelectorAll('.row,.bar')].filter(n=>n.scrollWidth>n.clientWidth+1).length}))
   assert.equal(overflow.body,0);assert.equal(overflow.rows,0)
   widths.push(width)
   if([1280,390].includes(width))await p.screenshot({path:path.join(here,'.local','coverage-'+width+'.png'),fullPage:true})
  }
  const click=async s=>p.locator(s).click()
  await click('[data-group=camera]');assert.equal(await p.locator('#list .row').count(),16)
  await click('#clear')
  await click('[data-mode=freq]');assert.match(await get('#extra'),/中 2 个工程/)
  await click('[data-mode=area]');assert.match(await get('#extra'),/中 2 个工程/)
  await click('[data-project=pong]');assert.equal(await get('#info div:first-child p'),'本次扫描未发现')
  await click('[data-project=sprite_shaders]');assert.match(await get('#caseMeta'),/9 个着色器/)
  await p.locator('#which').selectOption('all');assert.equal(await p.locator('#list .row').count(),27)
  await p.locator('#scope').selectOption('all_text')
  assert.deepEqual(await p.locator('#counts b').allTextContents(),['27','108','118','27'])
  await click('[data-group=viewport]');assert.equal(await p.locator('#list .row').count(),3)
  assert.deepEqual(errs,[])
  const record={status:'pass',widths,tests:['project filters','main and complete scopes','candidate counts','resource and connection signals','narrow-screen overflow'],errors:errs}
  fs.writeFileSync(path.join(here,'records/coverage-ui.json'),JSON.stringify(record,null,2)+'\n')
  console.log(record)
 }finally{await b.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})

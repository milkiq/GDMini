// Development QA only. No browser or Playwright dependency in the exported SDK or npm runtime.
const {chromium}=require(process.env.PW_CORE||'playwright-core')
const path=require('node:path'),fs=require('node:fs'),{pathToFileURL}=require('node:url'),assert=require('node:assert/strict')
const base=path.resolve(__dirname,'..')
const file=name=>path.join(base,name)
async function main(){
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--disable-background-networking','--disable-sync','--no-first-run','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
  try{
    const page=await browser.newPage({viewport:{width:1440,height:970}})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.setDefaultTimeout(5000)
    await page.goto(pathToFileURL(file('design/review.html')).href)
    await page.evaluate(()=>document.fonts.ready)
    const chapters=page.locator('article')
    assert.equal(await chapters.count(),10)
    const links=await page.locator('a').evaluateAll(a=>a.map(e=>e.getAttribute('href')))
    for(const link of links){
      if(link.startsWith('#'))assert.equal(await page.locator(link).count(),1,link)
      else if(!link.includes('://'))assert.ok(fs.existsSync(file('design/'+link)),link)
    }
    for(const k of ['meter','switch','textures','flight','held-out-repeat']){
      await page.locator('[data-case="'+k+'"]').click()
      const text=await page.locator('#modules').innerText()
      if(k==='meter')assert.doesNotMatch(text,/timer|polygon|character/)
      if(k==='switch')assert.match(text,/timer/)
      if(k==='textures')assert.match(text,/sprite/)
    }
    await page.evaluate(()=>window.scrollTo(0,0))
    const devices=[]
    for(const width of [1440,1080,768,390]){
      await page.setViewportSize({width,height:960})
      const wide=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)
      devices.push({width,overflow:wide})
    }
    await page.setViewportSize({width:1280,height:935})
    await page.emulateMedia({media:'print'})
    const audit=await chapters.evaluateAll(nodes=>nodes.map(a=>{
      const box=a.getBoundingClientRect()
      const foot=a.querySelector('footer').getBoundingClientRect()
      const content=a.querySelector('main').getBoundingClientRect()
      const tooWide=[...a.querySelectorAll('pre,.gridwrap,.note,.block')].filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+1).map(e=>e.textContent.slice(0,15))
      const svgIssues=[]
      for(const svg of a.querySelectorAll('svg')){
        const rects=[...svg.querySelectorAll('rect')].map(r=>r.getBBox())
        for(const text of svg.querySelectorAll('text')){
          const b=text.getBBox(),cx=b.x+b.width/2,cy=b.y+b.height/2
          const rect=rects.find(r=>cx>=r.x&&cx<=r.x+r.width&&cy>=r.y&&cy<=r.y+r.height)
          if(rect&&(b.x<rect.x+2||b.x+b.width>rect.x+rect.width-2))svgIssues.push(text.textContent)
          if(b.x<0||b.y<0||b.x+b.width>1160||b.y+b.height>svg.viewBox.baseVal.height)svgIssues.push('outside '+text.textContent)
        }
      }
      return {id:a.id,clearance:Math.floor(foot.top-content.bottom),tooWide,svgIssues,width:box.width}
    }))
    const tmp=file('.local/review.pdf')
    await page.pdf({path:tmp,format:'A4',landscape:true,printBackground:true,preferCSSPageSize:true,outline:true,tagged:true})
    for(let i=0;i<10;i++)await chapters.nth(i).screenshot({path:file('.local/layout-'+(i+1)+'.png')})
    const qa={audit,devices,links:links.length,errors}
    fs.writeFileSync(file('records/layout.json'),JSON.stringify(qa,null,2))
    const issues=audit.filter(a=>a.clearance<10||a.tooWide.length||a.svgIssues.length)
    console.log(audit.map(x=>[x.id,x.clearance]),JSON.stringify({issues,errors,devices}))
    if(issues.length||errors.length||devices.some(d=>d.overflow>1))throw Error('Inspect layout')
    fs.copyFileSync(tmp,file('design/GDMini2D.pdf'))
  }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})

// Offline acceptance of the evidence viewer, separate from all game entrypoints.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const crypto=require('node:crypto')
const path=require('node:path')
const {pathToFileURL}=require('node:url')
const {chromium}=require(process.env.PW_CORE||'playwright-core')

async function main(){
  const file=path.resolve(process.argv[2])
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args:['--disable-background-networking','--disable-sync','--no-first-run','--host-resolver-rules=MAP * ~NOTFOUND']})
  try{
    const errors=[],page=await browser.newPage({viewport:{width:1120,height:800},serviceWorkers:'block'})
    page.on('pageerror',e=>errors.push(e.message))
    await page.route(/^https?:/,route=>{errors.push('network request');return route.abort()})
    await page.goto(pathToFileURL(file).href)
    const stats=await page.evaluate(async()=>{
      const q=sel=>document.querySelector(sel)
      const check=(value,msg)=>{if(!value)throw Error(msg)}
      const select=(selector,index)=>{
        const el=q(selector)
        el.selectedIndex=index
        el.dispatchEvent(new Event('change'))
      }
      let checks=0,groups=0
      check(document.querySelectorAll('nav button').length===6,'missing case')
      for(const [p,button] of [...document.querySelectorAll('nav button')].entries()){
        button.click()
        const view=evidence.pages[p]
        check(button.getAttribute('aria-pressed')==='true','inactive selection')
        for(let hz=0;hz<q('#rate').options.length;hz++){
          select('#rate',hz)
          const list=view.profiles[hz]
          groups++
          check(q('#event').options.length===list.events.length,'missing events')
          for(const [j,event] of list.events.entries()){
            select('#event',j)
            for(const pose of event.views){
              if(event.views.length>1)q('[data-step="'+pose.delta+'"]').click()
              await Promise.all([...document.querySelectorAll('img')].map(img=>img.decode()))
              for(let i=0;i<2;i++){
                const side=pose.sides[i],prefix=i?'#b-':'#a-'
                const img=q(prefix+'photo'),meta=q(prefix+'meta').textContent
                check(img.naturalWidth===side.w&&img.naturalHeight===side.h,'invalid PNG')
                check(img.src.split(',')[1]===evidence.images[side.image],'wrong picture')
                check(meta.includes('显示 '+side.frame+'　')&&meta.includes('已走 '+side.tick+' 步'),'wrong state')
                for(const [r,k] of view.fields.entries())
                  check(q('tbody').rows[r].cells[i+1].textContent===format(side.values[k]),'wrong cell')
              }
              check(view.warning===q('#status').classList.contains('warn'),'incorrect result')
              checks++
            }
          }
        }
      }
      const cells=q('tbody').rows
      check(cells[0].cells[1].textContent==='64'&&cells[0].cells[2].textContent==='64'&&
            cells[1].cells[1].textContent==='64'&&cells[1].cells[2].textContent==='65','offset hidden')
      for(const img of document.images){
        const lens=img.parentElement.getBoundingClientRect(),pic=img.getBoundingClientRect()
        const y=pic.top+72*pic.height/144,x=pic.left+80*pic.width/256
        check(y>lens.top&&y<lens.bottom&&Math.abs(x-(lens.left+lens.right)/2)<1,'zoom misses fault')
      }
      q('#zoom').click()
      check(!document.querySelector('.lens.zoom'),'cannot leave zoom')
      return {profiles:groups,views:checks,pngs:Object.keys(evidence.images).length}
    })
    for(const width of [320,390,728,1120]){
      await page.setViewportSize({width,height:850})
      await page.evaluate(async w=>{
        for(const b of document.querySelectorAll('nav button')){
          b.click()
          await Promise.all([...document.images].map(img=>img.decode()))
          if(document.documentElement.scrollWidth>w)throw Error('overflow '+b.textContent+' '+w)
        }
      },width)
    }
    assert.deepEqual(errors,[])
    assert.equal(stats.profiles,13)
    assert.equal(stats.views,185)
    const result={passed:true,sha256:crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),
      ...stats,widths:[320,390,728,1120],networkRequests:0,chrome:browser.version()}
    if(process.argv[3])fs.writeFileSync(process.argv[3],JSON.stringify(result,null,2)+'\n')
    console.log('PASS',result)
  }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})

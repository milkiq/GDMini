const assert=require('node:assert/strict')
const {basename,resolve}=require('node:path')
const {pathToFileURL}=require('node:url')
const {chromium}=require(process.env.PW_CORE||'../compat/node_modules/playwright-core')

async function exercise(browser,dir){
  const page=await browser.newPage({viewport:{width:320,height:180}})
  const output=[],errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  page.on('console',message=>{if(message.text().startsWith('RTC_'))output.push(message.text())})
  page.setDefaultTimeout(20000)
  try{
    await page.route(/^https?:/,route=>route.abort())
    await Promise.all([
      page.waitForEvent('console',m=>/^RTC_(OK|ERROR)/.test(m.text())),
      page.goto(pathToFileURL(resolve(dir,'payload/index.html')).href)
    ])
    assert.deepEqual(output,['RTC_BEGIN','RTC_PACKETS','RTC_OK'])
    assert.deepEqual(errors,[])
    console.log('PASS',basename(dir),'Chrome',browser.version(),'WebRTC offer/answer, ICE, text, binary, negotiated channels, reverse Variant and close')
  }catch(error){
    console.error({dir,output,errors,notice:await page.locator('pre').allTextContents()})
    throw error
  }finally{await page.close()}
}

async function main(){
  const browser=await chromium.launch({headless:true,
    executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args:['--disable-background-networking','--disable-sync','--disable-component-update',
          '--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns',
          '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost']})
  try{for(const dir of process.argv.slice(2))await exercise(browser,dir)}
  finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1})

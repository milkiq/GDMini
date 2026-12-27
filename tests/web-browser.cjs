const assert=require('node:assert/strict')
const {basename,resolve}=require('node:path')
const {pathToFileURL}=require('node:url')
const {chromium}=require(process.env.PW_CORE||'../compat/node_modules/playwright-core')

async function exercise(browser,work){
  const page=await browser.newPage({viewport:{width:320,height:180}})
  const output=[],errors=[]
  page.on('console',m=>{if(['log','error','warning'].includes(m.type()))output.push(m.text())})
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(8500)
  async function waitFor(word){
    if(!output.includes(word))await page.waitForEvent('console',m=>m.text()===word)
  }
  try{
    await page.goto(pathToFileURL(resolve(work,'payload/index.html')).href)
    await waitFor('START')
    await page.keyboard.down('d')
    await waitFor('KEY_DOWN')
    await page.keyboard.up('d')
    await waitFor('KEY_UP')
    await waitFor('HTTP_OK')
    if(process.argv[2]==='1')await waitFor('SOCKET_OK')
    assert.deepEqual(errors,[])
    assert.equal(output.filter(s=>s==='KEY_DOWN').length,1)
    console.log('PASS Chrome',browser.version(),basename(work),'actual browser transport and keyboard',output.filter(s=>s.endsWith('_OK')))
  }catch(error){
    console.error({work,output,errors,notice:await page.locator('pre').allTextContents()})
    throw error
  }finally{await page.close()}
}

async function main(){
  const browser=await chromium.launch({headless:true,
    executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args:['--disable-background-networking','--disable-sync']})
  try{for(const work of process.argv.slice(3))await exercise(browser,work)}
  finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})

// Load a generated module and its real Web Audio host without an HTTP server.
const {readFileSync}=require('node:fs')
const {resolve,dirname}=require('node:path')
const {pathToFileURL}=require('node:url')
const {buildSync}=require('esbuild')
const {chromium}=require(process.env.PW_CORE||'../compat/node_modules/playwright-core')

module.exports=async function render(entry,callback){
  const module=resolve(entry)
  const {audioAssets}=await import(pathToFileURL(module).href)
  const clips=Object.fromEntries(audioAssets.map(key=>[key,readFileSync(resolve(dirname(module),key)).toString('base64')]))
  const browser=await chromium.launch({headless:true,
    executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args:['--disable-background-networking','--disable-sync']})
  try{
    const page=await browser.newPage()
    for(const [globalName,source] of [['pkg',module],['host',resolve('hosts/audio-web.mjs')]]){
      const {outputFiles}=buildSync({entryPoints:[source],bundle:true,format:'iife',globalName,write:false})
      await page.addScriptTag({content:outputFiles[0].text})
    }
    return {version:browser.version(),results:await page.evaluate(callback,clips)}
  }finally{await browser.close()}
}

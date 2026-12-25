// Decode actual delivery bytes in Chromium. No HTTP server or audio output.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'

const cases=JSON.parse(readFileSync(process.argv[2],'utf8'))
const require=createRequire(resolve('compat/package.json'))
const {chromium}=require(process.env.PW_CORE||'playwright-core')
const browser=await chromium.launch({headless:true,
  executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--disable-background-networking']})
try{
  const page=await browser.newPage()
  async function decode(path,rate){
    const data=readFileSync(path).toString('base64')
    return page.evaluate(async({data,rate})=>{
      const context=new OfflineAudioContext(2,1,rate)
      const bytes=Uint8Array.from(atob(data),s=>s.charCodeAt(0))
      const audio=await context.decodeAudioData(bytes.buffer)
      return [audio.sampleRate,audio.numberOfChannels,audio.length]
    },{data,rate})
  }
  for(const row of cases){
    const before=await decode(row.input,row.rate)
    const after=await decode(row.output,row.output_rate)
    console.log(row.kind,before,after)
    assert.deepEqual(before.slice(0,2),[row.rate,row.channels])
    assert.deepEqual(after,[row.output_rate,row.channels,row.output_frames])
    if(row.kind==='AudioStreamMP3')assert.deepEqual(after,before)
    else assert.equal(before[2],row.frames)
  }
}finally{
  await browser.close()
}

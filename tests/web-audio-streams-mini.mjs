// Run a real, minified mini-game entry with the SDK's shared or private
// Web Audio context. No filesystem, decoder or audio fixture is required.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const [entry,target]=process.argv.slice(2)
const name={wechat:'wx',douyin:'tt',taptap:'tap'}[target]
const sources=[],gains=[],show=[],hide=[],frames=[]
const node=()=>({connect(){},disconnect(){this.disconnected=true}})
const ctx={
  currentTime:0,sampleRate:48000,destination:node(),
  createBuffer(channels,n,rate){
    const samples=Array.from({length:channels},()=>new Float32Array(n))
    return {samples,duration:n/rate,getChannelData:i=>samples[i]}
  },
  createGain(){const gain={...node(),gain:{}};gains.push(gain);return gain},
  createBufferSource(){return {...node(),playbackRate:{},
    start(when,offset){Object.assign(this,{when,offset});sources.push(this)},stop(){this.stopped=true}}}
}
const sdk={
  createCanvas:()=>({getContext:()=>({})}),
  getFileSystemManager(){throw Error('Generator-only playback must not initialize a filesystem')},
  getSystemInfoSync:()=>({windowWidth:160,windowHeight:96,pixelRatio:1}),
  [target==='douyin'?'getAudioContext':'createWebAudioContext']:()=>ctx,
  onShow:fn=>show.push(fn),onHide:fn=>hide.push(fn)
}
runInNewContext(readFileSync(entry,'utf8'),{[name]:sdk,requestAnimationFrame:fn=>frames.push(fn)})
await new Promise(resolve=>setImmediate(resolve))
assert.equal(frames.length,1)
assert.equal(sources.length,1)
const first=sources[0]
assert.deepEqual(first.buffer.samples.map(channel=>channel[0]),[.25,-.5])
assert.equal(first.buffer.samples[0].length,256)
assert.equal(first.playbackRate.value,.5)
assert.equal(first.when,130/24000)
assert.equal(gains[0].gain.value,1)
ctx.currentTime=first.when+32/24000
for(const fn of hide)fn()
assert.ok(first.stopped&&first.disconnected)
ctx.currentTime+=10
for(const fn of show)fn()
assert.equal(sources.length,2)
assert.ok(Math.abs(sources[1].offset-32/48000)<1e-8)
assert.equal(sources[1].buffer,first.buffer)
sources[1].onended()
for(const fn of hide)fn()
for(const fn of show)fn()
assert.equal(sources.length,2)
console.log('PASS',target,'actual game.js, PCM channels, batching, sample rate, hide/show cursor and cleanup')

import {webAudio} from './audio-web.mjs'

export function browserAudio(syncLoops=false,managed=false){
  const ctx=new AudioContext()
  const events=[]
  function listen(target,key,fn){
    target.addEventListener(key,fn)
    events.push(()=>target.removeEventListener(key,fn))
  }
  const audio=webAudio(ctx,async path=>{
    if(location.protocol==='file:')throw Error('External audio files require an HTTP(S) preview origin')
    const response=await fetch(path)
    if(!response.ok)throw Error('Audio load failed '+response.status+' '+path)
    return response.arrayBuffer()
  },()=>{
    for(const off of events)off()
    ctx.close()
  },false,syncLoops)
  const unlock=()=>{
    if((ctx.state==='suspended'||ctx.state==='interrupted')&&!document.hidden)ctx.resume().catch(()=>{})
  }
  const show=()=>{if(!document.hidden){unlock();audio.resume()}}
  for(const key of ['pointerdown','keydown','touchend'])listen(window,key,unlock)
  if(managed)return {...audio,resume:show}
  listen(document,'visibilitychange',()=>document.hidden?audio.suspend():show())
  listen(window,'pagehide',e=>e.persisted?audio.suspend():audio.dispose())
  listen(window,'pageshow',show)
  if(document.hidden)audio.suspend()
  return audio
}

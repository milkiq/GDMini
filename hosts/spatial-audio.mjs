import {browserAudio} from './audio-browser.mjs'
import {douyinAudio} from './audio-douyin.mjs'

// SoundPlayer returns a voice immediately and may stop or change its volume
// before a packaged clip finishes decoding. Share decoded buffers across voices.
export function spatialAudio(sdk){
  let backend,paused=false
  try{backend=sdk?douyinAudio(sdk):browserAudio()}
  catch(error){console.warn('Web Audio unavailable',error)}
  const voices=new Set(),ready=new Set(),failed=new Set()
  function audio(file,loop,pitch,gain,done){
    let source,inner
    const voice={
      stop(){
        if(!voices.delete(voice))return
        source?.stop()
        inner?.destroy()
      },
      volume(value){
        gain=value
        source?.mix(gain,0,pitch)
        if(inner)inner.volume=gain
      },
      pause(){inner?.pause()},
      resume(){inner?.play()}
    }
    voices.add(voice)
    function finish(){
      if(!voices.delete(voice))return
      inner?.destroy()
      done()
    }
    function fallback(error){
      if(!voices.has(voice))return
      // Some mini-game SDKs provide an independent native media decoder.
      if(sdk?.createInnerAudioContext){
        try{
          inner=sdk.createInnerAudioContext()
          inner.loop=loop
          inner.volume=gain
          if('playbackRate' in inner)inner.playbackRate=pitch
          inner.onEnded(finish)
          inner.onError(e=>{console.warn('Audio failed',file,e);finish()})
          inner.src=file
          if(!paused)inner.play()
          return
        }catch(e){error=e}
      }
      if(error)console.warn('Audio failed',file,error)
      finish()
    }
    function start(){
      ready.add(file)
      if(!voices.has(voice))return
      try{source=backend.play(file,{gain,pitch,offset:0,pan:0,loop},finish)}
      catch(error){Promise.resolve().then(()=>fallback(error))}
    }
    if(ready.has(file))start()
    else if(!backend||failed.has(file))Promise.resolve().then(()=>fallback())
    else backend.load(file).then(start,error=>{failed.add(file);fallback(error)})
    return voice
  }
  return {audio,
    async load(file,bytes,signal){
      if(!backend)return
      try{
        const buffer=bytes.byteLength===bytes.buffer.byteLength?bytes.buffer:bytes.slice().buffer
        await backend.load(file,file,buffer)
        if(!signal.aborted)ready.add(file)
      }catch(error){
        if(signal.aborted||!sdk?.createInnerAudioContext)throw error
        failed.add(file)
      }
    },
    release(file){
      ready.delete(file)
      failed.delete(file)
      backend?.release?.(file)
    },
    pause(value){
      if(paused===value)return
      paused=value
      if(value)backend?.suspend()
      else backend?.resume()
      for(const v of voices)value?v.pause():v.resume()
    },
    dispose(){
      for(const v of voices)v.stop()
      backend?.dispose()
    }}
}

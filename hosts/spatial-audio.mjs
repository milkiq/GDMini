import {browserAudio} from './audio-browser.mjs'
import {douyinAudio} from './audio-douyin.mjs'

// Asset loading is owned by spatialAssets / PackageManager. Playback must
// never turn a string received from game code into a new URL or SDK read.
export function spatialAudio(sdk,syncLoops=false){
  let backend,paused=false,disposed=false
  try{backend=sdk?douyinAudio(sdk,syncLoops,true):browserAudio(syncLoops,true)}
  catch(error){console.warn('Web Audio unavailable',error)}
  const native=new Set(),ready=new Set(),fallback=new Set()
  const mono=(gain,pan)=>gain*Math.hypot(1,pan)
  function nativeVoice(file,options,ended){
    const inner=sdk.createInnerAudioContext()
    let offset=options.offset,count=0
    const position=()=>native.has(voice)&&Number.isFinite(inner.currentTime)?inner.currentTime:offset
    function stop(){
      if(!native.has(voice))return
      offset=position()
      native.delete(voice)
      inner.destroy()
    }
    function finish(){
      if(!native.has(voice))return
      stop()
      ended()
    }
    function mix(gain,pan,pitch){
      if(!native.has(voice))return
      inner.volume=Math.min(1,Math.max(0,mono(gain,pan)))
      if('playbackRate' in inner)inner.playbackRate=pitch
    }
    const voice={stop,mix,position,loops:()=>count,pause:()=>inner.pause(),resume:()=>inner.play()}
    native.add(voice)
    try{
      inner.loop=options.loop&&!options.loopOffset
      if('startTime' in inner)inner.startTime=offset
      mix(options.gain,options.pan,options.pitch)
      inner.onEnded(()=>{
        if(!native.has(voice))return
        if(!options.loop){finish();return}
        count++
        offset=options.loopOffset||0
        inner.seek?.(offset)
        if(!paused)inner.play()
      })
      inner.onError(error=>{if(native.has(voice)){console.warn('Audio failed',file,error);finish()}})
      inner.src=file
      if(offset&&!('startTime' in inner))inner.seek?.(offset)
      if(!paused&&native.has(voice))inner.play()
    }catch(error){stop();throw error}
    return voice
  }
  function play(file,options,ended){
    if(disposed||!ready.has(file))throw Error('Audio is not mounted: '+file)
    if(backend&&!fallback.has(file)){
      try{return backend.play(file,options,ended)}
      catch(error){
        // Some SDKs can decode and play buffers but lack split/merge nodes.
        // Preserve distance, timing and pitch using an equal-power mono mix.
        if(options.spatial&&String(error.message).includes('channel routing')){
          const source=backend.play(file,{...options,spatial:false,gain:mono(options.gain,options.pan)},ended)
          return {...source,mix:(gain,pan,pitch)=>source.mix(mono(gain,pan),0,pitch)}
        }
        if(!sdk?.createInnerAudioContext)throw error
      }
    }
    return nativeVoice(file,options,ended)
  }
  async function load(file,bytes,signal){
    if(disposed||signal?.aborted||ready.has(file))return
    if(backend)try{
      const data=bytes&&(bytes.byteLength===bytes.buffer.byteLength?bytes.buffer:bytes.slice().buffer)
      await backend.load(file,file,data)
    }catch(error){
      if(signal?.aborted||disposed||!sdk?.createInnerAudioContext)throw error
      fallback.add(file)
    }
    if(!signal?.aborted&&!disposed)ready.add(file)
  }
  function pause(value){
    if(disposed||paused===value)return
    paused=value
    if(value)backend?.suspend()
    else backend?.resume()
    for(const voice of native)value?voice.pause():voice.resume()
  }
  function dispose(){
    if(disposed)return
    disposed=true
    for(const voice of native)voice.stop()
    ready.clear()
    fallback.clear()
    backend?.dispose()
  }
  return {
    audio:backend||sdk?.createInnerAudioContext?{...backend,play,dispose,
      async load(file){if(!ready.has(file))throw Error('Audio is not mounted: '+file)},
      suspend:()=>pause(true),resume:()=>pause(false)}:undefined,
    load,pause,dispose,
    unlock(){if(!disposed&&!paused)backend?.unlock?.()},
    release(file){
      ready.delete(file)
      fallback.delete(file)
      backend?.release?.(file)
    }
  }
}

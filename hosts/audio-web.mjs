import {pcmVoice} from './audio-pcm.mjs'
import {effectOutputs} from './audio-effects.mjs'

// Shared Web Audio subset. Never suspend or close the shared mini-game
// AudioContext. A hide must snapshot every voice at the same mixer time.
export function webAudio(ctx,read,cleanup,callbacks=false,syncLoops=false){
  if(!ctx?.createBufferSource||!ctx.createGain||(!ctx.decodeAudioData&&!ctx.createBuffer))
    throw Error('Audio requires Web Audio buffer sources, gain and either decoding or PCM buffers')
  const buffers=new Map(),loading=new Map(),waiting=new Set(),voices=new Set(),pending=new Map()
  const effects=typeof GDMINI_AUDIO_EFFECTS==='undefined'||GDMINI_AUDIO_EFFECTS?effectOutputs(ctx):null
  function output(node,options){
    // A source's distance/cone shelf precedes its shared bus effects. Keep
    // this filter per voice and update its parameters without reconnecting.
    if((typeof GDMINI_SPATIAL_AUDIO_3D==='undefined'||GDMINI_SPATIAL_AUDIO_3D)&&options.shelf&&ctx.createBiquadFilter){
      const filter=ctx.createBiquadFilter()
      filter.type='highshelf'
      node.connect(filter)
      let route
      try{
        if(effects&&options.route)route=effects(filter,options.route)
        else filter.connect(ctx.destination)
      }catch(error){filter.disconnect();throw error}
      return {
        refresh(){
          const {cutoff,db}=options.shelf
          filter.frequency.value=Math.max(1,Math.min((ctx.sampleRate||44100)*.499999,cutoff))
          // Godot uses the linear shelf coefficient as RBJ's A (sqrt gain).
          filter.gain.value=2*Math.max(-60,Math.min(20,db))
          route?.refresh()
        },
        release(){route?.release();filter.disconnect()}
      }
    }
    if(effects&&options.route)return effects(node,options.route)
    node.connect(ctx.destination)
  }
  let disposed=false,suspended=false,frozen=0,hiddenSeconds=0,pausedAt,decoding=0
  function schedule(node,launch){
    // Wait until this turn has prepared all the sources. Computing the shared
    // timestamp before building a large group can leave it in the past.
    if(!pending.size)Promise.resolve().then(()=>{
      if(!pending.size)return
      const at=ctx.currentTime+(pending.size>1 ? .02 : 0)
      for(const [source,start] of pending){
        pending.delete(source)
        start(at)
      }
    })
    pending.set(node,launch)
  }
  // Keep reads and decoder workspaces bounded even when boot requests the
  // entire soundtrack at once. Playing a cached sample never enters the queue.
  function pump(){
    while(!disposed&&decoding<3&&waiting.size){
      const job=waiting.values().next().value
      waiting.delete(job)
      decoding++
      Promise.resolve().then(()=>decode(job))
    }
  }
  async function decode(job){
    const {asset,source,verified}=job
    function current(){
      if(disposed)throw Error('Audio has been disposed')
      if(loading.get(asset)!==job)throw Error('Audio was released: '+asset)
    }
    try{
      current()
      if(!ctx.decodeAudioData)throw Error('Web Audio decoding unavailable')
      const bytes=typeof verified?.byteLength==='number'?verified:await read(typeof source==='string'?source:asset)
      current()
      const buffer=await new Promise((resolve,reject)=>{
        // Douyin documents a single-argument Promise API. Also accept Web
        // Audio implementations exposing the older callback overload.
        const promise=!callbacks&&ctx.decodeAudioData.length<=1
        const result=promise?ctx.decodeAudioData(bytes):
          ctx.decodeAudioData(bytes,resolve,reject)
        if(result?.then)result.then(resolve,reject)
        else if(promise)reject(Error('Unsupported audio decoder'))
      })
      current()
      if(!(buffer?.duration>0))throw Error('Empty audio buffer '+asset)
      buffers.set(asset,buffer)
      job.resolve()
    }catch(error){job.reject(error)}
    finally{
      if(loading.get(asset)===job)loading.delete(asset)
      decoding--
      pump()
    }
  }
  function load(asset,source,verified){
    if(disposed)return Promise.reject(Error('Audio has been disposed'))
    if(buffers.has(asset))return Promise.resolve()
    if(loading.has(asset))return loading.get(asset).promise
    const job={asset,source,verified}
    job.promise=new Promise((resolve,reject)=>{job.resolve=resolve;job.reject=reject})
    loading.set(asset,job)
    waiting.add(job)
    pump()
    return job.promise
  }
  function release(asset){
    const job=loading.get(asset)
    if(waiting.delete(job))job.reject(Error('Audio was released: '+asset))
    loading.delete(asset)
    buffers.delete(asset)
  }
  function play(asset,options,ended){
    if(disposed)throw Error('Audio has been disposed')
    const buffer=buffers.get(asset)
    if(!buffer)throw Error('Audio is not ready: '+asset)
    const {loop,spatial,loopOffset=0}=options
    if(loop&&!(loopOffset>=0&&loopOffset<buffer.duration))throw Error('Invalid audio loop offset')
    if(spatial&&(!ctx.createChannelMerger||(buffer.numberOfChannels>1&&!ctx.createChannelSplitter)))
      throw Error('Spatial audio requires Web Audio channel routing')
    let {offset,gain,pan,pitch}=options
    const grouped=options.synchronized||syncLoops&&loop&&!spatial
    let started=0,source=null,nodes=[],left,right,completed=0,route
    function loops(now=ctx.currentTime){
      if(!loop||!source)return completed
      const at=offset+Math.max(0,now-started)*pitch
      return completed+Math.max(0,Math.floor((at-loopOffset)/(buffer.duration-loopOffset)))
    }
    function position(now=ctx.currentTime){
      const elapsed=source?Math.max(0,now-started)*pitch:0
      const at=offset+elapsed
      return loop&&at>=buffer.duration?loopOffset+(at-loopOffset)%(buffer.duration-loopOffset):Math.min(at,buffer.duration)
    }
    function mix(g,p,rate){
      if(source&&rate!==1&&!source.playbackRate)throw Error('Web Audio playbackRate unavailable')
      if(source&&rate!==pitch){
        const now=ctx.currentTime
        completed=loops(now)
        offset=position(now);started=Math.max(started,now)
      }
      gain=g;pan=p;pitch=rate
      if(!source)return
      route?.refresh()
      if(source.playbackRate)source.playbackRate.value=pitch
      left.gain.value=spatial?gain*(1-pan):gain
      if(spatial)right.gain.value=gain*(1+pan)
    }
    function disconnect(stop,now){
      if(!source)return
      completed=loops(now)
      offset=position(now)
      source.onended=null
      if(!pending.delete(source)&&stop)source.stop()
      source=null
      route?.release()
      route=undefined
      for(const node of nodes)node.disconnect()
      nodes=[]
    }
    function stop(){voices.delete(voice);disconnect(true)}
    function pause(){
      if(pausedAt===undefined){
        pausedAt=ctx.currentTime
        Promise.resolve().then(()=>{pausedAt=undefined})
      }
      voices.delete(voice)
      disconnect(true,pausedAt)
      return offset
    }
    function start(){
      if(source||suspended||disposed)return
      try{
        if(!Number.isFinite(ctx.currentTime))throw Error('Web Audio clock unavailable')
        const node=ctx.createBufferSource()
        source=node;started=Infinity;nodes=[node]
        node.buffer=buffer
        node.loop=loop
        if(loop&&loopOffset){
          if(!('loopStart' in node))throw Error('Audio loopStart unavailable')
          node.loopStart=loopOffset
        }
        left=ctx.createGain();nodes.push(left)
        if(spatial){
          right=ctx.createGain()
          const merger=ctx.createChannelMerger(2)
          nodes.push(right,merger)
          if(buffer.numberOfChannels===1){node.connect(left);node.connect(right)}
          else{
            const input=ctx.createChannelSplitter(2)
            nodes.push(input)
            node.connect(input)
            input.connect(left,0,0);input.connect(right,1,0)
          }
          left.connect(merger,0,0);right.connect(merger,0,1)
          route=output(merger,options)
        }else{node.connect(left);route=output(left,options)}
        mix(gain,pan,pitch)
        node.onended=()=>{
          if(source!==node||disposed)return
          voices.delete(voice);disconnect(false);ended()
        }
        if(grouped)schedule(node,at=>{
          started=at
          try{node.start(at,offset)}
          catch(error){
            voices.delete(voice);disconnect(false);ended()
            console.warn('Scheduled audio start failed',error)
          }
        })
        else{started=ctx.currentTime;node.start(0,offset)}
      }catch(error){
        voices.delete(voice);disconnect(false);throw error
      }
    }
    const voice={start,pause:()=>disconnect(true,suspended?frozen:ctx.currentTime)}
    voices.add(voice)
    start()
    return {position,mix,stop,loops,pause:grouped?pause:undefined}
  }
  return {
    load,play,
    busRoutes:typeof GDMINI_AUDIO_BUS_DSP==='undefined'||GDMINI_AUDIO_BUS_DSP?effects?.sync:undefined,
    sampleRate:ctx.sampleRate||44100,
    outputLatency:()=>Math.max(0,(ctx.baseLatency||0)+(ctx.outputLatency||0)),
    stream:typeof GDMINI_AUDIO_GENERATOR==='undefined'||GDMINI_AUDIO_GENERATOR?options=>{
      if(disposed)throw Error('Audio has been disposed')
      return pcmVoice(ctx,options,voices,suspended,output)
    }:undefined,
    channels:typeof GDMINI_AUDIO_MIX==='undefined'||GDMINI_AUDIO_MIX?asset=>{
      const buffer=buffers.get(asset)
      if(!buffer?.getChannelData)throw Error('Decoded PCM unavailable: '+asset)
      const left=buffer.getChannelData(0)
      return {rate:buffer.sampleRate,left,right:buffer.numberOfChannels>1?buffer.getChannelData(1):left}
    }:undefined,
    audioTime:()=>(suspended?frozen:ctx.currentTime)-hiddenSeconds,
    // A playing voice retains its own buffer through completion or stop.
    release:typeof GDMINI_PACKAGES==='undefined'||GDMINI_PACKAGES?release:undefined,
    suspend(){
      if(suspended||disposed)return
      frozen=ctx.currentTime
      suspended=true
      if(typeof GDMINI_AUDIO_BUS_DSP==='undefined'||GDMINI_AUDIO_BUS_DSP)effects?.pause?.(true)
      for(const v of voices)v.pause()
    },
    resume(){
      if(!suspended||disposed)return
      hiddenSeconds+=ctx.currentTime-frozen
      suspended=false
      if(typeof GDMINI_AUDIO_BUS_DSP==='undefined'||GDMINI_AUDIO_BUS_DSP)effects?.pause?.(false)
      for(const v of voices)v.start()
    },
    dispose(){
      if(disposed)return
      disposed=true
      for(const v of voices)v.dispose?v.dispose():v.pause()
      if(typeof GDMINI_AUDIO_BUS_DSP==='undefined'||GDMINI_AUDIO_BUS_DSP)effects?.sync?.([])
      for(const job of loading.values())job.reject(Error('Audio has been disposed'))
      voices.clear();buffers.clear();waiting.clear();loading.clear()
      cleanup()
    }
  }
}

// Shared Web Audio subset. Never suspend or close the shared mini-game
// AudioContext. A hide must snapshot every voice at the same mixer time.
export function webAudio(ctx,read,cleanup,callbacks=false,syncLoops=false){
  if(!ctx?.createBufferSource||!ctx.createGain||!ctx.decodeAudioData)
    throw Error('Audio requires Web Audio buffer sources, decoding and gain')
  const buffers=new Map(),loading=new Map(),waiting=new Set(),voices=new Set(),pending=new Map()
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
    const grouped=syncLoops&&loop&&!spatial
    let started=0,source=null,nodes=[],left,right
    function position(now=ctx.currentTime){
      const elapsed=source?Math.max(0,now-started)*pitch:0
      const at=offset+elapsed
      return loop&&at>=buffer.duration?loopOffset+(at-loopOffset)%(buffer.duration-loopOffset):Math.min(at,buffer.duration)
    }
    function mix(g,p,rate){
      if(source&&rate!==1&&!source.playbackRate)throw Error('Web Audio playbackRate unavailable')
      if(source&&rate!==pitch){
        const now=ctx.currentTime
        offset=position(now);started=Math.max(started,now)
      }
      gain=g;pan=p;pitch=rate
      if(!source)return
      if(source.playbackRate)source.playbackRate.value=pitch
      left.gain.value=spatial?gain*(1-pan):gain
      if(spatial)right.gain.value=gain*(1+pan)
    }
    function disconnect(stop,now){
      if(!source)return
      offset=position(now)
      source.onended=null
      if(!pending.delete(source)&&stop)source.stop()
      source=null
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
          const output=ctx.createChannelMerger(2)
          nodes.push(right,output)
          if(buffer.numberOfChannels===1){node.connect(left);node.connect(right)}
          else{
            const input=ctx.createChannelSplitter(2)
            nodes.push(input)
            node.connect(input)
            input.connect(left,0,0);input.connect(right,1,0)
          }
          left.connect(output,0,0);right.connect(output,0,1)
          output.connect(ctx.destination)
        }else{node.connect(left);left.connect(ctx.destination)}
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
    return {position,mix,stop,pause:grouped?pause:undefined}
  }
  return {
    load,play,
    audioTime:()=>(suspended?frozen:ctx.currentTime)-hiddenSeconds,
    // A playing voice retains its own buffer through completion or stop.
    release:typeof GDMINI_PACKAGES==='undefined'||GDMINI_PACKAGES?release:undefined,
    suspend(){
      if(suspended||disposed)return
      frozen=ctx.currentTime
      suspended=true
      for(const v of voices)v.pause()
    },
    resume(){
      if(!suspended||disposed)return
      hiddenSeconds+=ctx.currentTime-frozen
      suspended=false
      for(const v of voices)v.start()
    },
    dispose(){
      if(disposed)return
      disposed=true
      for(const v of voices)v.pause()
      for(const job of loading.values())job.reject(Error('Audio has been disposed'))
      voices.clear();buffers.clear();waiting.clear();loading.clear()
      cleanup()
    }
  }
}

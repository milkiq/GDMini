// Shared Web Audio subset. Never suspend or close the shared mini-game
// AudioContext. Snapshot each voice independently when the page is hidden.
export function webAudio(ctx,read,cleanup,callbacks=false){
  if(!ctx?.createBufferSource||!ctx.createGain||!ctx.decodeAudioData)
    throw Error('Audio requires Web Audio buffer sources, decoding and gain')
  const buffers=new Map(),loading=new Map(),voices=new Set()
  let disposed=false,suspended=false,frozen=0,hiddenSeconds=0
  function load(asset,source,verified){
    if(disposed)return Promise.reject(Error('Audio has been disposed'))
    if(buffers.has(asset))return Promise.resolve()
    if(!loading.has(asset)){
      const pending=Promise.resolve().then(()=>typeof verified?.byteLength==='number'?verified:
        read(typeof source==='string'?source:asset)).then(bytes=>new Promise((resolve,reject)=>{
        // Douyin documents a single-argument Promise API. Also accept Web
        // Audio implementations exposing the older callback overload.
        const promise=!callbacks&&ctx.decodeAudioData.length<=1
        const result=promise?ctx.decodeAudioData(bytes):
          ctx.decodeAudioData(bytes,resolve,reject)
        if(result?.then)result.then(resolve,reject)
        else if(promise)reject(Error('Unsupported audio decoder'))
      })).then(buffer=>{
        if(disposed)throw Error('Audio has been disposed')
        if(loading.get(asset)!==pending)throw Error('Audio was released: '+asset)
        if(!(buffer?.duration>0))throw Error('Empty audio buffer '+asset)
        buffers.set(asset,buffer)
      })
      const clear=()=>{if(loading.get(asset)===pending)loading.delete(asset)}
      pending.then(clear,clear)
      loading.set(asset,pending)
    }
    return loading.get(asset)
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
    let started=0,source=null,nodes=[],left,right
    function position(){
      const elapsed=source?(ctx.currentTime-started)*pitch:0
      const at=offset+elapsed
      return loop&&at>=buffer.duration?loopOffset+(at-loopOffset)%(buffer.duration-loopOffset):Math.min(at,buffer.duration)
    }
    function mix(g,p,rate){
      if(source&&rate!==1&&!source.playbackRate)throw Error('Web Audio playbackRate unavailable')
      if(source&&rate!==pitch){offset=position();started=ctx.currentTime}
      gain=g;pan=p;pitch=rate
      if(!source)return
      if(source.playbackRate)source.playbackRate.value=pitch
      left.gain.value=spatial?gain*(1-pan):gain
      if(spatial)right.gain.value=gain*(1+pan)
    }
    function disconnect(stop){
      if(!source)return
      offset=position()
      source.onended=null
      if(stop)source.stop()
      source=null
      for(const node of nodes)node.disconnect()
      nodes=[]
    }
    function stop(){voices.delete(voice);disconnect(true)}
    function start(){
      if(source||suspended||disposed)return
      try{
        if(!Number.isFinite(ctx.currentTime))throw Error('Web Audio clock unavailable')
        const node=ctx.createBufferSource()
        source=node;started=ctx.currentTime;nodes=[node]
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
        node.start(0,offset)
      }catch(error){
        voices.delete(voice);disconnect(false);throw error
      }
    }
    const voice={start,pause:()=>disconnect(true)}
    voices.add(voice)
    start()
    return {position,mix,stop}
  }
  return {
    load,play,
    audioTime:()=>(suspended?frozen:ctx.currentTime)-hiddenSeconds,
    // A playing voice retains its own buffer through completion or stop.
    release:typeof GDMINI_PACKAGES==='undefined'||GDMINI_PACKAGES?
      asset=>{loading.delete(asset);buffers.delete(asset)}:undefined,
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
      voices.clear();buffers.clear();loading.clear()
      cleanup()
    }
  }
}

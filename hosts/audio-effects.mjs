// Linear stages share one graph across voices that have the same bus route.
// The service preserves route identity on volume-only edits, so filters keep
// their delay state while a slider is moving.
export function effectOutputs(ctx){
  const graphs=new Map()
  let pinned=new Set(),suspended=false
  function build(stages){
    const nodes=[],cleanup=[],changes=[]
    const keep=node=>{nodes.push(node);return node}
    const gain=value=>{
      const node=keep(ctx.createGain())
      node.gain.value=value
      return node
    }
    const input=gain(1)
    let last=input,destination=ctx.destination
    const append=node=>{last.connect(node);last=node}
    const detach=()=>{for(const close of cleanup)close();for(const node of nodes)node.disconnect()}
    const refresh=()=>{for(const update of changes)update()}
    try{
      // Mono sources are upmixed before a stereo bus effect.
      input.channelCount=2
      input.channelCountMode='explicit'
      for(const stage of stages){
        if(typeof GDMINI_AUDIO_BUS_DSP==='undefined'||GDMINI_AUDIO_BUS_DSP){
          if(stage.kind==='send'){
            destination=graphs.get(stage.target)?.input
            if(!destination)throw Error('Audio bus parent route is missing')
            continue
          }
          if(stage.kind==='level'){
            const volume=gain(stage.gain)
            changes.push(()=>{volume.gain.value=stage.gain})
            append(volume)
            continue
          }
        }
        if((typeof GDMINI_AUDIO_REVERB==='undefined'||GDMINI_AUDIO_REVERB)&&stage.kind==='reverb'){
          if(!ctx.createConvolver||!ctx.createBuffer)throw Error('AudioEffectReverb requires a Web Audio convolver and PCM buffers')
          const rate=ctx.sampleRate||44100,frames=Math.ceil(rate*4)
          const response=ctx.createBuffer(2,frames,rate),convolver=keep(ctx.createConvolver())
          for(let ch=0;ch<2;ch++){
            const data=response.getChannelData?.(ch)??new Float32Array(frames)
            stage.impulse(rate,ch,data)
            if(!response.getChannelData){
              if(!response.copyToChannel)throw Error('AudioEffectReverb requires writable PCM channels')
              response.copyToChannel(data,ch)
            }
          }
          convolver.normalize=false
          convolver.buffer=response
          const dry=gain(stage.dry),wet=gain(stage.wet),sum=gain(1)
          last.connect(dry);dry.connect(sum)
          last.connect(convolver);convolver.connect(wet);wet.connect(sum)
          changes.push(()=>{dry.gain.value=stage.dry;wet.gain.value=stage.wet})
          last=sum
          continue
        }
        if((typeof GDMINI_AUDIO_TAPS==='undefined'||GDMINI_AUDIO_TAPS)&&
           (stage.kind==='capture'||stage.kind==='spectrum')){
          // A side branch observes PCM without delaying the audible path.
          // Keep its output silent even on SDKs which reuse output buffers.
          if(ctx.createScriptProcessor){
            const tap=keep(ctx.createScriptProcessor(512,2,2))
            tap.onaudioprocess=({inputBuffer,outputBuffer})=>{
              outputBuffer.getChannelData(0).fill(0)
              outputBuffer.getChannelData(1).fill(0)
              if(!suspended)stage.feed(inputBuffer.getChannelData(0),inputBuffer.getChannelData(1))
            }
            cleanup.push(()=>{tap.onaudioprocess=null})
            last.connect(tap)
            tap.connect(ctx.destination)
          }else if((typeof GDMINI_AUDIO_SPECTRUM==='undefined'||GDMINI_AUDIO_SPECTRUM)&&
                   stage.kind==='spectrum'&&ctx.createAnalyser&&ctx.createChannelSplitter){
            const split=keep(ctx.createChannelSplitter(2))
            last.connect(split)
            const meters=[0,1].map(ch=>{
              const meter=keep(ctx.createAnalyser())
              if(!meter.getFloatTimeDomainData)throw Error('AudioEffectSpectrumAnalyzer requires float PCM access')
              meter.fftSize=stage.window
              split.connect(meter,ch,0)
              return meter
            })
            const left=new Float32Array(stage.window),right=new Float32Array(stage.window)
            let prior
            const read=()=>{
              if(suspended||prior===ctx.currentTime)return
              prior=ctx.currentTime
              meters[0].getFloatTimeDomainData(left)
              meters[1].getFloatTimeDomainData(right)
              stage.feed(left,right)
            }
            stage.read=read
            cleanup.push(()=>{if(stage.read===read)stage.read=undefined})
          }else throw Error('Audio effect '+stage.kind+' requires Web Audio PCM access')
          continue
        }
        if(stage.kind==='pan'){
          if(!ctx.createChannelMerger||!ctx.createChannelSplitter)
            throw Error('AudioEffectPanner requires stereo channel routing')
          const split=keep(ctx.createChannelSplitter(2)),join=keep(ctx.createChannelMerger(2))
          last.connect(split)
          const send=(from,to,amount)=>{
            if(amount===0)return
            const path=gain(amount)
            split.connect(path,from,0)
            path.connect(join,0,to)
          }
          const p=stage.pan
          send(0,0,1-Math.max(p,0));send(0,1,Math.max(p,0))
          send(1,1,1+Math.min(p,0));send(1,0,Math.max(-p,0))
          last=join
          continue
        }
        const {kind,stages:count}=stage
        const hz=ctx.sampleRate||44100,cutoff=Math.min(hz*.499999,stage.cutoff)
        const resonance=(stage.q>0?stage.q:.0001)*(kind==='bandpass'?2:1)
        const q=resonance>1?resonance**(1/count):resonance
        const g=Math.max(.001,stage.gain)**(count>1?1/(count+1):1)
        for(let i=0;i<count;i++){
          if(ctx.createIIRFilter){
            const [b,a]=coefficients(kind,cutoff/hz,q,g)
            append(keep(ctx.createIIRFilter(b,a)))
          }else if(ctx.createBiquadFilter){
            const filter=keep(ctx.createBiquadFilter())
            filter.type=kind
            filter.frequency.value=cutoff
            // Only Web Audio low/high pass Q uses decibels.
            filter.Q.value=kind==='lowpass'||kind==='highpass'?20*Math.log10(q):q
            filter.gain.value=40*Math.log10(g)
            append(filter)
            if(kind==='bandpass')append(gain(Math.sqrt(q+1)))
          }else throw Error('AudioEffectFilter requires IIR or biquad Web Audio filters')
        }
      }
      last.connect(destination)
    }catch(error){detach();throw error}
    const graph={input,users:0,detach,refresh}
    graphs.set(stages,graph)
    return graph
  }
  function drop(stages,graph){
    if(!--graph.users){
      graph.detach()
      graphs.delete(stages)
    }
  }
  const connect=(node,route)=>{
    let previous,graph,connected=false
    function release(){
      if(graph)drop(previous,graph)
      graph=undefined
      previous=undefined
    }
    function refresh(){
      const stages=route()
      if(connected&&previous===stages)return
      const next=stages?.length?(graphs.get(stages)??build(stages)):undefined
      if(connected){node.disconnect();release()}
      node.connect(next?.input??ctx.destination)
      if(next)next.users++
      previous=stages
      graph=next
      connected=true
    }
    refresh()
    return {refresh,release}
  }
  if(typeof GDMINI_AUDIO_BUS_DSP==='undefined'||GDMINI_AUDIO_BUS_DSP){
    // The server supplies buses in parent-first order. Pin a shared graph
    // across pauses and the last source ending, until the layout changes.
    connect.sync=routes=>{
      const next=new Set()
      try{
        for(const route of routes){
          const graph=graphs.get(route)??build(route)
          if(!pinned.has(route))graph.users++
          next.add(route)
          graph.refresh()
        }
      }catch(error){
        for(const route of next)if(!pinned.has(route))drop(route,graphs.get(route))
        throw error
      }
      for(const route of pinned)if(!next.has(route))drop(route,graphs.get(route))
      pinned=next
    }
    connect.pause=value=>{suspended=value}
  }
  return connect
}

// RBJ biquads with the engine's resonance, shelving and stage normalization.
// Keep the coefficients in double precision until Web Audio consumes them.
function coefficients(kind,frequency,q,gain){
  const w=2*Math.PI*frequency,c=Math.cos(w),s=Math.sin(w),alpha=s/(2*q)
  const a=[1+alpha,-2*c,1-alpha]
  if(kind==='lowpass')return [[(1-c)/2,1-c,(1-c)/2],a]
  if(kind==='highpass')return [[(1+c)/2,-1-c,(1+c)/2],a]
  if(kind==='notch')return [[1,-2*c,1],a]
  if(kind==='bandpass'){
    const scale=alpha*Math.sqrt(q+1)
    return [[scale,0,-scale],a]
  }
  const sign=kind==='lowshelf'?1:-1
  const sum=gain+1,diff=gain-1,damping=s*Math.sqrt(gain/q)
  const b=sum-sign*diff*c,d=sum+sign*diff*c
  return [
    [gain*(b+damping),2*gain*(sign*diff-sum*c),gain*(b-damping)],
    [d+damping,-2*(sign*diff+sum*c),d-damping]
  ]
}

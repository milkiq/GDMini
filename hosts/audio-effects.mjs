// Linear stages share one graph across voices that have the same bus route.
// The service preserves route identity on volume-only edits, so filters keep
// their delay state while a slider is moving.
export function effectOutputs(ctx){
  const graphs=new Map()
  function build(stages){
    const nodes=[]
    const keep=node=>{nodes.push(node);return node}
    const gain=value=>{
      const node=keep(ctx.createGain())
      node.gain.value=value
      return node
    }
    const input=gain(1)
    let last=input
    const append=node=>{last.connect(node);last=node}
    const detach=()=>{for(const node of nodes)node.disconnect()}
    try{
      // Mono sources are upmixed before a stereo bus effect.
      input.channelCount=2
      input.channelCountMode='explicit'
      for(const stage of stages){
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
      last.connect(ctx.destination)
    }catch(error){detach();throw error}
    const graph={input,users:0,detach}
    graphs.set(stages,graph)
    return graph
  }
  return (node,route)=>{
    let previous,graph,connected=false
    function release(){
      if(graph&&!--graph.users){
        graph.detach()
        graphs.delete(previous)
      }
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

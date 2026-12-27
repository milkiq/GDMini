// A generator owns one output graph and a short queue of immutable PCM
// blocks. No worklet URL, SharedArrayBuffer or timer is needed on mini SDKs.
export function pcmVoice(ctx,options,voices,hidden,output){
  if(!ctx.createBuffer||!Number.isFinite(ctx.currentTime))
    throw Error('Buffered PCM requires createBuffer and a Web Audio clock')
  const spatial=options.spatial
  if(spatial&&(!ctx.createChannelMerger||!ctx.createChannelSplitter))
    throw Error('Spatial audio requires Web Audio channel routing')
  const left=ctx.createGain(),nodes=[left],queue=new Set()
  let right,input=left,route
  if(spatial){
    right=ctx.createGain()
    input=ctx.createChannelSplitter(2)
    const merger=ctx.createChannelMerger(2)
    nodes.push(input,right,merger)
    input.connect(left,0,0);input.connect(right,1,0)
    left.connect(merger,0,0);right.connect(merger,0,1)
    route=output(merger,options)
  }else route=output(left,options)
  let paused=false,closed=false,running=!hidden,origin=ctx.currentTime,offset=0,pitch=options.pitch
  function position(){
    return offset+(running?Math.max(0,ctx.currentTime-origin)*pitch:0)
  }
  function detach(block){
    const source=block.source
    if(!source)return
    block.source=null
    source.onended=null
    source.stop()
    source.disconnect()
  }
  function schedule(block){
    if(!running)return
    const {at,buffer,scale}=block
    const skipped=Math.max(0,offset-at)*scale
    if(skipped>=buffer.duration){queue.delete(block);return}
    const source=ctx.createBufferSource()
    source.buffer=buffer
    const rate=pitch*scale
    if(source.playbackRate)source.playbackRate.value=rate
    else if(rate!==1)throw Error('Web Audio playbackRate unavailable')
    source.connect(input)
    source.onended=()=>{
      if(block.source!==source)return
      block.source=null
      source.disconnect()
      queue.delete(block)
    }
    // Both the start time and offset are derived from one clock snapshot.
    // Rounding each chunk to currentTime introduces gaps on long frames.
    try{source.start(origin+Math.max(0,at-offset)/pitch,skipped)}
    catch(error){source.disconnect();queue.delete(block);throw error}
    block.source=source
  }
  function change(rate=pitch){
    const next=!closed&&!hidden&&!paused
    if(next===running&&rate===pitch)return
    const now=ctx.currentTime
    if(running)offset+=Math.max(0,now-origin)*pitch
    running=next
    origin=now
    pitch=rate
    for(const block of queue){
      detach(block)
      if(next)schedule(block)
    }
  }
  function stop(){
    if(closed)return
    closed=true
    change()
    voices.delete(lifecycle)
    queue.clear()
    route?.release()
    for(const node of nodes)node.disconnect()
  }
  const lifecycle={
    start(){hidden=false;change()},
    pause(){hidden=true;change()},
    dispose:stop
  }
  function mix(gain,pan,rate){
    route?.refresh()
    left.gain.value=spatial?gain*(1-pan):gain
    if(spatial)right.gain.value=gain*(1+pan)
    change(rate)
  }
  mix(options.gain,options.pan,pitch)
  voices.add(lifecycle)
  return {
    position,mix,stop,
    setPaused(value){paused=value;change()},
    enqueue(at,rate,l,r){
      if(closed||!l.length)return
      // Some SDKs only support the device rate. Scaling playbackRate
      // keeps even very low-rate generated streams on the same timeline.
      const hz=ctx.sampleRate||44100
      const buffer=ctx.createBuffer(2,l.length,hz)
      if(buffer.copyToChannel){buffer.copyToChannel(l,0);buffer.copyToChannel(r,1)}
      else{
        buffer.getChannelData(0).set(l)
        buffer.getChannelData(1).set(r)
      }
      const block={at,buffer,scale:rate/hz}
      queue.add(block)
      schedule(block)
    }
  }
}

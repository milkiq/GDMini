// Each PeerConnection belongs to one game. Only SDP, ICE, state and data
// messages cross this port. No media tracks, device access or signaling
// service is requested by the host.
function dataLink(channel,links){
  let receive,closed,ended=false
  const close=()=>{
    if(ended)return
    ended=true
    links.delete(close)
    channel.onmessage=channel.onclose=channel.onerror=null
    try{channel.close()}catch{}
    const done=closed
    closed=receive=undefined
    done?.()
  }
  links.add(close)
  channel.binaryType='arraybuffer'
  channel.onclose=channel.onerror=close
  channel.onmessage=event=>{
    if(ended||!receive)return
    const data=event.data
    if(typeof data==='string')receive(data)
    else if(data instanceof ArrayBuffer)receive(new Uint8Array(data))
    else if(ArrayBuffer.isView(data))receive(new Uint8Array(data.buffer,data.byteOffset,data.byteLength))
  }
  return {
    label:channel.label,protocol:channel.protocol,ordered:channel.ordered,negotiated:channel.negotiated,
    maxPacketLifeTime:channel.maxPacketLifeTime??channel.maxRetransmitTime??65535,
    maxRetransmits:channel.maxRetransmits??65535,
    get id(){return channel.id??65535},
    get state(){
      if(ended)return 3
      switch(channel.readyState){case 'connecting':return 0;case 'open':return 1;case 'closing':return 2}
      return 3
    },
    get buffered(){return ended?0:channel.bufferedAmount??0},
    listen(onMessage,onClose){
      if(ended){onClose();return}
      receive=onMessage
      closed=onClose
    },
    send(value){
      if(ended||channel.readyState!=='open')return false
      try{channel.send(value);return true}catch{return false}
    },close
  }
}

export function rtcPort(sdk,pending){
  const Peer=sdk?sdk.RTCPeerConnection:typeof RTCPeerConnection==='function'?RTCPeerConnection:null
  if(typeof Peer!=='function')return
  return (config,events)=>{
    const pc=new Peer(config),links=new Set(),candidates=[]
    const finish=failed=>{
      if(!events)return
      const sink=events
      events=null
      pending.delete(close)
      candidates.length=0
      pc.ondatachannel=pc.onicecandidate=pc.onconnectionstatechange=pc.oniceconnectionstatechange=null
      for(const stop of links)stop()
      try{pc.close()}catch{}
      sink.closed(failed)
    }
    const close=()=>finish(false),fail=()=>finish(true)
    const state=()=>{
      if(!events)return 5
      switch(pc.connectionState??pc.iceConnectionState){
        case 'new':return 0
        case 'checking':case 'connecting':return 1
        case 'connected':case 'completed':return 2
        case 'disconnected':return 3
        case 'failed':return 4
        default:return 5
      }
    }
    const change=()=>{const n=state();if(n===4||n===5)finish(n===4)}
    if(pc.connectionState!==undefined)pc.onconnectionstatechange=change
    else pc.oniceconnectionstatechange=change
    pc.onicecandidate=e=>{
      const c=e.candidate
      if(c?.candidate)events?.candidate(c.sdpMid??'',c.sdpMLineIndex??0,c.candidate)
    }
    pc.ondatachannel=e=>{
      if(events)events.channel(dataLink(e.channel,links))
      else e.channel.close()
    }
    const session=description=>events?.session(description.type,description.sdp)
    const add=c=>Promise.resolve(pc.addIceCandidate(c)).catch(fail)
    pending.add(close)
    return {
      get state(){return state()},
      get gathering(){return pc.iceGatheringState==='complete'?2:pc.iceGatheringState==='gathering'?1:0},
      get signaling(){
        const n=['stable','have-local-offer','have-remote-offer','have-local-pranswer','have-remote-pranswer','closed'].indexOf(pc.signalingState)
        return n<0?0:n
      },
      channel(label,options){
        if(!events)return null
        try{return dataLink(pc.createDataChannel(label,options),links)}catch{return null}
      },
      offer(){pc.createOffer().then(session).catch(fail)},
      local(type,sdp){pc.setLocalDescription({type,sdp}).catch(fail)},
      remote(type,sdp){
        pc.setRemoteDescription({type,sdp}).then(()=>{
          if(!events)return
          for(const c of candidates.splice(0))add(c)
          if(type==='offer')return pc.createAnswer().then(session)
        }).catch(fail)
      },
      candidate(media,index,candidate){
        const c={sdpMid:media||null,sdpMLineIndex:index,candidate}
        if(pc.remoteDescription)add(c)
        else if(candidates.length<256)candidates.push(c)
        else fail()
      },close
    }
  }
}

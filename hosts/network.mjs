// All transports use the host's ordinary permissions, CORS and domain lists.
// Game code sees data, status and signal arguments, never host task objects.
import {utf8Bytes} from '../dist/bytes.js'
import {rtcPort} from './webrtc.mjs'

function requestPort(sdk,pending){
  return (info,complete,progress)=>{
    let settled=false,abort,timer
    const cancel=()=>{
      if(settled)return
      settled=true
      pending.delete(cancel)
      if(timer!==undefined)clearTimeout(timer)
      abort?.()
    }
    const done=(result,status=0,headers=[],data=new Uint8Array())=>{
      if(settled)return
      if(!result&&info.limit>=0&&data.byteLength>info.limit)result=7
      if(!result)abort=undefined
      cancel()
      complete({result,status,headers,data:result?new Uint8Array():data})
    }
    pending.add(cancel)
    if(info.timeoutMs>0)timer=setTimeout(()=>done(13),info.timeoutMs)
    try{
      if(sdk){
        const header=Object.create(null)
        for(const [name,value] of info.headers)header[name]=header[name]?header[name]+', '+value:value
        const task=sdk.request({url:info.url,method:info.method,header,
          ...(info.data.length?{data:info.data.slice().buffer}:{}),
          ...(info.timeoutMs>0?{timeout:info.timeoutMs}:{}),
          responseType:'arraybuffer',dataType:'text',
          success:res=>{
            if(settled)return
            const headers=Object.entries(res.header??res.headers??{}).map(([k,v])=>k+': '+v)
            const data=typeof res.data==='string'?Uint8Array.from(utf8Bytes(res.data)):
              ArrayBuffer.isView(res.data)?new Uint8Array(res.data.buffer,res.data.byteOffset,res.data.byteLength):
              new Uint8Array(res.data??0)
            done(0,res.statusCode??0,headers,data)
          },
          fail:error=>done(/timeout|time out/i.test(error?.errMsg??'')?13:4)})
        abort=()=>task?.abort?.()
      }else{
        const controller=typeof AbortController==='function'?new AbortController():null
        abort=()=>controller?.abort()
        const receive=async()=>{
          const response=await fetch(info.url,{method:info.method,headers:info.headers,
            body:info.data.length?info.data:undefined,signal:controller?.signal,
            redirect:info.followRedirects?'follow':'manual'})
          if(settled)return
          const headers=[]
          response.headers.forEach((value,key)=>headers.push(key+': '+value))
          const status=response.status
          if(!info.followRedirects&&(response.type==='opaqueredirect'||status>=300&&status<400)){
            done(12,status,headers);return
          }
          if(!response.body?.getReader){
            done(0,status,headers,new Uint8Array(await response.arrayBuffer()));return
          }
          const reader=response.body.getReader(),parts=[]
          abort=()=>{controller?.abort();reader.cancel().catch(()=>{})}
          let total=0
          while(!settled){
            const chunk=await reader.read()
            if(settled)return
            if(chunk.done)break
            total+=chunk.value.byteLength
            progress(total)
            if(info.limit>=0&&total>info.limit){done(7,status,headers);return}
            parts.push(chunk.value)
          }
          const data=new Uint8Array(total)
          let pos=0
          for(const chunk of parts){data.set(chunk,pos);pos+=chunk.byteLength}
          done(0,status,headers,data)
        }
        receive().catch(()=>done(4))
      }
    }catch(error){cancel();throw error}
    return cancel
  }
}

function socketPort(sdk,pending){
  return (url,protocols,events)=>{
    let closed=false,closing=false,socket
    const open=e=>{
      if(!closed&&!closing)events.open(sdk?e?.protocol??e?.header?.['Sec-WebSocket-Protocol']??'':socket.protocol)
    }
    const ended=e=>finish(e?.code??1006,e?.reason??'')
    const finish=(code,reason)=>{
      if(closed)return
      closed=true
      pending.delete(cancel)
      const sink=events
      events=null
      if(socket){
        if(sdk){
          try{
            socket.offOpen?.(open)
            socket.offMessage?.(message)
            socket.offError?.(fail)
            socket.offClose?.(ended)
          }catch{}
        }else socket.onopen=socket.onmessage=socket.onerror=socket.onclose=null
      }
      sink.close(code,reason)
    }
    const close=(code,reason)=>{
      if(closed||closing)return
      closing=true
      try{
        if(sdk)socket.close({code,reason,fail:()=>finish(1006,'')})
        else socket.close(code,reason)
      }catch{
        try{if(sdk)socket.close({code:1000});else socket.close()}catch{}
        finish(1006,'')
      }
    }
    const cancel=()=>{try{close(1000,'')}finally{finish(1000,'')}}
    const fail=()=>{
      if(closed)return
      finish(1006,'')
      if(socket&&!closing){
        try{if(sdk)socket.close({code:1000});else socket.close()}catch{}
      }
    }
    const message=e=>{
      if(closed)return
      const v=e.data
      if(typeof v==='string')events.message(v)
      else if(ArrayBuffer.isView(v))events.message(new Uint8Array(v.buffer,v.byteOffset,v.byteLength))
      else if(v instanceof ArrayBuffer)events.message(new Uint8Array(v))
      else fail()
    }
    if(sdk){
      // A per-task listener is required. Global socket events cannot be
      // shared safely by independent WebSocketPeer instances.
      socket=sdk.connectSocket({url,protocols,fail,complete:()=>{}})
      if(!socket?.onOpen||!socket.onClose||!socket.onError||!socket.onMessage){
        socket?.close?.({code:1000})
        throw Error('SocketTask events unavailable')
      }
      if(closed){try{socket.close({code:1000})}catch{}}
      else try{
        socket.onOpen(open)
        socket.onMessage(message)
        socket.onError(fail)
        socket.onClose(ended)
      }catch(error){fail();throw error}
    }else{
      socket=new WebSocket(url,protocols)
      socket.binaryType='arraybuffer'
      socket.onopen=open
      socket.onmessage=message
      socket.onerror=fail
      socket.onclose=ended
    }
    if(!closed)pending.add(cancel)
    return {
      buffered:()=>socket.bufferedAmount??0,
      send:data=>{
        if(closed||closing)return false
        try{
          if(sdk)socket.send({data:typeof data==='string'?data:data.slice().buffer,fail})
          else socket.send(data)
        }catch{fail()}
        return !closed
      },close,abort:cancel
    }
  }
}

export function networkPort(sdk){
  const pending=new Set(),port={dispose(){
    for(const cancel of [...pending])cancel()
  }}
  if((typeof GDMINI_HTTP==='undefined'||GDMINI_HTTP)&&(sdk?typeof sdk.request==='function':typeof fetch==='function'))
    port.request=requestPort(sdk,pending)
  if((typeof GDMINI_WEBSOCKET==='undefined'||GDMINI_WEBSOCKET)&&(sdk?typeof sdk.connectSocket==='function':typeof WebSocket==='function'))
    port.connect=socketPort(sdk,pending)
  if(typeof GDMINI_WEBRTC==='undefined'||GDMINI_WEBRTC)port.rtc=rtcPort(sdk,pending)
  return port
}

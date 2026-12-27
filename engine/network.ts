import type {DictionaryFactory} from './variant-binary.js'
import {PacketPeer} from './packet-peer.js'
export {PacketPeer} from './packet-peer.js'
import {Node,beforeReady,leaving} from './tree.js'
import {RefCounted,Signal,dispose} from './object.js'
import {packedBytes,utf8Bytes,utf8String,uriEncode} from './bytes.js'
import {markPacked} from './value.js'
import type {NetworkPort,RequestInfo,ResponseInfo,SocketConnection} from './network-port.js'

const methods=['GET','HEAD','POST','PUT','DELETE','OPTIONS','TRACE','CONNECT','PATCH']
function endpoint(url:string,socket=false){
  if(typeof url!=='string'||/[\x00-\x20\\]/.test(url))return
  const m=/^([a-z]+):\/\/(\[[\da-f:.]+\]|[^/:?#@]+)(?::(\d+))?(?:[/?#]|$)/i.exec(url)
  if(!m||!(socket?/^wss?$/i:/^https?$/i).test(m[1]))return
  const port=m[3]?Number(m[3]):/s$/i.test(m[1])?443:80
  if(port<1||port>65535)return
  return {host:m[2],port}
}
function prepare(url:string,headers:string[],method:number,body:number[],timeout=0,limit=-1,followRedirects=true):RequestInfo|number{
  if(!endpoint(url)||!Number.isInteger(method)||!methods[method]||!Array.isArray(headers)||!Array.isArray(body))return 31
  if(method===6||method===7)return 2
  if((method===0||method===1)&&body.length)return 31
  const pairs:[string,string][]=[]
  for(const line of headers){
    if(typeof line!=='string'||/[\0\r\n]/.test(line))return 31
    const pos=line.indexOf(':'),key=line.slice(0,pos).trim()
    if(pos<1||!/^[!#$%&'*+.^_|~\x60a-zA-Z0-9-]+$/.test(key))return 31
    pairs.push([key,line.slice(pos+1).trim()])
  }
  return {url:url.split('#')[0],method:methods[method],headers:pairs,data:Uint8Array.from(body),
    timeoutMs:Math.max(0,Math.ceil(timeout*1000)),limit,followRedirects}
}
function strings(items:string[]=[]){return markPacked(items.slice(),34)}

// Godot Web delegates certificate validation to the browser. No custom CA,
// server, or unsafe mode is represented by this object.
export class TLSOptions extends RefCounted {
  readonly $kind='TLSOptions'
  static client(){return new TLSOptions()}
}
export class HTTPRequest extends Node {
  readonly $kind='HTTPRequest'
  readonly request_completed=new Signal<[number,number,string[],number[]]>(this)
  body_size_limit=-1
  timeout=0
  max_redirects=8
  accept_gzip=true
  #active?:{abort?:()=>void}
  #downloaded=0
  // A compressed content-length header does not describe the bytes exposed by fetch.
  get_body_size(){return -1}
  [beforeReady](){(this as any)['@implicit_ready']?.()}
  [leaving](){this.cancel_request()}
  request(url:string,headers:string[]=[],method=0,data=''){
    return this.request_raw(url,headers,method,utf8Bytes(data))
  }
  request_raw(url:string,headers:string[]=[],method=0,data:number[]=[]){
    if(!this.is_inside_tree())return 3
    if(this.#active)return 44
    const tree=this.get_tree(),port=tree.services.network
    const info=prepare(url,headers,method,data,this.timeout,this.body_size_limit,this.max_redirects!==0)
    if(typeof info==='number')return info
    if(!port?.request)return 2
    const job:{abort?:()=>void}={}
    this.#active=job
    this.#downloaded=0
    const finish=(response:ResponseInfo)=>{
      if(this.#active!==job)return
      const oversized=info.limit>=0&&response.data.byteLength>info.limit
      const result=oversized?7:response.result
      const body=result===0?packedBytes(response.data):packedBytes()
      if(!result)this.#downloaded=body.length
      // Never enter script from an SDK callback. A cancel, exit-tree, or
      // restart between receiving a reply and flushing it invalidates the job.
      tree.defer(()=>{
        if(this.#active!==job)return
        this.#active=undefined
        this.request_completed.emit(result,response.status,strings(response.headers),body)
      })
    }
    try{
      job.abort=port.request(info,finish,n=>{if(this.#active===job)this.#downloaded=n})
    }catch{
      finish({result:2,status:0,headers:[],data:new Uint8Array()})
      return 25
    }
    return 0
  }
  cancel_request(){
    const job=this.#active
    this.#active=undefined
    job?.abort?.()
  }
  get_http_client_status(){return this.#active?this.#downloaded?7:6:0}
  get_downloaded_bytes(){return this.#downloaded}
  set_body_size_limit(n:number){this.body_size_limit=n}
  get_body_size_limit(){return this.body_size_limit}
  set_timeout(seconds:number){if(seconds>=0)this.timeout=seconds}
  get_timeout(){return this.timeout}
  set_max_redirects(n:number){this.max_redirects=n}
  get_max_redirects(){return this.max_redirects}
  set_accept_gzip(on:boolean){this.accept_gzip=on}
  is_accepting_gzip(){return this.accept_gzip}
}

type Dict=Map<unknown,unknown>|{entries:Map<unknown,unknown>}
export class HTTPClient extends RefCounted {
  readonly $kind='HTTPClient'
  read_chunk_size=65536
  #base=''
  #status=0
  #response?:ResponseInfo
  #offset=0
  #generation=0
  #abort?:()=>void
  #headers?:string[]
  #code=0
  readonly #port?:NetworkPort
  readonly #dictionary:(map:Map<string,string>)=>unknown
  constructor(port?:NetworkPort,dictionary:(map:Map<string,string>)=>unknown=map=>map){
    super();this.#port=port;this.#dictionary=dictionary
  }
  connect_to_host(host:string,port=-1,tls?:TLSOptions|null){
    this.close()
    if(tls!=null&&!(tls instanceof TLSOptions))return 31
    const secure=/^https:\/\//i.test(host)||(!/^http:\/\//i.test(host)&&!!tls)
    host=host.replace(/^https?:\/\//i,'')
    if(!host||/[/?#@]/.test(host))return 31
    const base=(secure?'https://':'http://')+host+(port<0?'':':'+port)
    if(!endpoint(base))return 31
    if(!this.#port?.request)return 2
    this.#base=base
    this.#status=/^(?:[\d.]+|\[.*\])$/.test(host)?3:1
    return 0
  }
  query_string_from_dict(input:Dict){
    const pairs:string[]=[]
    for(const [k,v] of input instanceof Map?input:input.entries){
      const key=uriEncode(String(k))
      if(v==null){pairs.push(key);continue}
      for(const value of Array.isArray(v)?v:[v])pairs.push(key+'='+uriEncode(String(value)))
    }
    return pairs.join('&')
  }
  request(method:number,path:string,headers:string[],body=''){
    return this.request_raw(method,path,headers,utf8Bytes(body))
  }
  request_raw(method:number,path:string,headers:string[],body:number[]=[]){
    if(this.#status!==5||!path.startsWith('/'))return 31
    const info=prepare(this.#base+path,headers,method,body)
    if(typeof info==='number')return info
    const generation=++this.#generation
    this.#status=6
    try{
      this.#abort=this.#port!.request!(info,response=>{
        if(generation===this.#generation)this.#response=response
      },()=>{})
    }catch{this.#status=8;return 27}
    return 0
  }
  poll(){
    if(this.#status===0)return 3
    if(this.#status===1)this.#status=3
    else if(this.#status===3)this.#status=5
    else if(this.#status===6&&this.#response){
      this.#abort=undefined
      this.#code=this.#response.status
      this.#headers=this.#response.headers
      this.#status=this.#response.result===0?7:8
    }
    return this.#status===8?27:0
  }
  get_status(){return this.#status}
  has_response(){return !!this.#headers?.length}
  get_response_code(){return this.#code}
  get_response_headers(){
    const out=strings(this.#headers)
    this.#headers=undefined
    return out
  }
  get_response_headers_as_dictionary(){
    const result=new Map<string,string>()
    for(const line of this.get_response_headers()){
      const pos=line.indexOf(':')
      if(pos>0)result.set(line.slice(0,pos).trim(),line.slice(pos+1).trim())
    }
    return this.#dictionary(result)
  }
  is_response_chunked(){
    return !!this.#response?.headers.some(line=>/^transfer-encoding:\s*chunked/i.test(line))
  }
  get_response_body_length(){return -1}
  read_response_body_chunk(){
    if(this.#status!==7||!this.#response)return packedBytes()
    const body=this.#response.data
    const end=Math.min(body.length,this.#offset+Math.max(1,this.read_chunk_size))
    const part=packedBytes(body.subarray(this.#offset,end))
    this.#offset=end
    if(end===body.length){this.#status=0;this.#response=undefined}
    return part
  }
  set_read_chunk_size(size:number){if(size>0)this.read_chunk_size=size}
  get_read_chunk_size(){return this.read_chunk_size}
  is_blocking_mode_enabled(){return false}
  close(){
    this.#generation++
    this.#abort?.();this.#abort=undefined
    this.#headers=this.#response=undefined
    this.#offset=this.#code=this.#status=0
    this.#base=''
  }
  [dispose](){this.close();super[dispose]()}
}

export class WebSocketPeer extends PacketPeer {
  readonly $kind='WebSocketPeer'
  #protocols:string[]=[]
  #headers:string[]=[]
  #heartbeat=0
  get supported_protocols(){return strings(this.#protocols)}
  set supported_protocols(values:string[]){this.#protocols=values.map(s=>s.trim())}
  // WebSocket constructors on Web do not accept custom headers or ping settings.
  get handshake_headers(){return strings(this.#headers)}
  set handshake_headers(values:string[]){this.#headers=values.slice()}
  get heartbeat_interval(){return this.#heartbeat}
  set heartbeat_interval(n:number){if(Number.isFinite(n)&&n>=0)this.#heartbeat=Math.trunc(n*1000)/1000}
  inbound_buffer_size=65535
  outbound_buffer_size=65535
  max_queued_packets=4096
  #state=3
  #url=''
  #selected=''
  #code=-1
  #reason=''
  #generation=0
  #socket?:SocketConnection
  readonly #port?:NetworkPort
  constructor(port?:NetworkPort,wrap?:DictionaryFactory){super(wrap);this.#port=port}
  connect_to_url(url:string,tls?:TLSOptions|null){
    if(this.#state!==3)return 22
    if(!endpoint(url,true)||url.includes('#')||tls!=null&&!(tls instanceof TLSOptions))return 31
    if(!this.#port?.connect)return 2
    const protocols=this.#protocols.slice()
    if(new Set(protocols).size!==protocols.length||protocols.some(s=>!/^[!#$%&'*+.^_|~\x60a-zA-Z0-9-]+$/.test(s)))return 31
    const generation=++this.#generation
    this.clearPackets()
    this.#state=0;this.#url=url;this.#selected='';this.#code=-1;this.#reason=''
    const current=()=>this.#generation===generation&&this.#state!==3
    const close=(code:number,reason:string)=>{
      if(!current())return
      this.#code=code;this.#reason=reason;this.#state=3;this.#socket=undefined
    }
    try{
      const socket=this.#port.connect(url,protocols,{
        open:protocol=>{
          if(current()&&this.#state===0){this.#selected=protocol;this.#state=1}
        },
        message:payload=>{
          if(!current()||this.#state!==1)return
          if(this.get_available_packet_count()>=this.max_queued_packets||
             this.queuedBytes+payload.length>this.inbound_buffer_size)return
          const bytes=typeof payload==='string'?Uint8Array.from(utf8Bytes(payload)):new Uint8Array(payload)
          if(this.queuedBytes+bytes.length<=this.inbound_buffer_size)this.pushPacket(bytes,typeof payload==='string')
        },
        close,error:()=>close(1006,'')
      })
      if(current())this.#socket=socket
    }catch{close(1006,'');return 25}
    return 0
  }
  // Web and the mini-game SDKs deliver messages through their event queues.
  poll(){}
  get_ready_state(){return this.#state}
  get_selected_protocol(){return this.#selected}
  get_requested_url(){return this.#url}
  get_connected_host(){return ''}
  get_connected_port(){return 0}
  set_no_delay(_enabled:boolean){}
  get_close_code(){return this.#code}
  get_close_reason(){return this.#reason}
  get_current_outbound_buffered_amount(){return this.#socket?.buffered()??0}
  was_string_packet(){return this.lastText}
  send(message:number[],mode=1){
    if(this.#state!==1||!this.#socket)return 3
    if(mode!==0&&mode!==1)return 31
    if(this.outbound_buffer_size>0&&message.length+this.get_current_outbound_buffered_amount()>this.outbound_buffer_size)return 6
    let data:Uint8Array|string
    try{data=mode===0?utf8String(message,true):Uint8Array.from(message)}catch{return 30}
    try{return this.#socket.send(data)?0:1}catch{return 1}
  }
  put_packet(data:number[]){return data.length?this.send(data):0}
  send_text(text:string){return this.send(utf8Bytes(text),0)}
  close(code=1000,reason=''){
    this.clearPackets()
    if(!this.#socket||this.#state===3)return
    const socket=this.#socket
    if(code<0){this.#generation++;this.#state=3;this.#socket=undefined}
    else if(this.#state===2)return
    else this.#state=2
    try{
      if(code<0&&socket.abort)socket.abort()
      else socket.close(code<0?1000:code,reason)
    }
    catch{this.#code=1006;this.#state=3;this.#socket=undefined}
  }
  set_supported_protocols(protocols:string[]){this.supported_protocols=protocols}
  get_supported_protocols(){return this.supported_protocols}
  set_handshake_headers(headers:string[]){this.handshake_headers=headers}
  get_handshake_headers(){return this.handshake_headers}
  set_heartbeat_interval(interval:number){this.heartbeat_interval=interval}
  get_heartbeat_interval(){return this.heartbeat_interval}
  set_inbound_buffer_size(n:number){if(n>0)this.inbound_buffer_size=n}
  get_inbound_buffer_size(){return this.inbound_buffer_size}
  set_outbound_buffer_size(n:number){if(n>0)this.outbound_buffer_size=n}
  get_outbound_buffer_size(){return this.outbound_buffer_size}
  set_max_queued_packets(n:number){if(n>0)this.max_queued_packets=n}
  get_max_queued_packets(){return this.max_queued_packets}
  [dispose](){this.close(-1);super[dispose]()}
}

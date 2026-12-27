import {RefCounted,Signal,dispose} from './object.js'
import {PacketPeer} from './packet-peer.js'
import {utf8Bytes,utf8String} from './bytes.js'
import type {DictionaryFactory} from './variant-binary.js'
import type {NetworkPort,PeerConfig,IceServer,ChannelConfig,PeerConnection,DataLink} from './network-port.js'

// Both compilers use a Map for the data part of a Dictionary. Copy only
// WebRTC configuration fields, never a game object or its prototype.
type Dict=Map<unknown,unknown>|{entries:Map<unknown,unknown>}
function fields(input:unknown){
  if(input instanceof Map)return input
  const values=(input as Dict)?.entries
  return values instanceof Map?values:null
}
function peerConfig(input:unknown):PeerConfig|null{
  const data=fields(input),config:PeerConfig={}
  if(!data)return null
  if(data.has('iceTransportPolicy')){
    const policy=data.get('iceTransportPolicy')
    if(policy!=='all'&&policy!=='relay')return null
    config.iceTransportPolicy=policy
  }
  if(data.has('iceServers')){
    const items=data.get('iceServers')
    if(!Array.isArray(items))return null
    config.iceServers=[]
    for(const item of items){
      const server=fields(item)
      if(!server)return null
      const urls=server.get('urls'),list=typeof urls==='string'?[urls]:urls
      if(!Array.isArray(list)||!list.length||list.some(url=>typeof url!=='string'||!/^turns?:|^stuns?:/i.test(url)))return null
      const entry:IceServer={urls:list.slice()}
      for(const key of ['username','credential'] as const){
        if(!server.has(key))continue
        const value=server.get(key)
        if(typeof value!=='string')return null
        entry[key]=value
      }
      config.iceServers.push(entry)
    }
  }
  return config
}
function channelConfig(input:unknown):ChannelConfig|null{
  const data=fields(input),config:ChannelConfig={}
  if(!data)return null
  for(const key of ['ordered','negotiated'] as const){
    if(!data.has(key))continue
    const value=data.get(key)
    if(typeof value!=='boolean')return null
    config[key]=value
  }
  for(const key of ['id','maxRetransmits','maxPacketLifeTime'] as const){
    if(!data.has(key))continue
    const value=data.get(key)
    if(!Number.isInteger(value)||value<0||value>(key==='id'?65534:65535))return null
    config[key]=value
  }
  if(config.negotiated&&config.id===undefined||
     config.maxRetransmits!==undefined&&config.maxPacketLifeTime!==undefined)return null
  if(data.has('protocol')){
    const value=data.get('protocol')
    if(typeof value!=='string')return null
    config.protocol=value
  }
  return config
}

export class WebRTCDataChannel extends PacketPeer {
  readonly $kind='WebRTCDataChannel'
  write_mode=1
  readonly #link?:DataLink
  #closed=false
  constructor(link?:DataLink,wrap?:DictionaryFactory){
    super(wrap)
    this.#link=link
    link?.listen(payload=>{
      if(this.#closed||link.state!==1)return
      // Godot's default 64 KiB ring stores length and text flag per packet.
      const available=65535-this.queuedBytes-5*(1+this.get_available_packet_count())
      if(payload.length>available)return
      const data=typeof payload==='string'?Uint8Array.from(utf8Bytes(payload)):new Uint8Array(payload)
      if(data.length<=available)this.pushPacket(data,typeof payload==='string')
    },()=>{this.#closed=true;this.clearPackets()})
  }
  poll(){return 0}
  close(){
    if(this.#closed)return
    this.#closed=true
    this.clearPackets()
    this.#link?.close()
  }
  get_ready_state(){return this.#closed?3:this.#link?.state??3}
  get_label(){return this.#link?.label??''}
  get_id(){return this.#link?.id??65535}
  get_protocol(){return this.#link?.protocol??''}
  is_ordered(){return this.#link?.ordered??true}
  is_negotiated(){return this.#link?.negotiated??false}
  get_max_packet_life_time(){return this.#link?.maxPacketLifeTime??65535}
  get_max_retransmits(){return this.#link?.maxRetransmits??65535}
  get_buffered_amount(){return this.#link?.buffered??0}
  get_write_mode(){return this.write_mode}
  set_write_mode(mode:number){this.write_mode=mode}
  was_string_packet(){return this.lastText}
  protected emptyPacketError(){return this.get_ready_state()===1?2:3}
  put_packet(data:number[]){
    if(!data.length)return 0
    if(!this.#link||this.get_ready_state()!==1)return 3
    if(this.write_mode!==0&&this.write_mode!==1)return 31
    let payload:Uint8Array|string
    try{payload=this.write_mode===1?Uint8Array.from(data):utf8String(data,true)}catch{return 30}
    try{return this.#link.send(payload)?0:1}catch{return 1}
  }
  [dispose](){this.close();super[dispose]()}
}

export class WebRTCPeerConnection extends RefCounted {
  readonly $kind='WebRTCPeerConnection'
  readonly session_description_created=new Signal<[string,string]>(this)
  readonly ice_candidate_created=new Signal<[string,number,string]>(this)
  readonly data_channel_received=new Signal<[WebRTCDataChannel]>(this)
  readonly #port?:NetworkPort
  readonly #wrap?:DictionaryFactory
  #session?:PeerConnection
  #generation=0
  #state=5
  #pending:(()=>void)[]=[]
  #busy=false
  constructor(port?:NetworkPort,wrap?:DictionaryFactory){
    super()
    this.#port=port
    this.#wrap=wrap
    this.initialize()
  }
  initialize(configuration:Dict=new Map()){
    this.close()
    if(!this.#port?.rtc)return 2
    const config=peerConfig(configuration)
    if(!config)return 31
    const generation=this.#generation
    this.#state=0
    const current=()=>this.#generation===generation
    const enqueue=(fn:()=>void)=>{
      if(!current())return
      if(this.#pending.length<512)this.#pending.push(fn)
      else{this.close();this.#state=4}
    }
    try{
      const session=this.#port.rtc(config,{
        session:(type,sdp)=>enqueue(()=>this.session_description_created.emit(type,sdp)),
        candidate:(media,index,ice)=>enqueue(()=>this.ice_candidate_created.emit(media,index,ice)),
        channel:link=>{
          if(!current()){link.close();return}
          const channel=new WebRTCDataChannel(link,this.#wrap)
          enqueue(()=>this.data_channel_received.emit(channel))
        },
        closed:failed=>{
          if(!current())return
          this.#state=failed?4:5
          this.#generation++
          this.#session=undefined
          this.#pending=[]
        }
      })
      if(!current()){session.close();return 1}
      this.#session=session
      return 0
    }catch{this.close();this.#state=4;return 1}
  }
  get_connection_state(){
    const state=this.#session?.state
    return state===undefined||state===0?this.#state:state
  }
  get_gathering_state(){return this.#session?.gathering??0}
  get_signaling_state(){return this.#session?.signaling??5}
  create_data_channel(label:string,options:Dict=new Map()){
    if(!this.#session||this.get_connection_state()!==0||typeof label!=='string')return null
    const config=channelConfig(options)
    if(!config)return null
    try{
      const link=this.#session.channel(label,config)
      return link?new WebRTCDataChannel(link,this.#wrap):null
    }catch{return null}
  }
  #run(operation:(session:PeerConnection)=>void){
    if(!this.#session)return this.#port?.rtc?3:2
    try{operation(this.#session);return 0}
    catch{this.close();this.#state=4;return 1}
  }
  create_offer(){
    if(this.#session&&this.get_connection_state()!==0)return 1
    return this.#run(session=>{this.#state=1;session.offer()})
  }
  set_local_description(type:string,sdp:string){
    if(!['offer','answer','pranswer','rollback'].includes(type)||typeof sdp!=='string')return 31
    return this.#run(session=>session.local(type,sdp))
  }
  set_remote_description(type:string,sdp:string){
    if(!['offer','answer','pranswer','rollback'].includes(type)||typeof sdp!=='string')return 31
    if(this.#session&&type==='offer'&&this.get_connection_state()!==0)return 1
    return this.#run(session=>{
      if(type==='offer')this.#state=1
      session.remote(type,sdp)
    })
  }
  add_ice_candidate(media:string,index:number,candidate:string){
    if(typeof media!=='string'||!Number.isInteger(index)||index<0||index>65535||typeof candidate!=='string')return 31
    return this.#run(session=>session.candidate(media,index,candidate))
  }
  // Never run game code from a browser Promise or a platform callback.
  poll(){
    if(this.#busy||!this.#pending.length)return 0
    const generation=this.#generation,queue=this.#pending
    this.#pending=[]
    this.#busy=true
    try{
      for(const emit of queue){
        if(this.#generation!==generation)break
        emit()
      }
    }finally{this.#busy=false}
    return 0
  }
  close(){
    const session=this.#session
    this.#generation++
    this.#pending=[]
    this.#state=5
    this.#session=undefined
    session?.close()
  }
  [dispose](){this.close();super[dispose]()}
}

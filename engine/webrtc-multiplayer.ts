import {MultiplayerPeer,CONNECTED,CONNECTING,DISCONNECTED,RELIABLE,SERVER} from './multiplayer-peer.js'
import {WebRTCPeerConnection,type WebRTCDataChannel} from './webrtc.js'
import {takePacket} from './packet-peer.js'
import type {DictionaryFactory} from './variant-binary.js'

type Mode='server'|'client'|'mesh'
type Remote={connection:WebRTCPeerConnection,channels:WebRTCDataChannel[],connected:boolean}
const reserved=['reliable','ordered','unreliable']
function validId(id:number){return Number.isInteger(id)&&id>=1&&id<=0x7fffffff}

// Godot assigns negotiated channel IDs 1,2,3 to the three transfer modes.
// Script channel N > 0 maps to ID N + 3, using the configured transfer mode.
export class WebRTCMultiplayerPeer extends MultiplayerPeer {
  readonly $kind='WebRTCMultiplayerPeer'
  readonly #wrap:DictionaryFactory
  #state=DISCONNECTED
  #mode?:Mode
  #id=0
  #modes:number[]=[]
  #peers=new Map<number,Remote>()
  #next=0
  #channel=0
  #busy=false
  constructor(wrap:DictionaryFactory=map=>map){
    super(wrap)
    this.#wrap=wrap
  }
  get_connection_status(){return this.#state}
  get_unique_id(){return this.#state===DISCONNECTED?SERVER:this.#id}
  is_server_relay_supported(){return this.#mode==='server'||this.#mode==='client'}
  create_server(channels:number[]=[]){return this.#init(SERVER,'server',channels)}
  create_client(id:number,channels:number[]=[]){return id===SERVER?31:this.#init(id,'client',channels)}
  create_mesh(id:number,channels:number[]=[]){return this.#init(id,'mesh',channels)}
  #init(id:number,mode:Mode,channels:number[]){
    if(!validId(id)||!Array.isArray(channels)||channels.length>65531||
       channels.some(value=>value!==0&&value!==1&&value!==2))return 31
    this.close()
    this.#id=id
    this.#mode=mode
    this.#modes=[RELIABLE,1,0,...channels]
    this.#state=mode==='client'?CONNECTING:CONNECTED
    return 0
  }
  add_peer(connection:WebRTCPeerConnection,id:number,lifetime=1){
    if(!this.#mode)return 3
    if(!validId(id)||this.#mode==='client'&&id!==SERVER||this.#mode==='server'&&id===SERVER||
       !Number.isInteger(lifetime)||lifetime<0||lifetime>65535)return 31
    if(this.refuse_new_connections)return 4
    if(!(connection instanceof WebRTCPeerConnection)||connection.get_connection_state()!==0)return 31
    if(this.#peers.has(id))return 22
    const channels:WebRTCDataChannel[]=[]
    for(let index=0;index<this.#modes.length;index++){
      const mode=this.#modes[index]
      const options=new Map<string,unknown>([['id',index+1],['negotiated',true],['ordered',mode!==0]])
      if(mode!==RELIABLE)options.set('maxPacketLifeTime',index<3?lifetime:1)
      const channel=connection.create_data_channel(reserved[index]??String(index+1),options)
      if(!channel){
        for(const previous of channels)previous.close()
        return 1
      }
      channels.push(channel)
    }
    this.#peers.set(id,{connection,channels,connected:false})
    if(this.#mode==='client')this.#state=CONNECTING
    return 0
  }
  has_peer(id:number){return this.#peers.has(id)}
  get_peer(id:number){
    const remote=this.#peers.get(id)
    const values=new Map<string,unknown>()
    if(remote){
      values.set('connection',remote.connection)
      values.set('connected',remote.connected)
      values.set('channels',remote.channels.slice())
    }
    return this.#wrap(values)
  }
  get_peers(){
    const values=new Map<number,unknown>()
    for(const id of this.#peers.keys())values.set(id,this.get_peer(id))
    return this.#wrap(values)
  }
  #remove(id:number,force=false){
    const remote=this.#peers.get(id)
    if(!remote)return
    this.#peers.delete(id)
    if(id===this.#next)this.#select()
    remote.connection.close()
    if(this.#mode==='client'&&id===SERVER)this.#state=DISCONNECTED
    if(remote.connected&&!force)this.peer_disconnected.emit(id)
  }
  remove_peer(id:number){this.#remove(id)}
  disconnect_peer(id:number,force=false){
    if(force)this.#remove(id,true)
    else this.#peers.get(id)?.connection.close()
  }
  close(){
    for(const remote of this.#peers.values())remote.connection.close()
    this.#peers.clear()
    this.#modes=[]
    this.#state=DISCONNECTED
    this.#mode=undefined
    this.#id=this.#next=this.#channel=this.target=0
  }
  poll(){
    if(this.#busy||!this.#peers.size)return
    this.#busy=true
    try{
      const added:[number,Remote][]=[],removed:[number,Remote][]=[]
      for(const [id,remote] of [...this.#peers]){
        if(this.#peers.get(id)!==remote)continue
        remote.connection.poll()
        if(this.#peers.get(id)!==remote)continue
        const state=remote.connection.get_connection_state()
        if(state<2)continue
        if(state>2||remote.channels.some(c=>c.get_ready_state()>1)){
          removed.push([id,remote])
        }else if(!remote.connected&&remote.channels.every(c=>c.get_ready_state()===1)){
          remote.connected=true
          added.push([id,remote])
        }
      }
      for(const [id,remote] of removed)if(this.#peers.get(id)===remote)this.#remove(id)
      for(const [id,remote] of added){
        if(this.#peers.get(id)!==remote)continue
        if(this.#mode==='client')this.#state=CONNECTED
        this.peer_connected.emit(id)
      }
      // get_peer() also exposes the channels directly. A script may have
      // already read the selected packet between two calls to poll().
      if(!this.#peers.get(this.#next)?.channels[this.#channel]?.get_available_packet_count())this.#select()
    }finally{this.#busy=false}
  }
  // Rotate across peers after every packet, preferring lower channel IDs
  // within a peer. The metadata getters describe the next packet to read.
  #select(){
    const ids=Array.from(this.#peers.keys())
    const start=ids.indexOf(this.#next)+1
    this.#next=this.#channel=0
    for(let i=0;i<ids.length;i++){
      const id=ids[(start+i)%ids.length],peer=this.#peers.get(id)!
      if(!peer.connected)continue
      const channel=peer.channels.findIndex(ch=>ch.get_available_packet_count()>0)
      if(channel<0)continue
      this.#next=id
      this.#channel=channel
      break
    }
  }
  get_packet_peer(){return this.#next}
  get_packet_channel(){return Math.max(0,this.#channel-2)}
  get_packet_mode(){return this.#modes[this.#channel]??RELIABLE}
  get_available_packet_count(){
    if(!this.#next)return 0
    let count=0
    for(const peer of this.#peers.values())if(peer.connected)
      for(const ch of peer.channels)count+=ch.get_available_packet_count()
    return count
  }
  [takePacket](){
    const channel=this.#peers.get(this.#next)?.channels[this.#channel]
    const data=channel?.[takePacket]()
    this.#select()
    return data
  }
  put_packet(data:number[]){
    if(!data.length)return 0
    if(this.#state===DISCONNECTED)return 3
    const channel=this.transfer_channel?this.transfer_channel+2:2-this.transfer_mode
    if(!Number.isInteger(channel)||this.transfer_channel<0||channel<0||channel>=this.#modes.length)return 31
    if(this.target>0)return this.#peers.get(this.target)?.channels[channel]?.put_packet(data)??31
    for(const [id,remote] of this.#peers){
      if(id!==-this.target)remote.channels[channel].put_packet(data)
    }
    return 0
  }
}

import {RefCounted,Signal,dispose,emptyCallable,callableValid} from './object.js'
import {MultiplayerPeer,OfflineMultiplayerPeer,CONNECTED,CONNECTING,DISCONNECTED,RELIABLE,SERVER} from './multiplayer-peer.js'
import {takePacket} from './packet-peer.js'
import {markPacked} from './value.js'
import {packedBytes} from './bytes.js'

// Godot 4.8 SceneMultiplayer commands. The low three bits select the
// subsystem. Only raw data and the system protocol are accepted here.
const RAW=3,SYS=7,AUTH=0,ADD=1,DEL=2,RELAY=3
declare const GDMINI_WEBRTC_MULTIPLAYER:boolean
type Authentication={started:number,local:boolean,remote:boolean}
type AuthCallback=(id:number,bytes:number[])=>void
function command(to:number,kind=RELAY){
  return [SYS,kind,to&255,to>>>8&255,to>>>16&255,to>>>24]
}
function append(header:number[],data:ArrayLike<number>){
  for(let i=0;i<data.length;i++)header.push(data[i]&255)
  return header
}
function idAt(data:Uint8Array){
  return data[2]|data[3]<<8|data[4]<<16|data[5]<<24
}

export abstract class MultiplayerAPI extends RefCounted {
  readonly connected_to_server=new Signal(this)
  readonly connection_failed=new Signal(this)
  readonly server_disconnected=new Signal(this)
  readonly peer_connected=new Signal<[number]>(this)
  readonly peer_disconnected=new Signal<[number]>(this)
  protected peer:MultiplayerPeer|null=null
  protected readonly peers=new Set<number>()
  protected sender=0
  static get_default_interface(){return 'SceneMultiplayer'}
  static create_default_interface():MultiplayerAPI{return new SceneMultiplayer()}
  get multiplayer_peer(){return this.peer}
  set multiplayer_peer(peer:MultiplayerPeer|null){this.set_multiplayer_peer(peer)}
  get_multiplayer_peer(){return this.peer}
  set_multiplayer_peer(peer:MultiplayerPeer|null){this.peer=peer}
  has_multiplayer_peer(){return !!this.peer}
  get_unique_id(){return this.peer?.get_unique_id()??0}
  get_remote_sender_id(){return this.sender}
  is_server(){return this.get_unique_id()===SERVER}
  get_peers(){return markPacked(Array.from(this.peers),30)}
  poll():number{return 0}
  object_configuration_add(_object:unknown,_configuration:unknown):number{return 31}
  object_configuration_remove(_object:unknown,_configuration:unknown):number{return 31}
}

export class SceneMultiplayer extends MultiplayerAPI {
  readonly $kind='SceneMultiplayer'
  readonly peer_authenticating=new Signal<[number]>(this)
  readonly peer_authentication_failed=new Signal<[number]>(this)
  readonly peer_packet=new Signal<[number,number[]]>(this)
  auth_callback:AuthCallback=emptyCallable
  server_relay=true
  #root=''
  #timeout=3000
  #last=DISCONNECTED
  #busy=false
  #pending=new Map<number,Authentication>()
  #generation=0
  #add?:(id:number)=>void
  #del?:(id:number)=>void
  constructor(){
    super()
    this.set_multiplayer_peer(new OfflineMultiplayerPeer())
  }
  get root_path(){return this.#root}
  set root_path(path:string){
    if(typeof path==='string'&&(!path||path.startsWith('/')))this.#root=path
  }
  set_root_path(path:string){this.root_path=path}
  get_root_path(){return this.root_path}
  object_configuration_add(object:unknown,path:unknown){
    if(object!=null||typeof path!=='string'||path&&!path.startsWith('/'))return 31
    this.root_path=path
    return 0
  }
  object_configuration_remove(object:unknown,path:unknown){
    if(object!=null||path!==this.root_path)return 31
    this.root_path=''
    return 0
  }
  get auth_timeout(){return this.#timeout/1000}
  set auth_timeout(n:number){if(n>=0&&Number.isFinite(n))this.#timeout=Math.trunc(n*1000)}
  set_auth_timeout(seconds:number){this.auth_timeout=seconds}
  get_auth_timeout(){return this.auth_timeout}
  set_auth_callback(callback:AuthCallback){this.auth_callback=callback}
  get_auth_callback(){return this.auth_callback}
  get_authenticating_peers(){return markPacked(Array.from(this.#pending.keys()),30)}
  get refuse_new_connections(){return this.peer?.is_refusing_new_connections()??false}
  set refuse_new_connections(enable:boolean){this.peer?.set_refuse_new_connections(enable)}
  set_refuse_new_connections(enable:boolean){this.refuse_new_connections=enable}
  is_refusing_new_connections(){return this.refuse_new_connections}
  set_server_relay_enabled(enable:boolean){this.server_relay=enable}
  is_server_relay_enabled(){return this.server_relay}
  get allow_object_decoding(){return false}
  is_object_decoding_allowed(){return false}
  clear(){
    this.#last=DISCONNECTED
    this.#pending.clear()
    this.peers.clear()
  }
  set_multiplayer_peer(peer:MultiplayerPeer|null){
    if(peer===this.peer||peer!=null&&(!(peer instanceof MultiplayerPeer)||peer.get_connection_status()===DISCONNECTED))return
    if(this.peer){
      this.peer.peer_connected.disconnect(this.#add!)
      this.peer.peer_disconnected.disconnect(this.#del!)
    }
    this.clear()
    this.peer=peer
    const generation=++this.#generation
    if(!peer){this.#add=this.#del=undefined;return}
    this.#last=peer.get_connection_status()
    // Signals snapshot their listeners. Ignore an old snapshot if a previous
    // listener detached or replaced the peer within the same dispatch.
    this.#add=id=>{if(this.#generation===generation)this.#connected(id)}
    this.#del=id=>{if(this.#generation===generation)this.#removed(id)}
    peer.peer_connected.connect(this.#add)
    peer.peer_disconnected.connect(this.#del)
  }
  #connected(id:number){
    if(id<=0||this.peer?.get_connection_status()!==CONNECTED||this.peers.has(id)||this.#pending.has(id))return
    if(!callableValid(this.auth_callback)){this.#admit(id);return}
    this.#pending.set(id,{started:Date.now(),local:false,remote:false})
    this.peer_authenticating.emit(id)
  }
  #admit(id:number){
    if(this.peers.has(id))return
    this.#pending.delete(id)
    if(typeof GDMINI_WEBRTC_MULTIPLAYER==='undefined'||GDMINI_WEBRTC_MULTIPLAYER){
      if(this.server_relay&&this.is_server()&&this.peer?.is_server_relay_supported()){
        for(const other of this.peers){
          this.#sendControl(other,command(id,ADD))
          this.#sendControl(id,command(other,ADD))
        }
      }
    }
    this.peers.add(id)
    const generation=this.#generation
    if(id===SERVER)this.connected_to_server.emit()
    if(this.#generation===generation&&this.peers.has(id))this.peer_connected.emit(id)
  }
  #removed(id:number,silent=false){
    if(this.#pending.delete(id)){
      if(!silent)this.peer_authentication_failed.emit(id)
    }else if(this.peers.delete(id)){
      if(typeof GDMINI_WEBRTC_MULTIPLAYER==='undefined'||GDMINI_WEBRTC_MULTIPLAYER){
        if(this.server_relay&&this.is_server()&&this.peer?.is_server_relay_supported()){
          for(const other of this.peers)this.#sendControl(other,command(id,DEL))
        }
      }
      if(!silent)this.peer_disconnected.emit(id)
    }
  }
  disconnect_peer(id:number){
    if(!this.peer||this.peer.get_connection_status()!==CONNECTED)return
    this.#removed(id,true)
    this.peer.disconnect_peer(id)
  }
  #sendControl(id:number,packet:number[]){
    const peer=this.peer!
    peer.set_target_peer(id)
    peer.set_transfer_channel(0)
    peer.set_transfer_mode(RELIABLE)
    return peer.put_packet(packet)
  }
  send_auth(id:number,data:number[]){
    if(this.peer?.get_connection_status()!==CONNECTED)return 3
    const state=this.#pending.get(id)
    if(!state||!data.length)return 31
    if(state.local||state.remote)return 13
    return this.#sendControl(id,append([SYS,AUTH],data))
  }
  complete_auth(id:number){
    if(this.peer?.get_connection_status()!==CONNECTED)return 3
    const state=this.#pending.get(id)
    if(!state)return 31
    if(state.local)return 13
    state.local=true
    const result=this.#sendControl(id,[SYS,AUTH])
    if(state.remote&&this.#pending.get(id)===state)this.#admit(id)
    return result
  }
  send_bytes(data:number[],id=0,mode=RELIABLE,channel=0){
    if(!data.length)return 30
    const peer=this.peer
    if(!peer||peer.get_connection_status()!==CONNECTED)return 3
    peer.set_transfer_channel(channel)
    peer.set_transfer_mode(mode)
    if(this.server_relay&&!this.is_server()&&id!==SERVER&&peer.is_server_relay_supported()){
      const header=command(id)
      header.push(RAW)
      peer.set_target_peer(SERVER)
      return peer.put_packet(append(header,data))
    }
    if(id>0){
      if(!this.peers.has(id))return 47
      peer.set_target_peer(id)
      return peer.put_packet(append([RAW],data))
    }
    const packet=append([RAW],data)
    for(const target of this.peers){
      if(target===-id)continue
      peer.set_target_peer(target)
      peer.put_packet(packet)
    }
    return 0
  }
  #received(from:number,packet:Uint8Array,mode:number,channel:number){
    if(!packet.length)return
    const system=(packet[0]&7)===SYS
    const pending=this.#pending.get(from)
    if(pending){
      if(!system||packet[1]!==AUTH)return
      if(packet.length===2){
        pending.remote=true
        if(pending.local)this.#admit(from)
      }else if(callableValid(this.auth_callback))this.auth_callback(from,packedBytes(packet.subarray(2)))
      return
    }
    if(!this.peers.has(from))return
    let offset=0
    if(system){
      if(packet.length<6||!this.server_relay||!this.peer?.is_server_relay_supported())return
      const id=idAt(packet)
      if(this.is_server()){
        if(typeof GDMINI_WEBRTC_MULTIPLAYER==='undefined'||GDMINI_WEBRTC_MULTIPLAYER){
          // Only forward a single raw command. The authenticated transport
          // supplies its sender, irrespective of the destination in the wire data.
          if(packet[1]!==RELAY||packet.length<8||(packet[6]&7)!==RAW)return
          if(id>0&&!this.peers.has(id))return
          const forwarded=append(command(from),packet.subarray(6))
          this.peer.set_transfer_mode(mode)
          this.peer.set_transfer_channel(channel)
          for(const other of this.peers){
            if(id>0?other!==id:other===from||other===-id)continue
            this.peer.set_target_peer(other)
            this.peer.put_packet(forwarded)
          }
          if(id>0||id===-SERVER)return
        }else return
      }else{
        if(from!==SERVER||id<=SERVER||id===this.get_unique_id())return
        if(packet[1]===ADD){this.#admit(id);return}
        if(packet[1]===DEL){this.#removed(id);return}
        if(packet[1]!==RELAY||!this.peers.has(id))return
        from=id
      }
      offset=6
    }
    // No script names, object decoding, RPCs or replication commands pass
    // through this boundary. A peer_packet always carries owned raw bytes.
    if(!this.#root||packet.length<offset+2||(packet[offset]&7)!==RAW)return
    this.sender=from
    try{this.peer_packet.emit(from,packedBytes(packet.subarray(offset+1)))}
    finally{this.sender=0}
  }
  #update(peer:MultiplayerPeer){
    const status=peer.get_connection_status(),previous=this.#last
    if(status===previous)return status
    this.#last=status
    if(status===DISCONNECTED){
      const generation=this.#generation
      try{(previous===CONNECTING?this.connection_failed:this.server_disconnected).emit()}
      finally{if(generation===this.#generation)this.clear()}
    }
    return status
  }
  poll(){
    const peer=this.peer
    if(!peer||this.#busy)return 0
    this.#busy=true
    const generation=this.#generation
    try{
      if(this.#update(peer)===DISCONNECTED)return 0
      peer.poll()
      if(generation!==this.#generation||this.#update(peer)!==CONNECTED)return 0
      while(peer.get_available_packet_count()){
        const from=peer.get_packet_peer(),mode=peer.get_packet_mode(),channel=peer.get_packet_channel()
        const packet=peer[takePacket]()
        if(!packet)return 2
        this.#received(from,packet,mode,channel)
        if(generation!==this.#generation||this.#update(peer)!==CONNECTED)return 0
      }
      if(this.#timeout&&this.#pending.size){
        const now=Date.now()
        for(const [id,state] of this.#pending){
          if(now-state.started<this.#timeout)continue
          peer.disconnect_peer(id)
          this.#removed(id)
          if(generation!==this.#generation||this.#update(peer)!==CONNECTED)break
        }
      }
      return 0
    }finally{this.#busy=false}
  }
  [dispose](){this.set_multiplayer_peer(null);super[dispose]()}
}

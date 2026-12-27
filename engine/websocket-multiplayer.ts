import {MultiplayerPeer,CONNECTED,CONNECTING,DISCONNECTED,SERVER} from './multiplayer-peer.js'
import {takePacket} from './packet-peer.js'
import {WebSocketPeer,type TLSOptions} from './network.js'
import type {NetworkPort} from './network-port.js'
import type {DictionaryFactory} from './variant-binary.js'

// Web and mini-game hosts can initiate a WebSocket, but cannot bind TCP
// listeners. The transport sends client packets directly to peer 1. Relay
// destinations belong to SceneMultiplayer's separate command protocol.
export class WebSocketMultiplayerPeer extends MultiplayerPeer {
  readonly $kind='WebSocketMultiplayerPeer'
  readonly #port?:NetworkPort
  readonly #wrap?:DictionaryFactory
  readonly #config=new WebSocketPeer()
  #socket:WebSocketPeer|null=null
  #status=DISCONNECTED
  #id=0
  #timeout=3000
  #started=0
  #closing?:number
  #polling=false
  constructor(port?:NetworkPort,wrap?:DictionaryFactory){
    super(wrap)
    this.#port=port
    this.#wrap=wrap
  }
  get supported_protocols(){return this.#config.supported_protocols}
  set supported_protocols(values:string[]){this.#config.supported_protocols=values}
  get handshake_headers(){return this.#config.handshake_headers}
  set handshake_headers(values:string[]){this.#config.handshake_headers=values}
  get inbound_buffer_size(){return this.#config.inbound_buffer_size}
  set inbound_buffer_size(bytes:number){this.#config.inbound_buffer_size=bytes}
  get outbound_buffer_size(){return this.#config.outbound_buffer_size}
  set outbound_buffer_size(bytes:number){this.#config.outbound_buffer_size=bytes}
  get max_queued_packets(){return this.#config.max_queued_packets}
  set max_queued_packets(count:number){this.#config.max_queued_packets=count}
  get handshake_timeout(){return this.#timeout/1000}
  set handshake_timeout(seconds:number){
    if(Number.isFinite(seconds)&&seconds>0)this.#timeout=Math.trunc(seconds*1000)
  }
  set_supported_protocols(values:string[]){this.supported_protocols=values}
  get_supported_protocols(){return this.supported_protocols}
  set_handshake_headers(values:string[]){this.handshake_headers=values}
  get_handshake_headers(){return this.handshake_headers}
  set_inbound_buffer_size(bytes:number){this.inbound_buffer_size=bytes}
  get_inbound_buffer_size(){return this.inbound_buffer_size}
  set_outbound_buffer_size(bytes:number){this.outbound_buffer_size=bytes}
  get_outbound_buffer_size(){return this.outbound_buffer_size}
  set_max_queued_packets(count:number){this.max_queued_packets=count}
  get_max_queued_packets(){return this.max_queued_packets}
  set_handshake_timeout(seconds:number){this.handshake_timeout=seconds}
  get_handshake_timeout(){return this.handshake_timeout}
  get_connection_status(){return this.#status}
  get_unique_id(){return this.#id}
  is_server_relay_supported(){return true}
  get_packet_peer(){return SERVER}
  get_peer(id:number){return id===SERVER?this.#socket:null}
  get_peer_address(id:number){return this.get_peer(id)?.get_connected_host()??''}
  get_peer_port(id:number){return this.get_peer(id)?.get_connected_port()??0}
  create_server(_port:number,_address='*',_options?:TLSOptions|null){
    return this.#socket?22:2
  }
  create_client(url:string,tls?:TLSOptions|null){
    if(this.#socket)return 22
    const socket=new WebSocketPeer(this.#port,this.#wrap)
    socket.supported_protocols=this.supported_protocols
    socket.handshake_headers=this.handshake_headers
    socket.inbound_buffer_size=this.inbound_buffer_size
    socket.outbound_buffer_size=this.outbound_buffer_size
    socket.max_queued_packets=this.max_queued_packets
    const error=socket.connect_to_url(url,tls)
    if(error)return error
    this.#started=Date.now()
    this.#socket=socket
    this.#status=CONNECTING
    return 0
  }
  protected emptyPacketError(){return this.#status===CONNECTED?2:3}
  put_packet(data:number[]){
    if(!data.length)return 0
    return this.#status===CONNECTED&&this.#socket?this.#socket.put_packet(data):3
  }
  poll(){
    const socket=this.#socket
    if(!socket||this.#polling)return
    this.#polling=true
    try{
      socket.poll()
      let state=socket.get_ready_state()
      if(state===2){
        // Some SocketTask implementations never acknowledge a normal close.
        this.#closing??=Date.now()
        if(Date.now()-this.#closing>this.#timeout){
          socket.close(-1)
          state=socket.get_ready_state()
        }
      }
      if(state===3){
        try{
          if(this.#status===CONNECTED)this.peer_disconnected.emit(SERVER)
        }finally{if(this.#socket===socket)this.close()}
        return
      }
      if(this.#status===CONNECTING){
        if(state!==1||!socket.get_available_packet_count()){
          if(Date.now()-this.#started>this.#timeout)this.close()
          return
        }
        const first=socket[takePacket]()!
        // Godot 4.8 sends exactly one signed, little-endian int32 before
        // application packets. The server and broadcast IDs are reserved.
        const id=first.length===4?new DataView(first.buffer,first.byteOffset,4).getInt32(0,true):0
        if(id<2){this.close();return}
        this.#id=id
        this.#status=CONNECTED
        this.peer_connected.emit(SERVER)
        // A handler may close the connection or start another one.
        if(this.#socket!==socket)return
      }
      while(socket.get_ready_state()===1&&socket.get_available_packet_count()){
        if(this.get_available_packet_count()>=socket.max_queued_packets)break
        // A slow reader may have packets left from the previous poll. Keep
        // the next message on the socket until it fits in this layer's queue.
        const packet=socket[takePacket](socket.inbound_buffer_size-this.queuedBytes)
        if(!packet?.length)break
        this.pushPacket(packet)
      }
    }finally{this.#polling=false}
  }
  disconnect_peer(id:number,force=false){
    if(id!==SERVER||!this.#socket)return
    if(force)this.close()
    else{
      this.#closing??=Date.now()
      this.#socket.close()
    }
  }
  close(){
    const socket=this.#socket
    this.#socket=null
    this.#closing=undefined
    this.#status=DISCONNECTED
    this.#id=0
    this.clearPackets()
    socket?.close(-1)
  }
}

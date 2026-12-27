import {PacketPeer} from './packet-peer.js'
import {Signal,dispose} from './object.js'

export const DISCONNECTED=0,CONNECTING=1,CONNECTED=2
export const RELIABLE=2,SERVER=1

export abstract class MultiplayerPeer extends PacketPeer {
  readonly peer_connected=new Signal<[number]>(this)
  readonly peer_disconnected=new Signal<[number]>(this)
  transfer_channel=0
  transfer_mode=RELIABLE
  refuse_new_connections=false
  protected target=0
  set_target_peer(id:number){this.target=id}
  set_transfer_channel(channel:number){this.transfer_channel=channel}
  get_transfer_channel(){return this.transfer_channel}
  set_transfer_mode(mode:number){this.transfer_mode=mode}
  get_transfer_mode(){return this.transfer_mode}
  set_refuse_new_connections(enable:boolean){this.refuse_new_connections=enable}
  is_refusing_new_connections(){return this.refuse_new_connections}
  is_server_relay_supported(){return false}
  get_packet_channel(){return 0}
  get_packet_mode(){return RELIABLE}
  get_packet_peer(){return 0}
  get_unique_id(){return 0}
  generate_unique_id(){return 2+Math.floor(Math.random()*0x7ffffffe)}
  get_connection_status(){return DISCONNECTED}
  poll(){}
  close(){}
  disconnect_peer(_peer:number,_force=false){}
  [dispose](){this.close();super[dispose]()}
}

export class OfflineMultiplayerPeer extends MultiplayerPeer {
  readonly $kind='OfflineMultiplayerPeer'
  get_unique_id(){return SERVER}
  get_connection_status(){return CONNECTED}
  protected emptyPacketError(){return 0}
  put_packet(_data:number[]){return 0}
}

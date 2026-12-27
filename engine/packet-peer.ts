import {RefCounted} from './object.js'
import {packedBytes} from './bytes.js'
import {var_to_bytes,bytes_to_var,type DictionaryFactory} from './variant-binary.js'

declare const GDMINI_VARIANT_BINARY:boolean
// The native transport and get_var consume packets without modifying the
// last error of the script-facing get_packet binding.
export const takePacket=/* @__PURE__ */Symbol('takePacket')
type Packet={data:Uint8Array,text:boolean}
export abstract class PacketPeer extends RefCounted {
  readonly #wrap?:DictionaryFactory
  #packets:(Packet|undefined)[]=[]
  #start=0
  #error=0
  #max=8*1024*1024
  protected queuedBytes=0
  protected lastText=false
  constructor(wrap?:DictionaryFactory){super();this.#wrap=wrap}
  get encode_buffer_max_size(){return this.#max}
  set encode_buffer_max_size(bytes:number){
    if(bytes>=1024&&bytes<=256*1024*1024)this.#max=2**Math.ceil(Math.log2(Math.trunc(bytes)))
  }
  get_encode_buffer_max_size(){return this.#max}
  set_encode_buffer_max_size(bytes:number){this.encode_buffer_max_size=bytes}
  get_var(objects=false){
    if(typeof GDMINI_VARIANT_BINARY==='undefined'||GDMINI_VARIANT_BINARY){
      if(objects)return null
      const bytes=this[takePacket]()
      return bytes?bytes_to_var(bytes,this.#wrap):null
    }
    return null
  }
  put_var(value:unknown,objects=false,kind=''){
    if(typeof GDMINI_VARIANT_BINARY==='undefined'||GDMINI_VARIANT_BINARY){
      if(objects)return 31
      let bytes:number[]
      try{bytes=var_to_bytes(value,kind)}catch{return 30}
      return bytes.length>this.#max?6:this.put_packet(bytes)
    }
    return 31
  }
  protected clearPackets(){
    this.#packets=[]
    this.queuedBytes=this.#start=0
    this.lastText=false
  }
  protected pushPacket(data:Uint8Array,text=false){
    this.#packets.push({data,text})
    this.queuedBytes+=data.length
  }
  get_available_packet_count(){return this.#packets.length-this.#start}
  [takePacket](limit=Infinity):Uint8Array|undefined{
    const msg=this.#packets[this.#start]
    if(!msg||msg.data.length>limit)return
    this.#packets[this.#start++]=undefined
    this.queuedBytes-=msg.data.length
    this.lastText=msg.text
    if(this.#start===this.#packets.length||this.#start>=128&&this.#start*2>=this.#packets.length){
      this.#packets=this.#packets.slice(this.#start)
      this.#start=0
    }
    return msg.data
  }
  protected emptyPacketError(){return 2}
  get_packet(){
    const bytes=this[takePacket]()
    this.#error=bytes?0:this.emptyPacketError()
    return packedBytes(bytes)
  }
  get_packet_error(){return this.#error}
  put_packet(data:number[]):number{return data.length?2:0}
}

import type {SceneMultiplayer} from './scene-multiplayer.js'
import type {Node,SceneTree} from './tree.js'
import {CONNECTED,RELIABLE} from './multiplayer-peer.js'
import {utf8Bytes,utf8String} from './bytes.js'
import {packedType} from './value.js'
import {appendBytes,decodeValues,encodeValues,get32,maxCommand,put32} from './rpc-data.js'
import {rpcTable,rpcTarget} from './rpc-methods.js'
import {SceneReplication} from './scene-sync.js'

declare const GDMINI_SCENE_REPLICATION:boolean
const CALL=0,SIMPLIFY=1,CONFIRM=2,SYNC=6
const maxPaths=4096,maxPathBytes=4096
const noMethods='d41d8cd98f00b204e9800998ecf8427e'
type Route={path:string,object:number,checksum:string}
type Outgoing=Route&{id:number,confirmed:boolean,rejected?:boolean}
type Routes={incoming:Map<number,Route>,byPath:Map<string,Route>,outgoing:Map<string,Outgoing>,byId:Map<number,Outgoing>,
             relays?:Map<number,Routes>}
type Send=(to:number,data:number[],mode:number,channel:number)=>number

function relative(path:string){
  return path==='.'||!!path&&path.split('/').every(p=>!!p&&p!=='.'&&p!=='..'&&!p.startsWith('%')&&!/[:\\\x00-\x1f]/.test(p))
}
function pathAt(packet:Uint8Array,offset:number){
  const end=packet.length-1
  if(offset>=end||end-offset>maxPathBytes||packet[end]!==0)return
  try{
    const path=utf8String(packet.subarray(offset,end),true)
    if(relative(path)&&utf8Bytes(path).length===end-offset)return path
  }catch{}
}
function routes():Routes{return {incoming:new Map(),byPath:new Map(),outgoing:new Map(),byId:new Map()}}

// Cache IDs belong to one peer and one SceneMultiplayer root. Resolve the
// node again at use time so reparenting, deletion and API overrides take
// effect before the next packet, including packets already in the queue.
export class SceneRPC {
  readonly sync:SceneReplication|undefined
  tree?:SceneTree
  #routes=new Map<number,Routes>()
  #next=1
  constructor(readonly api:SceneMultiplayer,readonly peers:Set<number>,readonly send:Send,
              private readonly local:(id:number,fn:()=>void)=>void){
    if(typeof GDMINI_SCENE_REPLICATION==='undefined'||GDMINI_SCENE_REPLICATION)this.sync=new SceneReplication(this)
  }
  clear(){this.#routes.clear();this.#next=1;this.sync?.clear()}
  remove(id:number){
    this.#routes.delete(id)
    for(const state of this.#routes.values())state.relays?.delete(id)
    this.sync?.remove(id)
  }
  #peer(id:number){
    let data=this.#routes.get(id)
    if(!data)this.#routes.set(id,data=routes())
    return data
  }
  path(node:Node){
    if(!this.tree||!node.is_inside_tree()||node.get_tree()!==this.tree||node.get_multiplayer()!==this.api)return
    const root=this.api.root_path,path=node.get_path()
    if(!root||path!==root&&!path.startsWith(root+'/'))return
    const rel=path===root?'.':path.slice(root.length+1)
    if(relative(rel)&&utf8Bytes(rel).length<=maxPathBytes)return rel
  }
  #resolve(path:string){
    const root=this.tree?.root?.get_node_or_null(this.api.root_path)
    const node=root?.get_node_or_null(path)
    if(node&&this.path(node)===path&&(rpcTarget(node)||this.sync?.has(node)||this.sync?.spawns?.has(node)))return node
  }
  cached(from:number,id:number|string,relay=0){
    const peer=this.#routes.get(from),data=relay?peer?.relays?.get(relay):peer
    const route=typeof id==='number'?data?.incoming.get(id):data?.byPath.get(id)
    if(!route)return
    const node=this.#resolve(route.path)
    if(node&&node.get_instance_id()===route.object&&(rpcTable(node)?.checksum??noMethods)===route.checksum)return node
  }
  #simplify(from:number,packet:Uint8Array,relay:number){
    if(packet.length<40||packet[33]!==0)return
    const id=get32(packet,34),path=pathAt(packet,38)
    if(!id||id>0x7fffffff||!path)return
    const node=this.#resolve(path)
    if(!node)return
    let state=this.#peer(from)
    if(relay){
      const relays=state.relays??=new Map()
      if(!relays.has(relay))relays.set(relay,routes())
      state=relays.get(relay)!
    }
    if(state.incoming.has(id)||state.incoming.size>=maxPaths)return
    const checksum=rpcTable(node)?.checksum??noMethods
    const match=String.fromCharCode(...packet.subarray(1,33))===checksum
    if(match){
      const route={path,checksum,object:node.get_instance_id()}
      state.incoming.set(id,route)
      state.byPath.set(path,route)
    }else state.byPath.delete(path)
    if(!relay)this.send(from,[CONFIRM,Number(match),...packet.subarray(34,38)],RELIABLE,0)
    return match
  }
  cache(node:Node,to:number){
    const path=this.path(node)
    if(!path||!this.peers.has(to))return
    const state=this.#peer(to),previous=state.outgoing.get(path)
    const checksum=rpcTable(node)?.checksum??noMethods,object=node.get_instance_id()
    if(previous&&previous.object===object&&previous.checksum===checksum)return previous.rejected?undefined:previous
    if(state.outgoing.size>=maxPaths||this.#next>0x7fffffff)return
    const id=this.#next++,packet=[SIMPLIFY,...utf8Bytes(checksum),0]
    put32(packet,id)
    packet.push(...utf8Bytes(path),0)
    if(this.send(to,packet,RELIABLE,0))return
    if(previous)state.byId.delete(previous.id)
    const route={path,object,id,checksum,confirmed:false}
    state.outgoing.set(path,route)
    state.byId.set(id,route)
    return route
  }
  rpc(id:number,target:unknown,name:string,args:unknown[]){
    const peer=this.api.multiplayer_peer
    if(!peer)return 3
    if(!rpcTarget(target)||!this.path(target)||!Number.isInteger(id)||Math.abs(id)>0x7fffffff)return 31
    if(peer.get_connection_status()!==CONNECTED)return 27
    const method=rpcTable(target)?.byName.get(name),self=this.api.get_unique_id()
    if(!method||!method.config.rpc_mode||id===self&&!method.config.call_local||
       !Array.isArray(args)||packedType(args)!==28||args.length<method.minimum||args.length>method.types.length)return 31
    const values=encodeValues(args,method.types,true)
    if(!values)return 30
    if(id!==self&&(id===0||this.peers.has(Math.abs(id)))){
      for(const to of this.peers){
        if((id>0?to!==id:to===-id)||this.sync?.visible(target,to)===false)continue
        const route=this.cache(target,to)
        if(!route)continue
        const width=!route.confirmed||route.id>65535?2:route.id>255?1:0
        const wide=method.id>255
        const packet=[width<<4|(wide?64:0)|(values.raw?128:0)]
        const length=1+(1<<width)+(wide?2:1)+values.bytes.length
        if(width===2)put32(packet,route.confirmed?route.id:length|0x80000000)
        else{
          packet.push(route.id&255)
          if(width)packet.push(route.id>>>8)
        }
        packet.push(method.id&255)
        if(wide)packet.push(method.id>>>8)
        appendBytes(packet,values.bytes)
        if(!route.confirmed)packet.push(...utf8Bytes(route.path),0)
        if(packet.length>maxCommand)return 6
        const error=this.send(to,packet,method.config.transfer_mode??RELIABLE,method.config.channel??0)
        if(error)return error
      }
    }
    if(method.config.call_local&&(id===self||id===0||id<0&&id!==-self))
      this.local(self,()=>{method.invoke.apply(target,args)})
    return 0
  }
  // A WebRTC server validates client-to-client commands against its own
  // linked scene before forwarding. Validation never runs the handler here.
  receive(from:number,packet:Uint8Array,relay=0):boolean|undefined{
    if(packet.length>maxCommand||!this.tree||from===this.api.get_unique_id()||!this.peers.has(from))return
    if(packet[0]===SIMPLIFY)return this.#simplify(from,packet,relay)
    if(packet[0]===CONFIRM){
      if(packet.length!==6||packet[1]>1)return
      if(relay)return !!this.cached(relay,get32(packet,2),from)
      const route=this.#routes.get(from)?.byId.get(get32(packet,2))
      if(route&&!route.rejected){
        route.confirmed=packet[1]===1
        route.rejected=!route.confirmed
      }
      return
    }
    if(packet[0]===4||packet[0]===5){
      if(!relay)this.sync?.spawns?.receive(from,packet)
      return
    }
    if(packet[0]===SYNC||packet[0]===(SYNC|16))return this.sync?.receive(from,packet,relay)
    const meta=packet[0],width=meta>>>4&3,wide=!!(meta&64),raw=!!(meta&128)
    const pos=1+(1<<width),start=pos+(wide?2:1)
    if((meta&15)!==CALL||width===3||start>packet.length)return
    const code=width===2?get32(packet,1):width===1?packet[1]|packet[2]<<8:packet[1]
    const end=code&0x80000000?code&0x7fffffff:packet.length
    if(end<start||end>packet.length)return
    const key=code&0x80000000?pathAt(packet,end):code
    const node=key?this.cached(from,key,relay):undefined
    if(!node)return
    const table=rpcTable(node)
    const method=table?.byId.get(wide?packet[pos]|packet[pos+1]<<8:packet[pos])
    if(!method||!(method.config.rpc_mode===1||method.config.rpc_mode===2&&node.get_multiplayer_authority()===from))return
    const args=decodeValues(packet.subarray(start,end),method.types,table?.wrap,{raw,minimum:method.minimum})
    if(relay)return !!args&&this.sync?.visible(node,relay)!==false
    if(args)method.invoke.apply(node,args)
  }
}

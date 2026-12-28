import type {Node,SceneTree} from './tree.js'
import type {MultiplayerSpawner as Spawner} from './multiplayer-spawner.js'
import type {MultiplayerSynchronizer as Sync} from './multiplayer-synchronizer.js'
import type {SceneRPC} from './scene-rpc.js'
import type {SceneReplication} from './scene-sync.js'
import {alive,CONNECT_ONE_SHOT} from './object.js'
import {RELIABLE} from './multiplayer-peer.js'
import {appendBytes,decodeValues,encodeValues,get32,maxCommand,put32} from './rpc-data.js'
import {utf8Bytes,utf8String} from './bytes.js'

const SPAWN=4,DESPAWN=5,CUSTOM=255,maxObjects=4096,maxSyncs=256,maxName=1024
export const spawnLocal=/* @__PURE__ */Symbol('spawn local')
export const spawnParent=/* @__PURE__ */Symbol('spawn parent')
export const spawnFactory=/* @__PURE__ */Symbol('spawn factory')
export const spawnDictionary=/* @__PURE__ */Symbol('spawn dictionary')
export type LocalSpawn={index:number,data:number[],ready:boolean,release:()=>void}
const systems=/* @__PURE__ */new WeakMap<object,SceneSpawns>()
export function announceSpawn(owner:Spawner,node:Node,source?:LocalSpawn){
  const api=owner.get_multiplayer()
  if(api)systems.get(api)?.announce(owner,node,source)
}

const mounts=/* @__PURE__ */new WeakMap<SceneTree,Set<Spawner>>()
export function mountSpawner(owner:Spawner){
  const tree=owner.get_tree()
  if(!mounts.has(tree))mounts.set(tree,new Set())
  mounts.get(tree)!.add(owner)
  owner.get_multiplayer()
}
export function unmountSpawner(owner:Spawner){mounts.get(owner.get_tree())?.delete(owner)}
export function validSpawnName(name:string){
  return !!name&&!/[.:@/"%\\\x00-\x1f]/.test(name)&&utf8Bytes(name).length+1<=maxName
}
type Sent={owner:Spawner,id:number,source:LocalSpawn,ids:Map<Sync,number>}
type Received={owner:Spawner,node:Node,syncs:number[],release:()=>void}
type Peer={sent:Map<Node,Sent>,received:Map<number,Received>,syncs:Map<number,Sync>}
function peerState():Peer{return {sent:new Map(),received:new Map(),syncs:new Map()}}
const validId=(n:number)=>n>0&&n<0x80000000

// Spawn IDs belong to the authority's session. The high bit stays clear to
// distinguish these from path caches used by static scene synchronizers.
export class SceneSpawns {
  #peers=new Map<number,Peer>()
  #next=0
  #local=new Set<Node>()
  constructor(private readonly rpc:SceneRPC,private readonly replication:SceneReplication,
              private readonly layout:(node:Node,authority:number)=>{syncs:Sync[],slots:{
                type:string,node:Node,read:(n:Node)=>unknown,write:(n:Node,v:any)=>void
              }[]}|undefined){systems.set(rpc.api,this)}
  has(node:Node):node is Spawner{return !!this.rpc.tree&&!!mounts.get(this.rpc.tree)?.has(node as Spawner)}
  #peer(id:number){
    let state=this.#peers.get(id)
    if(!state)this.#peers.set(id,state=peerState())
    return state
  }
  remove(id:number){
    const state=this.#peers.get(id)
    if(!state)return
    this.#peers.delete(id)
    for(const {node,release} of state.received.values()){
      node.tree_exiting.disconnect(release)
      if(node[alive]&&node.is_inside_tree())node.queue_free()
    }
  }
  clear(){
    for(const id of this.#peers.keys())this.remove(id)
    this.#next=0
    this.#local.clear()
  }
  incoming(from:number,id:number){return this.#peers.get(from)?.syncs.get(id)}
  outgoing(peer:number,node:Node,sync:Sync){
    if(this.#local.has(node))return this.#peers.get(peer)?.sent.get(node)?.ids.get(sync)??0
  }
  #spawn(peer:number,state:Peer,owner:Spawner,node:Node,source:LocalSpawn){
    if(state.sent.size>=maxObjects||!validSpawnName(node.name)||!this.rpc.path(node))return
    const route=this.rpc.cache(owner,peer)
    if(!route)return
    const layout=this.layout(node,this.rpc.api.get_unique_id())
    if(!layout||layout.syncs.length>maxSyncs||!validId(this.#next+layout.syncs.length+1))return
    const initial=encodeValues(layout.slots.map(s=>s.read(s.node)),layout.slots.map(s=>s.type))
    if(!initial)return
    const name=utf8Bytes(node.name),id=++this.#next,ids=new Map<Sync,number>()
    const packet=[SPAWN,source.index]
    put32(packet,route.id)
    put32(packet,id)
    put32(packet,layout.syncs.length)
    put32(packet,name.length+1)
    for(const sync of layout.syncs){
      ids.set(sync,++this.#next)
      put32(packet,this.#next)
    }
    appendBytes(packet,name)
    packet.push(0)
    if(source.index===CUSTOM){
      put32(packet,source.data.length)
      appendBytes(packet,source.data)
    }
    if(packet.length+initial.bytes.length>maxCommand)return
    if(!this.rpc.send(peer,appendBytes(packet,initial.bytes),RELIABLE,0))
      state.sent.set(node,{owner,id,source,ids})
  }
  #retire(peer:number,state:Peer,node:Node,id:number){
    const packet=[DESPAWN]
    put32(packet,id)
    if(!this.rpc.send(peer,packet,RELIABLE,0))state.sent.delete(node)
  }
  // Capture initial properties on the authority's ready signal. Later
  // writes in the same frame belong to the first synchronization update.
  announce(owner:Spawner,node:Node,source?:LocalSpawn){
    if(!this.rpc.peers.size||!this.rpc.path(owner)||!owner.is_multiplayer_authority())return
    for(const peer of this.rpc.peers){
      const state=this.#peer(peer)
      const sent=state.sent.get(node)
      if(!source){
        if(sent?.owner===owner)this.#retire(peer,state,node,sent.id)
      }else if(!sent&&this.replication.visible(node,peer))this.#spawn(peer,state,owner,node,source)
    }
  }
  poll(){
    this.#local.clear()
    const owners=this.rpc.tree&&mounts.get(this.rpc.tree)
    for(const owner of owners??[]){
      if(!owner.is_multiplayer_authority()||!this.rpc.path(owner))continue
      for(const node of owner[spawnLocal].keys())this.#local.add(node)
    }
    for(const peer of this.rpc.peers){
      const state=this.#peer(peer)
      // Retire the old identity before reusing a name in the same frame.
      for(const [node,{owner,id,source}] of state.sent){
        if(this.#local.has(node)&&owner[spawnLocal].get(node)===source&&this.replication.visible(node,peer))continue
        this.#retire(peer,state,node,id)
      }
      for(const owner of owners??[]){
        if(!owner.is_multiplayer_authority()||!this.rpc.path(owner))continue
        for(const [node,entry] of owner[spawnLocal]){
          if(entry.ready&&!state.sent.has(node)&&this.replication.visible(node,peer))this.#spawn(peer,state,owner,node,entry)
        }
      }
    }
  }
  #despawn(from:number,state:Peer,id:number){
    const row=state.received.get(id)
    if(!row||!this.has(row.owner)||row.owner.get_multiplayer_authority()!==from||!this.rpc.path(row.owner))return
    const {node,owner,release}=row
    release()
    node.tree_exiting.disconnect(release)
    node.get_parent()?.remove_child(node)
    if(node[alive]){
      node.queue_free()
      owner.despawned.emit(node)
    }
  }
  receive(from:number,packet:Uint8Array){
    const state=this.#peer(from)
    if(packet[0]===DESPAWN){
      if(packet.length===5)this.#despawn(from,state,get32(packet,1))
      return
    }
    if(packet[0]!==SPAWN||packet.length<20||state.received.size>=maxObjects)return
    const index=packet[1],owner=this.rpc.cached(from,get32(packet,2))
    if(!owner||!this.has(owner)||owner.get_multiplayer_authority()!==from)return
    const id=get32(packet,6),n=get32(packet,10),length=get32(packet,14)
    if(!validId(id)||state.received.has(id)||state.syncs.has(id)||n>maxSyncs||length<2||length>maxName||
       18+n*4+length>packet.length||state.syncs.size+n>maxObjects)return
    if(owner.spawn_limit){
      let count=owner[spawnLocal].size
      for(const entry of state.received.values())if(entry.owner===owner)count++
      if(count>=owner.spawn_limit)return
    }
    const ids:number[]=[]
    let pos=18
    for(let i=0;i<n;i++,pos+=4){
      const key=get32(packet,pos)
      if(!validId(key)||key===id||ids.includes(key)||state.syncs.has(key)||state.received.has(key))return
      ids.push(key)
    }
    if(packet[pos+length-1])return
    let name:string
    try{name=utf8String(packet.subarray(pos,pos+length-1),true)}catch{return}
    const parent=owner[spawnParent]()
    if(!validSpawnName(name)||utf8Bytes(name).length!==length-1||!parent||
       !this.rpc.path(parent)||parent.get_node_or_null(name))return
    pos+=length
    let arg:unknown=null
    if(index===CUSTOM){
      if(packet.length-pos<4)return
      const size=get32(packet,pos)
      pos+=4
      if(!size||size>packet.length-pos)return
      const data=decodeValues(packet.subarray(pos,pos+size),['Variant'],owner[spawnDictionary])
      if(!data)return
      arg=data[0]
      pos+=size
    }
    if(!n&&packet.length!==pos)return
    const node=owner[spawnFactory](index,arg)
    if(!node)return
    // A local factory can disconnect, change authority or replace the parent.
    // Check again before admitting a new object to the tree.
    let attached=false
    try{
      node.name=name
      const layout=this.layout(node,from)
      if(!layout||layout.syncs.length!==n)return
      const initial=decodeValues(packet.subarray(pos),layout.slots.map(s=>s.type),owner[spawnDictionary])
      if(!initial)return
      for(let i=0;i<layout.slots.length;i++)layout.slots[i].write(layout.slots[i].node,initial[i])
      if(this.#peers.get(from)!==state||!this.rpc.peers.has(from)||owner.get_multiplayer_authority()!==from||
         owner[spawnParent]()!==parent||!this.rpc.path(parent)||parent.get_node_or_null(name)||
         !this.has(owner)||!this.rpc.path(owner)||node.get_parent()||!node[alive])return
      const release=()=>{
        if(state.received.get(id)?.node!==node)return
        state.received.delete(id)
        for(const key of ids)state.syncs.delete(key)
      }
      state.received.set(id,{owner,node,syncs:ids,release})
      for(let i=0;i<ids.length;i++)state.syncs.set(ids[i],layout.syncs[i])
      node.tree_exiting.connect(release,CONNECT_ONE_SHOT)
      try{parent.add_child(node)}
      catch(error){release();throw error}
      attached=true
      if(state.received.has(id)&&node.get_parent()===parent)owner.spawned.emit(node)
    }finally{
      if(!attached&&node[alive]&&!node.get_parent()&&!node.is_inside_tree())node.free()
    }
  }
}

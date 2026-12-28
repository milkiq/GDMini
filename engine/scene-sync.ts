import type {Node,SceneTree} from './tree.js'
import {SceneSpawns} from './scene-spawn.js'
declare const GDMINI_SCENE_SPAWN:boolean
import type {MultiplayerSynchronizer as Sync} from './multiplayer-synchronizer.js'
import type {SceneRPC} from './scene-rpc.js'
import {appendBytes,decodeValues,encodeValues,get32,maxCommand,put32} from './rpc-data.js'
import {vectorInfo} from './variant-text.js'

const mounted=/* @__PURE__ */new WeakMap<SceneTree,Set<Sync>>()
export const syncDictionary=/* @__PURE__ */Symbol('sync dictionary')
export const configRevision=/* @__PURE__ */Symbol('replication config revision')
export const configPaths=/* @__PURE__ */Symbol('replication paths')
export function mountSynchronizer(sync:Sync){
  const tree=sync.get_tree()
  if(!mounted.has(tree))mounted.set(tree,new Set())
  mounted.get(tree)!.add(sync)
  sync.get_multiplayer()
}
export function unmountSynchronizer(sync:Sync){mounted.get(sync.get_tree())?.delete(sync)}
type Read=(node:Node)=>unknown
type Write=(node:Node,value:unknown)=>void
type Field={type:string,read:Read,write:Write}
type Slot=Field&{node:Node,path:string}
const linkedFields=/* @__PURE__ */Symbol('replicated fields')
export function registerSyncFields(proto:object,rows:([string,string,Read,Write]|[string])[]){
  const fields=new Map<string,Field|null>()
  for(const [key,type,read,write] of rows)fields.set(key,type&&read&&write?{type,read,write}:null)
  Object.defineProperty(proto,linkedFields,{value:fields})
}

// Network packets contain positions in a local config, never property names.
// These native accesses are fixed here, script fields come from generated code.
type Pose=Node&Partial<Record<'position'|'global_position'|'rotation'|'rotation_degrees'|'scale'|'velocity'|
                             'transform'|'global_transform'|'quaternion'|'visible'|'modulate'|'self_modulate',unknown>>
function nativeField(node:Pose,key:string):Field|undefined{
  let read:Read,write:Write
  switch(key){
    case 'position':read=()=>node.position;write=(_,v)=>{node.position=v};break
    case 'global_position':read=()=>node.global_position;write=(_,v)=>{node.global_position=v};break
    case 'rotation':read=()=>node.rotation;write=(_,v)=>{node.rotation=v};break
    case 'rotation_degrees':read=()=>node.rotation_degrees;write=(_,v)=>{node.rotation_degrees=v};break
    case 'scale':read=()=>node.scale;write=(_,v)=>{node.scale=v};break
    case 'velocity':read=()=>node.velocity;write=(_,v)=>{node.velocity=v};break
    case 'transform':read=()=>node.transform;write=(_,v)=>{node.transform=v};break
    case 'global_transform':read=()=>node.global_transform;write=(_,v)=>{node.global_transform=v};break
    case 'quaternion':read=()=>node.quaternion;write=(_,v)=>{node.quaternion=v};break
    case 'visible':read=()=>node.visible;write=(_,v)=>{node.visible=v};break
    case 'modulate':read=()=>node.modulate;write=(_,v)=>{node.modulate=v};break
    case 'self_modulate':read=()=>node.self_modulate;write=(_,v)=>{node.self_modulate=v};break
    default:return
  }
  const v=read(node)
  const type=typeof v==='number'?'float':typeof v==='boolean'?'bool':vectorInfo(v)?.[0]
  if(type)return {type,read,write}
}
type History={last?:number,full?:number,delta?:number,watched?:number[][],config:object,revision:number,root:Node}
function equal(a:number[]|undefined,b:number[]){return a?.length===b.length&&b.every((v,i)=>a[i]===v)}
function flag(mask:ArrayLike<number>,index:number){return mask[index>>3]&(1<<(index&7))}

// A static, per-project field binding is shared by initial spawn data and
// subsequent synchronization packets. The wire never supplies a property path.
function resolveSlots(root:Node,paths:string[],rpc?:SceneRPC,mask?:Uint8Array){
  if(mask)for(let i=paths.length;i<64;i++)if(flag(mask,i))return
  const slots:Slot[]=[]
  for(let i=0;i<paths.length;i++){
    if(mask&&!flag(mask,i))continue
    const [path,key,...extra]=paths[i].split(':')
    if(!key||extra.length||path&&path!=='.'&&path.split('/').some(p=>!p||p==='..'||p==='.'||p.startsWith('%')))return
    const node=root.get_node_or_null(path||'.')
    const resolved=rpc?node&&rpc.path(node):'.'
    if(!node||!resolved)return
    const fields=(node as Node&{[linkedFields]?:Map<string,Field|null>})[linkedFields]
    const item=fields?.has(key)?fields.get(key):nativeField(node,key)
    if(!item)return
    slots.push({...item,node,path:resolved})
  }
  return slots
}

function spawnLayout(root:Node,authority:number){
  const syncs:Sync[]=[],slots:Slot[]=[],stack=[root]
  for(let count=0;stack.length;count++){
    if(count>4096)return
    const node=stack.pop()!
    if(syncDictionary in node&&node.get_multiplayer_authority()===authority){
      const sync=node as Sync
      if(sync.get_node_or_null(sync.root_path)===root){
        const config=sync.replication_config
        if(!config)return
        const paths=config.get_properties().filter(key=>config.property_get_spawn(key))
        const items=resolveSlots(root,paths)
        if(!items||slots.length+items.length>4096)return
        syncs.push(sync)
        slots.push(...items)
      }
    }
    const children=node.get_children(true)
    if(count+children.length+stack.length>4096)return
    for(let i=children.length-1;i>=0;i--)stack.push(children[i])
  }
  return {syncs,slots}
}

export class SceneReplication {
  maxSync=1350
  maxDelta=65535
  #time=0
  #history=new Map<number,WeakMap<Sync,History>>()
  readonly spawns?:SceneSpawns
  constructor(private readonly rpc:SceneRPC){
    if(typeof GDMINI_SCENE_SPAWN==='undefined'||GDMINI_SCENE_SPAWN)this.spawns=new SceneSpawns(rpc,this,spawnLayout)
  }
  clear(){this.#history.clear();this.#time=0;this.spawns?.clear()}
  remove(id:number){this.#history.delete(id);this.spawns?.remove(id)}
  #state(id:number,sync:Sync,root:Node){
    let peers=this.#history.get(id)
    if(!peers)this.#history.set(id,peers=new WeakMap())
    let state=peers.get(sync)
    const config=sync.replication_config!,revision=config[configRevision]
    if(!state||state.config!==config||state.revision!==revision||state.root!==root){
      state={config,revision,root}
      peers.set(sync,state)
    }
    return state
  }
  has(node:Node):node is Sync{
    return !!this.rpc.tree&&!!mounted.get(this.rpc.tree)?.has(node as Sync)
  }
  #root(sync:Sync){
    if(!this.has(sync)||sync.get_multiplayer()!==this.rpc.api||typeof sync.root_path!=='string'||!sync.root_path)return
    const root=sync.get_node_or_null(sync.root_path)
    if(root&&this.rpc.path(root))return root
  }
  visible(node:Node,peer:number){
    let tracked=false
    if(this.rpc.tree)for(const sync of mounted.get(this.rpc.tree)??[]){
      if(this.#root(sync)!==node)continue
      if(sync.public_visibility||sync.get_visibility_for(peer))return true
      tracked=true
    }
    return !tracked
  }
  #slots(sync:Sync,root:Node,delta:boolean,mask?:Uint8Array){
    const config=sync.replication_config
    if(!config)return
    const paths=config[configPaths](delta)
    if(delta&&paths.length>64)return
    const slots=resolveSlots(root,paths,this.rpc,mask)
    return slots?.length?slots:undefined
  }
  #send(sync:Sync,root:Node,id:number,netId:number,time:number,delta:boolean){
    const state=this.#state(id,sync,root)
    const last=delta?state.delta:state.full
    if(last!==undefined&&time-last<1000*(delta?sync.delta_interval:sync.replication_interval))return
    const slots=this.#slots(sync,root,delta)
    if(!slots)return
    const limit=Math.min(delta?this.maxDelta:this.maxSync,maxCommand-17)
    const mask=Array<number>(8).fill(0),bytes:number[]=[],watched:number[][]=[]
    for(let i=0;i<slots.length;i++){
      const {node,type,read}=slots[i]
      const encoded=encodeValues([read(node)],[type])
      if(!encoded)return
      if(delta){
        watched.push(encoded.bytes)
        if(equal(state.watched?.[i],encoded.bytes))continue
        mask[i>>3]|=1<<(i&7)
      }
      if(bytes.length+encoded.bytes.length>limit)return
      appendBytes(bytes,encoded.bytes)
    }
    if(!bytes.length)return
    const packet=delta?[22]:[6,this.#time&255,this.#time>>>8]
    put32(packet,netId)
    if(delta)packet.push(...mask)
    put32(packet,bytes.length)
    if(this.rpc.send(id,appendBytes(packet,bytes),delta?2:0,0))return
    if(delta){state.delta=time;state.watched=watched}
    else state.full=time
  }
  poll(){
    if(!this.rpc.tree||!this.rpc.peers.size)return
    this.spawns?.poll()
    const nodes=mounted.get(this.rpc.tree)
    if(!nodes)return
    this.#time=(this.#time+1)&65535
    const time=Date.now()
    for(const sync of nodes){
      if(!sync.replication_config||!sync.is_multiplayer_authority())continue
      const root=this.#root(sync)
      if(!root)continue
      for(const id of this.rpc.peers){
        if(!sync.public_visibility&&!sync.get_visibility_for(id)){
          this.#history.get(id)?.delete(sync)
          continue
        }
        let networkId=this.spawns?.outgoing(id,root,sync)
        if(networkId===undefined){
          const route=this.rpc.cache(sync,id)
          if(!route?.confirmed)continue
          networkId=route.id|0x80000000
        }
        if(!networkId)continue
        this.#send(sync,root,id,networkId,time,false)
        this.#send(sync,root,id,networkId,time,true)
      }
    }
  }
  #resolve(from:number,id:number,relay=0){
    if(id&0x80000000)return this.rpc.cached(from,id&0x7fffffff,relay)
    if(!relay)return this.spawns?.incoming(from,id)
  }
  receive(from:number,packet:Uint8Array,relay:number):boolean|undefined{
    const delta=packet[0]===22,time=packet[1]|packet[2]<<8
    const limit=delta?this.maxDelta:this.maxSync
    let pos=delta?1:3
    const updates:{sync:Sync,root:Node,slots:Slot[],values:unknown[],id:number,config:object,revision:number}[]=[]
    while(pos<packet.length){
      if(pos+(delta?16:8)>=packet.length||updates.length>=256)return
      const netId=get32(packet,pos)
      pos+=4
      const mask=delta?packet.subarray(pos,pos+8):undefined
      if(delta)pos+=8
      const size=get32(packet,pos)
      pos+=4
      if(!size||size>limit||pos+size>packet.length)return
      const data=packet.subarray(pos,pos+size)
      pos+=size
      const sync=this.#resolve(from,netId,relay)
      if(!sync||!this.has(sync)||sync.get_multiplayer_authority()!==from){
        if(relay)return false
        continue
      }
      const root=this.#root(sync)
      if(!root||relay&&!sync.public_visibility&&!sync.get_visibility_for(relay))return
      const slots=this.#slots(sync,root,delta,mask)
      if(!slots)return
      const values=decodeValues(data,slots.map(s=>s.type),sync[syncDictionary])
      if(!values)return
      const config=sync.replication_config!
      updates.push({sync,root,slots,values,id:netId,config,revision:config[configRevision]})
    }
    if(relay)return updates.length>0
    // Validate every record before committing the packet. A signal can change
    // authority, unload a subtree or disconnect before the next record.
    for(const {sync,root,slots,values,id,config,revision} of updates){
      if(!this.rpc.peers.has(from)||this.#resolve(from,id)!==sync||sync.get_multiplayer_authority()!==from||
         sync.replication_config!==config||sync.replication_config[configRevision]!==revision||
         this.#root(sync)!==root||slots.some(s=>this.rpc.path(s.node)!==s.path))continue
      const state=this.#state(from,sync,root)
      if(!delta){
        if(state.last!==undefined&&((time-state.last-1)&65535)>=32767)continue
        state.last=time
      }
      for(let i=0;i<slots.length;i++)slots[i].write(slots[i].node,values[i])
      if(delta)sync.delta_synchronized.emit()
      else sync.synchronized.emit()
    }
  }
}

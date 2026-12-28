// Shared native behaviour. Only the adapters know the dimensionality.
import {GDWeakReference} from './object.js'
import {entered,leaving,type Node} from './tree.js'

export interface Remote {
  remote_path:string
  use_global_coordinates:boolean
  update_position:boolean
  update_rotation:boolean
  update_scale:boolean
  set_remote_node(path:string):void
  get_remote_node():string
  set_use_global_coordinates(enabled:boolean):void
  get_use_global_coordinates():boolean
  set_update_position(enabled:boolean):void
  get_update_position():boolean
  set_update_rotation(enabled:boolean):void
  get_update_rotation():boolean
  set_update_scale(enabled:boolean):void
  get_update_scale():boolean
  force_update_cache():void
}

type HostNode=Node&{
  set_notify_transform(enabled:boolean):void
  set_notify_local_transform(enabled:boolean):void
  readonly global_transform:unknown
}
type Ctor = new(...args:any[])=>HostNode
interface Adapter<T extends Node> {
  localEvent:35|44
  accepts(node:Node):boolean
  // Return the potential transform parent even when top_level is temporarily set.
  parent(node:Node):Node|null
  write(source:T,target:T,world:boolean,mask:number):void
}

interface Reader {
  owner:Node
  dependsOn(node:Node):boolean
  target():Node|null
}
// An ordinary target has no readers. No per-tick scene search is required.
const readers=/* @__PURE__ */new WeakMap<Node,Set<Reader>>()
// A synchronous recursion guard alone cannot stop cycles across two queued
// global notifications. Include edges via a transform parent of a second link.
function wouldLoop(source:Node,target:Node){
  if(!readers.has(target))return false
  const stack=[target],seen=new Set<Node>()
  while(stack.length){
    const n=stack.pop()!
    if(seen.has(n))continue
    seen.add(n)
    const set=readers.get(n)
    if(set)for(const reader of set){
      if(!reader.dependsOn(n))continue
      if(reader.owner===source)return true
      const next=reader.target()
      if(next)stack.push(next)
    }
  }
  return false
}

export function remoteTransform<T extends Ctor>(Base:T,h:Adapter<InstanceType<T>>):
    T & (new(...args:any[])=>Remote){
  type Host=InstanceType<T>
  return class RemoteNode extends Base {
    #path=''
    #mask=7
    #world=true
    #busy=false
    #cache:GDWeakReference|null=null
    #reader:Reader={
      owner:this,
      dependsOn:node=>{
        if(this===node)return true
        if(!this.#world)return false
        for(let p:Node|null=this;p;p=h.parent(p)){
          if(p===node)return true
          if((p as Node&{top_level?:boolean}).top_level)return false
        }
        return false
      },
      target:()=>this.#target(),
    }
    constructor(...args:any[]){
      super(...args)
      this.set_notify_transform(true)
    }
    override [entered](){
      super[entered]()
      this.force_update_cache()
      for(let n:Node|null=this;n;n=h.parent(n)){
        let set=readers.get(n)
        if(!set)readers.set(n,set=new Set())
        set.add(this.#reader)
      }
    }
    override [leaving](){
      for(let n:Node|null=this;n;n=h.parent(n)){
        const set=readers.get(n)
        if(set?.delete(this.#reader)&&!set.size)readers.delete(n)
      }
      this.#cache=null
      super[leaving]()
    }
    _notification(what:number){
      if(what===2000||what===h.localEvent||what===2001)this.#push(what===2001)
    }
    get remote_path(){return this.#path}
    set remote_path(path:string){
      if(this.#path===path)return
      this.#path=path
      if(this.is_inside_tree()){
        this.force_update_cache()
        this.#push()
      }
    }
    get use_global_coordinates(){return this.#world}
    set use_global_coordinates(world:boolean){
      if(this.#world===world)return
      this.#world=world
      this.set_notify_transform(world)
      this.set_notify_local_transform(!world)
      this.#push()
    }
    #toggle(bit:number,enabled:boolean){
      const next=enabled?this.#mask|bit:this.#mask&~bit
      if(next===this.#mask)return
      this.#mask=next
      this.#push()
    }
    get update_position(){return !!(this.#mask&1)}
    set update_position(on:boolean){this.#toggle(1,on)}
    get update_rotation(){return !!(this.#mask&2)}
    set update_rotation(on:boolean){this.#toggle(2,on)}
    get update_scale(){return !!(this.#mask&4)}
    set update_scale(on:boolean){this.#toggle(4,on)}
    get_remote_node(){return this.remote_path}
    set_remote_node(path:string){this.remote_path=path}
    get_use_global_coordinates(){return this.use_global_coordinates}
    set_use_global_coordinates(on:boolean){this.use_global_coordinates=on}
    get_update_position(){return this.update_position}
    set_update_position(on:boolean){this.update_position=on}
    get_update_rotation(){return this.update_rotation}
    set_update_rotation(on:boolean){this.update_rotation=on}
    get_update_scale(){return this.update_scale}
    set_update_scale(on:boolean){this.update_scale=on}
    force_update_cache(){
      const node=this.get_node_or_null(this.#path)
      this.#cache=node&&h.accepts(node)&&!this.#invalid(node)?new GDWeakReference(node):null
    }
    #invalid(node:Node){
      return node===this||this.is_ancestor_of(node)||node.is_ancestor_of(this)
    }
    #target(){
      const n=this.#cache?.get_ref() as Node|null|undefined
      return n?.is_inside_tree()&&!this.#invalid(n)?n:null
    }
    #push(reset=false){
      if(this.#busy||!this.is_inside_tree())return
      const n=this.#target()
      if(!n)return
      if(wouldLoop(this,n)){
        // Keep global 2D observation armed if the user later breaks this cycle.
        if(this.#world&&h.localEvent===35)void this.global_transform
        return
      }
      this.#busy=true
      try{
        h.write(this as unknown as Host,n as Host,this.#world,this.#mask)
        if(reset&&n.is_inside_tree())n.reset_physics_interpolation?.()
      }finally{this.#busy=false}
    }
  }
}

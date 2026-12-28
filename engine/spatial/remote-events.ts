import {canvasTransforms,entered,leaving,type Node} from '../tree.js'

export interface SpatialNotifications {
  top_level:boolean
  set_notify_transform(on:boolean):void
  set_notify_local_transform(on:boolean):void
  is_transform_notification_enabled():boolean
  is_local_transform_notification_enabled():boolean
  force_update_transform():void
}

type Host=Node&SpatialNotifications
type Reader=(changed:Node)=>void
const observers=/* @__PURE__ */new WeakMap<Node,Set<Reader>>()
const armed=/* @__PURE__ */new WeakSet<Node>()

// A 2D global transform stays dirty until it is read. 3D has no such latch.
export function readSpatialCanvas(n:Node){armed.add(n)}
function queue(n:Node){
  if('_notification' in n)(n.get_tree()[canvasTransforms]??=new Set()).add(n)
}

export function spatialPoseChanged(n:Host,local:35|44){
  const set=observers.get(n)
  if(set)for(const read of set)read(n)
  if((local===44||n.is_inside_tree())&&n.is_local_transform_notification_enabled()&&'_notification' in n)
    n.notification(local)
}

// Spatial nodes share the SceneTree queue with CanvasItem. A change visits
// only observers registered on that ancestor, never a whole unobserved subtree.
export function spatialNotifying<C extends new(...args:any[])=>Node>(
  Base:C,local:35|44,parent:(node:Node)=>Node|null,
):C & (new(...args:any[])=>SpatialNotifications){
  return class Notifying extends Base{
    #local=false
    #global=false
    #top=false
    #read?:Reader
    get top_level(){return this.#top}
    set top_level(on:boolean){
      if(this.#top===on)return
      if(local===35){
        this.#top=on
        spatialPoseChanged(this,35)
        return
      }
      const node=this as Node&{global_transform?:unknown}
      const world=this.is_inside_tree()?node.global_transform:undefined
      this.#top=on
      if(world!==undefined)node.global_transform=world
    }
    #observe(on:boolean){
      if(on){
        this.#read??=(changed:Node)=>{
          for(let n:Node|null=this;n;n=parent(n)){
            if(n===changed){
              if(local===44||armed.delete(this))queue(this)
              return
            }
            if((n as Host).top_level)return
          }
        }
      }
      if(!this.#read)return
      for(let n:Node|null=this;n;n=parent(n)){
        let set=observers.get(n)
        if(on){
          if(!set)observers.set(n,set=new Set())
          set.add(this.#read)
        }else if(set?.delete(this.#read)&&!set.size)observers.delete(n)
      }
    }
    override [entered](){
      super[entered]()
      if(local===35)armed.delete(this)
      if(this.#global)this.#observe(true)
      if(local===35||this.#global)queue(this)
    }
    override [leaving](){
      if(this.#global)this.#observe(false)
      this.get_tree()[canvasTransforms]?.delete(this)
      super[leaving]()
    }
    set_notify_transform(on:boolean){
      if(this.#global===on)return
      this.#global=on
      if(this.is_inside_tree()){
        this.#observe(on)
        if(local===35&&on)armed.add(this)
      }
    }
    set_notify_local_transform(on:boolean){this.#local=on}
    is_transform_notification_enabled(){return this.#global}
    is_local_transform_notification_enabled(){return this.#local}
    force_update_transform(){
      if(this.is_inside_tree()&&this.get_tree()[canvasTransforms]?.delete(this))this.notification(2000)
    }
  }
}

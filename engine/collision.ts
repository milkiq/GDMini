import {Node2D,observeTransform} from './canvas.js'
import {Signal,type GDObject} from './object.js'
import {compose32,Transform2D} from './affine.js'
import {ContactShape,type OneWayOptions} from './one-way.js'
import {objectRID} from './variants.js'
import {childrenOf,colliderMarker,effectiveMode,entered,leaving,processingChanged,type Node,type SceneTree} from './tree.js'
import type {PointerEvent2D} from './ports.js'
import {markPacked,type Vector2} from './value.js'
import type {Shape2D} from './rectangle.js'
function bit(index:number){
  if(!Number.isInteger(index)||index<1||index>32)throw RangeError('Collision bit must be in 1..32')
  return 1<<(index-1)
}
function flags(n:number){
  if(!Number.isInteger(n)||n<-2147483648||n>0xffffffff)throw RangeError('Invalid collision flags')
  return n>>>0
}
declare const GDMINI_PICKING:boolean
class Pickable extends Node2D {
  readonly input_event=new Signal<[Node,PointerEvent2D,number]>(this)
  readonly mouse_entered=new Signal(this)
  readonly mouse_exited=new Signal(this)
  readonly mouse_shape_entered=new Signal<[number]>(this)
  readonly mouse_shape_exited=new Signal<[number]>(this)
  _input_event(_viewport:Node,_event:PointerEvent2D,_shape:number):void{}
  _mouse_enter():void{}
  _mouse_exit():void{}
  _mouse_shape_enter(_index:number):void{}
  _mouse_shape_exit(_index:number):void{}
}
const CollisionBase=(typeof GDMINI_PICKING==='undefined'||GDMINI_PICKING?Pickable:Node2D) as typeof Pickable
declare const GDMINI_SHAPE_OWNERS:boolean
// A regular internal method lets esbuild drop unused classes in ES2015
// bundles. A computed Symbol key retains the downlevel class initializer.
export const ownerShapes='$ownerShapes'
type Owner=OneWayOptions&{disabled:boolean;[ownerShapes]():readonly Shape2D[]}
type Entry={id:number;node:Owner;items:readonly Shape2D[];first:number}
declare const GDMINI_MUTABLE_OWNERS:boolean


// Removing a proxy is synchronous. New and re-enabled server shapes first
// enter the broad phase when motion testing flushes pending geometry, or
// after the current physics callback queue drains.
const pendingShapes=new WeakMap<Node2D,Set<number>>()
const batches=new WeakMap<SceneTree,Set<Node2D>>()
export function flushShapes(tree:SceneTree){
  const batch=batches.get(tree)
  if(!batch)return
  for(const owner of batch)pendingShapes.delete(owner)
  batches.delete(tree)
}
export function activateShape(owner:Node2D,body=owner,key=-1){
  if(!body.is_inside_tree()||!body.get_tree().inPhysics)return
  let pending=pendingShapes.get(owner)
  if(!pending){
    pendingShapes.set(owner,pending=new Set())
    const tree=body.get_tree()
    let batch=batches.get(tree)
    if(!batch){
      batches.set(tree,batch=new Set())
      tree.defer(()=>flushShapes(tree))
    }
    batch.add(owner)
  }
  pending.add(key)
}
export function pendingShape(owner:Node2D,key=-1){
  const pending=pendingShapes.get(owner)
  return !!pending&&(pending.has(-1)||pending.has(key))
}

// Server owner properties are independent from the node's inspector
// properties. A private slot overlays them only after the first explicit
// shape-owner edit. It never becomes a visible child in the scene tree.
export class ShapeSlot extends ContactShape {
  private custom?:Shape2D[]
  private placement?:Transform2D
  private slotDisabled?:boolean
  readonly order:number[]=[]
  readonly indices:number[]=[]
  oneWayEnd=Infinity
  constructor(readonly body:Node2D,readonly exposed:GDObject|null,readonly source?:Owner){
    super()
    this.one_way_collision=source?.one_way_collision??false
    this.one_way_collision_margin=source?.one_way_collision_margin??0
    if(source?.one_way_collision_direction)this.one_way_collision_direction=source.one_way_collision_direction
  }
  get disabled(){return this.slotDisabled??this.source?.disabled??false}
  set disabled(value:boolean){
    if(this.disabled&&!value)activateShape(this,this.body)
    this.slotDisabled=value
  }
  override get transform(){return this.placement??this.source?.transform??Transform2D.IDENTITY}
  override set transform(value:Transform2D){this.placement=value}
  override globalMatrix(){return compose32(this.body.globalMatrix(),this.transform.affine)}
  override oneWayAt(index:number){
    return this.one_way_collision&&this.order[this.indices.indexOf(index)]<this.oneWayEnd
  }
  $ownerShapes():readonly Shape2D[]{return this.custom??this.source?.[ownerShapes]()??[]}
  editableShapes(){
    if(!this.custom)this.custom=this[ownerShapes]().slice()
    return this.custom
  }
}
export function shapeObject(node:Node2D|null){return (typeof GDMINI_MUTABLE_OWNERS==='undefined'||GDMINI_MUTABLE_OWNERS)&&node instanceof ShapeSlot?node.exposed:node}
class ShapeOwners extends CollisionBase {
  #ids=new WeakMap<Owner,number>()
  #next=0
  #sequence=0
  #slots?:Map<number,ShapeSlot>
  #removed?:WeakSet<Owner>
  #entries(){
    const entries:Entry[]=[]
    let first=0
    for(const child of childrenOf(this)){
      if(!(ownerShapes in child))continue
      const owner=child as Owner
      if(this.#removed?.has(owner))continue
      let id=this.#ids.get(owner)
      if(id===undefined){id=this.#next++;this.#ids.set(owner,id)}
      let node:Owner=owner
      if((typeof GDMINI_MUTABLE_OWNERS==='undefined'||GDMINI_MUTABLE_OWNERS)&&this.#slots){
        let slot=this.#slots.get(id)
        if(!slot)this.#slots.set(id,slot=new ShapeSlot(this,owner,owner))
        node=slot
      }
      const items=node[ownerShapes]()
      entries.push({id,node,items,first})
      first+=items.length
    }
    if((typeof GDMINI_MUTABLE_OWNERS==='undefined'||GDMINI_MUTABLE_OWNERS)&&this.#slots){
      const shapes:{slot:ShapeSlot;local:number;order:number}[]=[]
      for(const [id,slot] of this.#slots){
        if(slot.source&&slot.source.get_parent()!==this){this.#slots.delete(id);continue}
        const items=slot[ownerShapes]()
        if(!slot.source){entries.push({id,node:slot,items,first});first+=items.length}
        slot.order.length=slot.indices.length=items.length
        for(let i=0;i<items.length;i++){
          const order=slot.order[i]??(slot.order[i]=this.#sequence++)
          shapes.push({slot,local:i,order})
        }
      }
      shapes.sort((a,b)=>a.order-b.order).forEach(({slot,local},index)=>{slot.indices[local]=index})
      entries.sort((a,b)=>a.id-b.id)
    }
    return entries
  }
  #entry(id:number){
    const owner=this.#entries().find(e=>e.id===id)
    if(!owner)throw RangeError('Invalid collision shape owner')
    return owner
  }
  #slot(id:number){
    this.#slots??=new Map()
    this.#entry(id)
    return this.#slots.get(id)!
  }
  $activeSlots(){return this.#slots?this.#entries().map(e=>e.node):undefined}
  create_shape_owner(owner:GDObject|null){
    this.#slots??=new Map()
    this.#entries()
    const id=this.#next++
    this.#slots.set(id,new ShapeSlot(this,owner))
    return id
  }
  remove_shape_owner(id:number){
    const slot=this.#slot(id)
    if(slot.source)(this.#removed??=new WeakSet()).add(slot.source)
    this.#slots!.delete(id)
    if(id===this.#next-1)this.#next=Math.max(-1,...this.#slots!.keys())+1
  }
  get_shape_owners(){return markPacked(this.#entries().map(e=>e.id),30)}
  shape_find_owner(index:number){
    return this.#entries().find(e=>(typeof GDMINI_MUTABLE_OWNERS==='undefined'||GDMINI_MUTABLE_OWNERS)&&e.node instanceof ShapeSlot?
      e.node.indices.includes(index):index>=e.first&&index<e.first+e.items.length)?.id??-1
  }
  shape_owner_get_owner(id:number){return shapeObject(this.#entry(id).node)}
  shape_owner_get_transform(id:number){return this.#entry(id).node.transform}
  shape_owner_set_transform(id:number,v:Transform2D){this.#slot(id).transform=v}
  is_shape_owner_disabled(id:number){return this.#entry(id).node.disabled}
  shape_owner_set_disabled(id:number,v:boolean){this.#slot(id).disabled=v}
  is_shape_owner_one_way_collision_enabled(id:number){return this.#entry(id).node.one_way_collision}
  shape_owner_set_one_way_collision(id:number,v:boolean){
    const slot=this.#slot(id)
    slot.one_way_collision=v;slot.oneWayEnd=Infinity
  }
  get_shape_owner_one_way_collision_margin(id:number){return this.#entry(id).node.one_way_collision_margin}
  shape_owner_set_one_way_collision_margin(id:number,v:number){
    const slot=this.#slot(id)
    slot.one_way_collision_margin=v;slot.oneWayEnd=Infinity
  }
  get_shape_owner_one_way_collision_direction(id:number){return this.#entry(id).node.one_way_collision_direction}
  shape_owner_set_one_way_collision_direction(id:number,v:Vector2){
    const slot=this.#slot(id)
    slot.one_way_collision_direction=v;slot.oneWayEnd=Infinity
  }
  shape_owner_add_shape(id:number,shape:Shape2D){
    const slot=this.#slot(id)
    slot.editableShapes().push(shape)
    const order=this.#sequence++
    slot.order.push(order)
    // A new server shape inherits the transform and disabled flag. Godot
    // applies one-way settings only to shapes present when a setter runs.
    slot.oneWayEnd=Math.min(slot.oneWayEnd,order)
    activateShape(slot,this,order)
  }
  shape_owner_remove_shape(id:number,index:number){
    const slot=this.#slot(id),items=slot.editableShapes()
    if(index<0||index>=items.length)throw RangeError('Invalid shape index')
    items.splice(index,1)
    slot.order.splice(index,1)
  }
  shape_owner_clear_shapes(id:number){
    const slot=this.#slot(id)
    slot.editableShapes().length=slot.order.length=0
  }
  shape_owner_get_shape_count(id:number){return this.#entry(id).items.length}
  shape_owner_get_shape(id:number,index:number){return this.#entry(id).items[index]??null}
  shape_owner_get_shape_index(id:number,index:number){
    const entry=this.#entry(id)
    if((typeof GDMINI_MUTABLE_OWNERS==='undefined'||GDMINI_MUTABLE_OWNERS)&&entry.node instanceof ShapeSlot)return entry.node.indices[index]??-1
    return index>=0&&index<entry.items.length?entry.first+index:-1
  }
}
const OwnerBase=(typeof GDMINI_SHAPE_OWNERS==='undefined'||GDMINI_SHAPE_OWNERS?ShapeOwners:CollisionBase) as typeof ShapeOwners
export function shapeChildren(body:Node2D){
  if((typeof GDMINI_MUTABLE_OWNERS==='undefined'||GDMINI_MUTABLE_OWNERS)&&body instanceof ShapeOwners)return body.$activeSlots()??childrenOf(body)
  return childrenOf(body)
}
declare const GDMINI_COLLISION_PRIORITY:boolean
class Prioritized extends OwnerBase {
  #priority=1
  $serverPriority=1
  get collision_priority(){return this.#priority}
  set collision_priority(value:number){
    if(!(value>0&&Number.isFinite(Math.fround(value))))throw RangeError('Invalid collision priority')
    this.$serverPriority=this.#priority=Math.fround(value)
  }
  set_collision_priority(value:number){this.collision_priority=value}
  get_collision_priority(){return this.collision_priority}
}
const PriorityBase=(typeof GDMINI_COLLISION_PRIORITY==='undefined'||GDMINI_COLLISION_PRIORITY?
  Prioritized:OwnerBase) as typeof Prioritized
declare const GDMINI_COLLISION_DISABLE_MODE:boolean
class ProcessAware extends PriorityBase {
  #disabledMode=0
  // Active is also the behavior of DISABLE_MODE_KEEP_ACTIVE.
  $physicsMode=2
  get disable_mode(){return this.#disabledMode}
  set disable_mode(value:number){
    if(!Number.isInteger(value)||value<0||value>2)throw RangeError('Invalid collision disable mode')
    this.#disabledMode=value
    if(this.is_inside_tree())this.$updateMode()
  }
  set_disable_mode(value:number){this.disable_mode=value}
  get_disable_mode(){return this.disable_mode}
  protected $physicsChanged(_mode:number){}
  protected $updateMode=()=>{
    const next=effectiveMode(this)===4?this.#disabledMode:2
    if(next===this.$physicsMode)return
    this.$physicsMode=next
    this.$physicsChanged(next)
  }
}
const ProcessBase=(typeof GDMINI_COLLISION_DISABLE_MODE==='undefined'||GDMINI_COLLISION_DISABLE_MODE?
  ProcessAware:PriorityBase) as typeof ProcessAware
export abstract class CollisionObject2D extends ProcessBase {
  constructor(){super();observeTransform(this)}
  override [entered](){
    super[entered]()
    if(typeof GDMINI_COLLISION_DISABLE_MODE==='undefined'||GDMINI_COLLISION_DISABLE_MODE){
      const tree=this.get_tree()
      ;(tree[processingChanged]??=new Set()).add(this.$updateMode)
      this.$updateMode()
    }
  }
  override [leaving](){
    if(typeof GDMINI_COLLISION_DISABLE_MODE==='undefined'||GDMINI_COLLISION_DISABLE_MODE)
      this.get_tree()[processingChanged]?.delete(this.$updateMode)
    super[leaving]()
  }
  get [colliderMarker]():true{return true}
  get_rid(){return objectRID(this)}
  input_pickable=true
  set_pickable(value:boolean){this.input_pickable=value}
  is_pickable(){return this.input_pickable}
  #layer=1
  #mask=1
  get collision_layer(){return this.#layer}
  set collision_layer(value:number){this.#layer=flags(value)}
  get collision_mask(){return this.#mask}
  set collision_mask(value:number){this.#mask=flags(value)}
  set_collision_mask(value:number){this.collision_mask=value}
  get_collision_mask(){return this.collision_mask}
  set_collision_layer(value:number){this.collision_layer=value}
  get_collision_layer(){return this.collision_layer}
  get_collision_layer_value(index:number){return !!(this.#layer&bit(index))}
  set_collision_layer_value(index:number,value:boolean){
    this.collision_layer=value?this.#layer|bit(index):this.#layer&~bit(index)
  }
  get_collision_mask_value(index:number){return !!(this.#mask&bit(index))}
  set_collision_mask_value(index:number,value:boolean){
    this.collision_mask=value?this.#mask|bit(index):this.#mask&~bit(index)
  }
}

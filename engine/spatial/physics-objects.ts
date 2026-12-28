import {entered,leaving,childrenOf} from '../tree.js'
import {Signal,alive} from '../object.js'
import {Vector3} from '../value.js'
import type {World} from './contracts.js'
import {DataObject} from './resources.js'
import {Node3D} from './nodes.js'
import {Plane,RID,Transform3D,one,up,minus,normalized,times,length} from './math.js'
import {solid,zero,type Solid} from './physics-geometry.js'

import {accessors} from './accessors.js'
export {accessors}
export function layerBit(layer:number){
  if(!Number.isInteger(layer)||layer<1||layer>32)throw RangeError('Expected a collision layer between 1 and 32')
  return 1<<(layer-1)
}
export function layerSet(mask:number,layer:number,enabled:boolean){
  const bit=layerBit(layer)
  return (enabled?mask|bit:mask&~bit)>>>0
}
export const emptyRID=new RID()
export const shapeByRID=new WeakMap<RID,Shape>()

export class Shape extends DataObject {
  readonly $rid=new RID(this.get_instance_id())
  size=one
  plane=new Plane(up)
  points:Vector3[]=[]
  margin=.04
  custom_solver_bias=0
  private $radius=.5
  private $height=2
  constructor(world:World,type:string){
    super(world,type)
    shapeByRID.set(this.$rid,this)
  }
  get radius(){return this.$radius}
  set radius(v:number){
    if(v<0)return
    this.$radius=v
    if(this.$kind==='CapsuleShape3D')this.$height=Math.max(2*v,this.height)
  }
  get height(){return this.$height}
  set height(v:number){
    if(v<0)return
    this.$height=v
    if(this.$kind==='CapsuleShape3D')this.$radius=Math.min(v/2,this.radius)
  }
  get mid_height(){return this.height-2*this.radius}
  set mid_height(v:number){if(v>=0)this.height=v+2*this.radius}
  get_rid(){return this.$rid}
  duplicate(){
    const copy=super.duplicate() as Shape
    copy.radius=this.radius;copy.height=this.height;copy.points=this.points.slice()
    return copy
  }
}
accessors(Shape,'size plane points radius height mid_height margin custom_solver_bias')

export class PhysicsMaterial extends DataObject {
  friction=1
  rough=false
  bounce=0
  absorbent=false
}
accessors(PhysicsMaterial,'friction rough:is_rough bounce absorbent:is_absorbent')

export class CollisionShape extends Node3D {
  shape:Shape|null=null
  disabled=false
}
accessors(CollisionShape,'shape disabled:is_disabled')

type Owner={owner:any,transform:Transform3D,disabled:boolean,shapes:Shape[],child?:CollisionShape}
// A server-owned static collider (CSG) keeps the original geometry node
// as the query result without exposing CollisionObject3D's shape-owner API.
export type Collider=Node3D&Pick<CollisionObject,'$area'|'$rid'|'$placed'|'$queryPose'|
  '$velocityAt'|'$angularVelocity'|'collision_layer'|'collision_mask'>
export interface Placed {
  body:Collider
  rid:RID
  owner:any
  index:number
  solid:Solid
}

export class CollisionObject extends Node3D {
  $queryPose?:Transform3D
  readonly $rid=new RID(this.get_instance_id())
  collision_layer=1
  collision_mask=1
  collision_priority=1
  disable_mode=0
  input_ray_pickable=true
  input_capture_on_drag=false
  readonly input_event=new Signal<[Node3D,unknown,Vector3,Vector3,number]>(this)
  readonly mouse_entered=new Signal(this)
  readonly mouse_exited=new Signal(this)
  private $owners=new Map<number,Owner>()
  private $children=new Map<CollisionShape,number>()
  private $serial=0
  get $area(){return this.$kind==='Area3D'}
  get $active(){
    if(this.disable_mode!==0)return true
    for(let p:Node3D|null=this;p;p=p.get_parent_node_3d()){
      if(p.process_mode)return p.process_mode!==4
    }
    return true
  }
  [entered](){this.$world.physics!.add(this)}
  [leaving](){this.$world.physics!.remove(this)}
  get_rid(){return this.$rid}
  set_collision_layer_value(layer:number,v:boolean){this.collision_layer=layerSet(this.collision_layer,layer,v)}
  set_collision_mask_value(layer:number,v:boolean){this.collision_mask=layerSet(this.collision_mask,layer,v)}
  get_collision_layer_value(layer:number){return !!(this.collision_layer&layerBit(layer))}
  get_collision_mask_value(layer:number){return !!(this.collision_mask&layerBit(layer))}
  // Shape indices are dense, even when an owner is disabled. Owner IDs remain
  // stable when a sibling is removed or the node temporarily leaves the tree.
  private $syncOwners(){
    for(const [node,id] of this.$children)if(node.get_parent()!==this){
      this.$children.delete(node);this.$owners.delete(id)
    }
    for(const node of childrenOf(this))if(node instanceof CollisionShape){
      let id=this.$children.get(node)
      if(id===undefined){
        id=this.create_shape_owner(node)
        this.$children.set(node,id)
        this.$owners.get(id)!.child=node
      }
      const item=this.$owners.get(id)!
      item.transform=node.transform;item.disabled=node.disabled
      if(item.shapes[0]!==node.shape)item.shapes=node.shape?[node.shape]:[]
    }
    return this.$owners
  }
  create_shape_owner(owner:any){
    const id=this.$serial++
    this.$owners.set(id,{owner,transform:new Transform3D(),disabled:false,shapes:[]})
    return id
  }
  remove_shape_owner(id:number){
    const node=this.$owners.get(id)?.child
    if(node)this.$children.delete(node)
    this.$owners.delete(id)
  }
  get_shape_owners(){return [...this.$syncOwners().keys()]}
  shape_find_owner(index:number){
    for(const [id,item] of this.$syncOwners()){
      if(index>=0&&index<item.shapes.length)return id
      index-=item.shapes.length
    }
    return -1
  }
  private $lookup(id:number){
    const owner=this.$syncOwners().get(id)
    if(!owner)throw RangeError('Unknown shape owner '+id)
    return owner
  }
  shape_owner_get_owner(id:number){return this.$lookup(id).owner}
  shape_owner_get_transform(id:number){return this.$lookup(id).transform}
  shape_owner_set_transform(id:number,t:Transform3D){
    const item=this.$lookup(id)
    if(item.child)item.child.transform=t
    item.transform=t
  }
  shape_owner_set_disabled(id:number,v:boolean){
    const item=this.$lookup(id)
    if(item.child)item.child.disabled=v
    item.disabled=v
  }
  is_shape_owner_disabled(id:number){return this.$lookup(id).disabled}
  shape_owner_get_shape(id:number,index:number){return this.$lookup(id).shapes[index]??null}
  shape_owner_get_shape_count(id:number){return this.$lookup(id).shapes.length}
  shape_owner_get_shape_index(id:number,index:number){
    let start=0
    for(const [key,item] of this.$syncOwners()){
      if(key===id)return index>=0&&index<item.shapes.length?start+index:-1
      start+=item.shapes.length
    }
    return -1
  }
  shape_owner_add_shape(id:number,shape:Shape){this.$lookup(id).shapes.push(shape)}
  shape_owner_remove_shape(id:number,index:number){this.$lookup(id).shapes.splice(index,1)}
  shape_owner_clear_shapes(id:number){this.$lookup(id).shapes.length=0}
  $placed(pose=this.$queryPose??this.global_transform):Placed[]{
    const out:Placed[]=[]
    if(!this.$active)return out
    let index=0
    for(const owner of this.$syncOwners().values()){
      if(owner.disabled){index+=owner.shapes.length;continue}
      const transform=pose.compose(owner.transform)
      for(const shape of owner.shapes){
        const geometry=solid(shape,transform)
        if(geometry)out.push({body:this,rid:this.$rid,owner:owner.owner,index,solid:geometry})
        index++
      }
    }
    return out
  }
  $velocityAt(_worldPoint:Vector3){return zero}
  $angularVelocity(){return zero}
}
accessors(CollisionObject,`collision_layer collision_mask collision_priority disable_mode
  input_ray_pickable:is_ray_pickable:set_ray_pickable input_capture_on_drag:get_capture_input_on_drag:set_capture_input_on_drag`)

type Pair=[RID,number,number]
export type Overlaps=Map<Collider,Map<string,Pair>>
type ShapeEvent=[RID,Collider,number,number]
export class Area extends CollisionObject {
  audio_bus_override=false
  audio_bus_name='Master'
  private $monitoring=true
  monitorable=true
  priority=0
  gravity_space_override=0
  gravity_point=false
  gravity_point_unit_distance=0
  gravity_point_center=new Vector3(0,-1,0)
  gravity_direction=new Vector3(0,-1,0)
  gravity=9.8
  linear_damp_space_override=0
  linear_damp=.1
  angular_damp_space_override=0
  angular_damp=.1
  readonly body_entered=new Signal<[Collider]>(this)
  readonly body_exited=new Signal<[Collider]>(this)
  readonly body_shape_entered=new Signal<ShapeEvent>(this)
  readonly body_shape_exited=new Signal<ShapeEvent>(this)
  readonly area_entered=new Signal<[Collider]>(this)
  readonly area_exited=new Signal<[Collider]>(this)
  readonly area_shape_entered=new Signal<ShapeEvent>(this)
  readonly area_shape_exited=new Signal<ShapeEvent>(this)
  private $seen:Overlaps=new Map()
  $next:Overlaps=new Map()
  get monitoring(){return this.$monitoring}
  set monitoring(v:boolean){
    this.$monitoring=v
    if(!v)this.$clear()
  }
  get_overlapping_bodies(){return [...this.$seen.keys()].filter(b=>!b.$area)}
  get_overlapping_areas(){return [...this.$seen.keys()].filter(b=>b.$area)}
  has_overlapping_bodies(){return this.get_overlapping_bodies().length>0}
  has_overlapping_areas(){return this.get_overlapping_areas().length>0}
  overlaps_body(b:Collider){return !!b&&!b.$area&&this.$seen.has(b)}
  overlaps_area(b:Collider){return !!b&&b.$area&&this.$seen.has(b)}
  $gravityAt(position:Vector3){
    if(!this.gravity_point)return times(this.gravity_direction,this.gravity)
    const delta=minus(this.to_global(this.gravity_point_center),position),d=length(delta)
    const unit=this.gravity_point_unit_distance
    return d?times(normalized(delta),this.gravity*(unit>0?(unit/d)**2:1)):zero
  }
  $touch(b:Collider,other:number,local:number,rid=b.$rid){
    let contacts=this.$next.get(b)
    if(!contacts)this.$next.set(b,contacts=new Map())
    contacts.set(rid.get_id()+':'+other+':'+local,[rid,other,local])
  }
  $drop(b:Collider){
    this.$next.delete(b)
    const contacts=this.$seen.get(b)
    if(!contacts)return
    this.$seen.delete(b)
    if(!b[alive])return
    if(b.$area)this.area_exited.emit(b)
    else this.body_exited.emit(b)
    for(const [rid,other,local] of contacts.values())
      (b.$area?this.area_shape_exited:this.body_shape_exited).emit(rid,b,other,local)
  }
  $clear(){
    this.$next.clear()
    for(const b of [...this.$seen.keys()])this.$drop(b)
  }
  $flush(){
    for(const [b,previous] of this.$seen){
      const next=this.$next.get(b)
      if(!next){this.$drop(b);continue}
      for(const [key,[rid,other,local]] of previous)if(!next.has(key)){
        previous.delete(key)
        const signal=b.$area?this.area_shape_exited:this.body_shape_exited
        signal.emit(rid,b,other,local)
      }
    }
    for(const [b,next] of this.$next){
      let current=this.$seen.get(b)
      if(!current){
        this.$seen.set(b,current=new Map())
        const signal=b.$area?this.area_entered:this.body_entered
        signal.emit(b)
      }
      for(const [key,pair] of next)if(!current.has(key)&&this.$seen.has(b)){
        current.set(key,pair)
        const signal=b.$area?this.area_shape_entered:this.body_shape_entered
        signal.emit(pair[0],b,pair[1],pair[2])
      }
    }
    this.$next.clear()
  }
}
accessors(Area,`monitoring:is_monitoring monitorable:is_monitorable priority gravity gravity_direction
  audio_bus_override:is_overriding_audio_bus:set_audio_bus_override audio_bus_name
  gravity_point:is_gravity_a_point:set_gravity_is_point gravity_point_center gravity_point_unit_distance
  gravity_space_override:get_gravity_space_override_mode:set_gravity_space_override_mode linear_damp angular_damp
  linear_damp_space_override:get_linear_damp_space_override_mode:set_linear_damp_space_override_mode
  angular_damp_space_override:get_angular_damp_space_override_mode:set_angular_damp_space_override_mode`)

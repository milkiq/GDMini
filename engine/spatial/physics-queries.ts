import {internalActive,internalStep,leaving} from '../tree.js'
import {alive} from '../object.js'
import {Vector3} from '../value.js'
import {array,Dictionary} from './containers.js'
import {RID,Transform3D,minus} from './math.js'
import {Node3D} from './nodes.js'
import {DataObject} from './resources.js'
import {accessors,CollisionObject,Shape,layerBit,layerSet,emptyRID,shapeByRID,type Placed} from './physics-objects.js'
import {at,epsilon,nearby,point,ray,separation,solid,sweep,zero,type Hit,type Solid} from './physics-geometry.js'

const filters='collision_mask collide_with_bodies:is_collide_with_bodies_enabled collide_with_areas:is_collide_with_areas_enabled'
const rayFlags='hit_back_faces:is_hit_back_faces_enabled hit_from_inside:is_hit_from_inside_enabled'
interface Filter {
  hit_back_faces?:boolean
  collision_mask:number
  collide_with_bodies:boolean
  collide_with_areas:boolean
  exclude:RID[]
}
interface Match extends Hit { target:Placed }

export class Query extends DataObject implements Filter {
  collision_mask=0xffffffff
  collide_with_bodies=true
  collide_with_areas=false
  private $exclude:RID[]=[]
  from=zero
  to=zero
  position=zero
  hit_back_faces=true
  hit_from_inside=false
  transform=new Transform3D()
  motion=zero
  private $resource:Shape|null=null
  private $shapeRID=emptyRID
  margin=0
  get exclude(){return this.$exclude.slice()}
  set exclude(v:RID[]){this.$exclude=v.slice()}
  get shape(){return this.$resource}
  set shape(v:Shape|null){this.$resource=v;this.$shapeRID=v?.$rid??emptyRID}
  get shape_rid(){return this.$shapeRID}
  set shape_rid(v:RID){
    if(this.$shapeRID===v)return
    this.$resource=null
    this.$shapeRID=v
  }
}
accessors(Query,filters+' '+rayFlags+' exclude from to position transform motion shape shape_rid margin')

function dictionary(hit:Match,type:'ray'|'shape'|'rest'|'cast'){
  const {target:{body,index},point,normal}=hit
  const row=new Dictionary(['rid',hit.target.rid,'collider_id',body.get_instance_id(),'shape',index])
  if(type!=='rest')row.set('collider',body)
  if(type==='ray'){
    row.set('position',point);row.set('normal',normal);row.set('face_index',hit.face??-1)
  }else if(type!=='shape'){
    row.set('point',point);row.set('normal',normal);row.set('linear_velocity',body.$velocityAt(point))
  }
  return row
}

// Single-result ray and rest buffers retain their previous value on a miss.
// Multi-hit buffers reset their count. Motion writes [1, 1] on a miss.
export class QueryResult extends DataObject {
  $hits:Match[]=[]
  max_intersections=32
  max_collisions=32
  get_safe_fraction(){return this.$hits[0]?.fraction??1}
  get_unsafe_fraction(){return this.get_safe_fraction()}
  get_collider(i=0){
    const obj=this.$hits[i]?.target.body
    return obj?.[alive]?obj:null
  }
  get_collider_id(i=0){return this.$hits[i]?.target.body.get_instance_id()??0}
  get_collider_rid(i=0){return this.$hits[i]?.target.rid??emptyRID}
  get_collider_shape(i=0){return this.$hits[i]?.target.index??0}
  get_collider_face_index(){return this.$hits[0]?.face??-1}
  get_collider_velocity(){return this.get_collider()?.$velocityAt(this.get_position())??zero}
  get_point(){return this.get_position()}
  get_position(){return this.$hits[0]?.point??zero}
  get_normal(){return this.$hits[0]?.normal??zero}
  get position(){return this.get_position()}
  get normal(){return this.get_normal()}
  get collider(){return this.get_collider()}
  get collider_id(){return this.get_collider_id()}
  get collider_rid(){return this.get_collider_rid()}
  get collider_shape(){return this.get_collider_shape()}
  get collider_face_index(){return this.get_collider_face_index()}
  get collider_velocity(){return this.get_collider_velocity()}
  get point(){return this.get_point()}
  get safe_fraction(){return this.get_safe_fraction()}
  get unsafe_fraction(){return this.get_unsafe_fraction()}
  get_intersection_count(){return this.$hits.length}
  get_collision_count(){return this.$hits.length}
  get_point_on_queried_shape(i:number){
    const h=this.$hits[i]
    return h?at(h.point,h.normal,h.gap):zero
  }
  get_point_on_colliding_shape(i:number){return this.$hits[i]?.point??zero}
}
accessors(QueryResult,'max_collisions max_intersections')

export class DirectSpace extends DataObject {
  private *$targets(q:Filter){
    const exclude=q.exclude
    for(const body of this.$world.physics!.$objects){
      if(!(body.collision_layer&q.collision_mask)||exclude.includes(body.$rid))continue
      if(body.$area?!q.collide_with_areas:!q.collide_with_bodies)continue
      for(const target of body.$placed())if(!exclude.length||!exclude.includes(target.rid))yield target
    }
  }
  $ray(q:Filter,from:Vector3,to:Vector3,inside:boolean){
    let result:Match|null=null
    for(const target of this.$targets(q)){
      const hit=ray(target.solid,from,to,inside,q.hit_back_faces)
      if(hit&&(!result||result.fraction>hit.fraction))result={...hit,target}
    }
    return result
  }
  $matches(q:Filter,s:Solid|null,margin:number,max:number){
    const hits:Match[]=[]
    if(s&&max>0)for(const target of this.$targets(q)){
      if(!nearby(s,target.solid,zero,margin))continue
      const c=separation(s,target.solid)
      if(c.gap>margin+epsilon)continue
      hits.push({...c,fraction:0,target})
      if(hits.length>=max)break
    }
    return hits
  }
  $cast(q:Filter,s:Solid|null,motion:Vector3,margin:number,max:number,initial=false){
    const hits:Match[]=[]
    let t=1
    if(s&&max>0)for(const target of this.$targets(q)){
      if(!nearby(s,target.solid,motion,margin+epsilon))continue
      if(!initial&&separation(s,target.solid).gap<0)continue
      const hit=sweep(s,target.solid,motion,margin,initial)
      if(!hit||hit.fraction>t+epsilon)continue
      if(hit.fraction<t-epsilon){hits.length=0;t=hit.fraction}
      if(hits.length<max)hits.push({...hit,target})
    }
    return hits
  }
  private $geometry(q:Query){
    const shape=q.shape??shapeByRID.get(q.shape_rid)
    return shape?solid(shape,q.transform):null
  }
  private $rest(q:Query){
    return this.$matches(q,this.$geometry(q),q.margin,Infinity).sort((a,b)=>a.gap-b.gap)[0]
  }
  intersect_ray(q:Query){
    const h=this.$ray(q,q.from,q.to,q.hit_from_inside)
    return h?dictionary(h,'ray'):new Dictionary()
  }
  intersect_point(q:Query,max=32){return this.$matches(q,point(q.position),0,max).map(h=>dictionary(h,'shape'))}
  intersect_shape(q:Query,max=32){return this.$matches(q,this.$geometry(q),q.margin,max).map(h=>dictionary(h,'shape'))}
  cast_motion(q:Query){
    const h=this.$cast(q,this.$geometry(q),q.motion,q.margin,1)[0]
    return array('PackedFloat32Array',[h?.fraction??1,h?.fraction??1])
  }
  collide_shape(q:Query,max=32){
    const out:Vector3[]=[]
    for(const h of this.$matches(q,this.$geometry(q),q.margin,max))out.push(at(h.point,h.normal,h.gap),h.point)
    return out
  }
  get_rest_info(q:Query){
    const h=this.$rest(q)
    return h?dictionary(h,'rest'):new Dictionary()
  }
  intersect_ray_into(q:Query,out:QueryResult){
    const h=this.$ray(q,q.from,q.to,q.hit_from_inside)
    if(h)out.$hits=[h]
    return !!h
  }
  intersect_point_into(q:Query,out:QueryResult){
    out.$hits=this.$matches(q,point(q.position),0,out.max_intersections)
    return !!out.$hits.length
  }
  intersect_shape_into(q:Query,out:QueryResult){
    out.$hits=this.$matches(q,this.$geometry(q),q.margin,out.max_intersections)
    return !!out.$hits.length
  }
  collide_shape_into(q:Query,out:QueryResult){
    out.$hits=this.$matches(q,this.$geometry(q),q.margin,out.max_collisions)
    return !!out.$hits.length
  }
  cast_motion_into(q:Query,out:QueryResult){
    out.$hits=this.$cast(q,this.$geometry(q),q.motion,q.margin,1)
    return !!out.$hits.length
  }
  get_rest_info_into(q:Query,out:QueryResult){
    const h=this.$rest(q)
    if(h)out.$hits=[h]
    return !!h
  }
}

export class CastNode extends Node3D implements Filter {
  collision_mask=1
  collide_with_bodies=true
  collide_with_areas=false
  exclude_parent=true
  target_position=new Vector3(0,-1,0)
  private $enabled=true
  private $exceptions=new Set<RID>()
  hit_from_inside=false
  hit_back_faces=true
  max_results=32
  margin=0
  shape:Shape|null=null
  private $hits:Match[]=[]
  get enabled(){return this.$enabled}
  set enabled(v:boolean){this.$enabled=v;if(!v)this.$hits=[]}
  get exclude(){
    const list=[...this.$exceptions],parent=this.get_parent()
    if(this.exclude_parent&&parent instanceof CollisionObject)list.push(parent.$rid)
    return list
  }
  get collision_result(){return this.$hits.map(h=>dictionary(h,'cast'))}
  get_collision_result(){return this.collision_result}
  [leaving](){this.$hits=[]}
  [internalActive](physics:boolean){return physics&&this.enabled}
  [internalStep](){
    if(this.$kind==='RayCast3D')this.force_raycast_update()
    else this.force_shapecast_update()
  }
  set_collision_mask_value(layer:number,v:boolean){this.collision_mask=layerSet(this.collision_mask,layer,v)}
  get_collision_mask_value(layer:number){return !!(this.collision_mask&layerBit(layer))}
  add_exception_rid(id:RID){this.$exceptions.add(id)}
  remove_exception_rid(id:RID){this.$exceptions.delete(id)}
  add_exception(body:CollisionObject){this.add_exception_rid(body.$rid)}
  remove_exception(body:CollisionObject){this.remove_exception_rid(body.$rid)}
  clear_exceptions(){this.$exceptions.clear()}
  force_raycast_update(){
    const space=this.get_world_3d()?.direct_space_state,pose=this.global_transform
    const to=pose.transform(this.target_position.equals(zero)?new Vector3(0,.01,0):this.target_position)
    const result=space?.$ray(this,pose.origin,to,this.hit_from_inside)
    this.$hits=result?[result]:[]
  }
  force_shapecast_update(){
    const space=this.get_world_3d()?.direct_space_state,pose=this.global_transform
    const motion=minus(pose.transform(this.target_position),pose.origin)
    this.$hits=space&&this.shape?space.$cast(this,solid(this.shape,pose),motion,this.margin,this.max_results,true):[]
  }
  is_colliding(){return !!this.$hits.length}
  get_collision_count(){return this.$hits.length}
  get_closest_collision_safe_fraction(){return this.$hits[0]?.fraction??1}
  get_closest_collision_unsafe_fraction(){return this.get_closest_collision_safe_fraction()}
  get_collider(i=0){
    const obj=this.$hits[i]?.target.body
    return obj?.[alive]?obj:null
  }
  get_collider_rid(i=0){return this.$hits[i]?.target.rid??emptyRID}
  get_collider_shape(i=0){return this.$hits[i]?.target.index??-1}
  get_collision_face_index(){return this.$hits[0]?.face??-1}
  get_collision_normal(i=0){return this.$hits[i]?.normal??zero}
  get_collision_point(i=0){return this.$hits[i]?.point??zero}
}
accessors(CastNode,filters+' '+rayFlags+' target_position enabled:is_enabled shape margin max_results '+
  'exclude_parent:get_exclude_parent_body:set_exclude_parent_body')

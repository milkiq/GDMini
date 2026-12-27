import {Vector2,markPacked} from './value.js'
import {Node2D,layerInfo} from './canvas.js'
import {treeColliders,internalActive,internalStep,type SceneTree} from './tree.js'
import {GDObject,RefCounted,alive} from './object.js'
import {CollisionObject2D} from './collision.js'
import {Area2D,visitShapes} from './area.js'
import {Shape2D,shapeBoundaries,concaveSegments} from './rectangle.js'
import {Transform2D} from './affine.js'
import {objectRID,ridOwner} from './variants.js'
import {intersects,type Range2D} from './physics-geometry.js'
import {containsPoint,type Boundary2D} from './overlap.js'
import {core,pairs,rayIn,sweep,bracket,type Pair} from './physics-sweep.js'
import {surfaceVelocity,type WorldSurface} from './tile-surface.js'

declare const GDMINI_TILE_SURFACES:boolean
declare const GDMINI_WORLD_BOUNDARY:boolean
type Target={box:Boundary2D,node:Node2D,index:number,rid?:object,surface?:WorldSurface}
function targetRID(target:Target){return target.rid??objectRID(target.node)}
type Bodies=(bounds:Range2D,mask:number)=>Target[]
type Velocity=(actor:Node2D,point:Vector2)=>Vector2
type RID=object|null
type Row=Map<string,unknown>
type Hit={target:Target,point:Vector2,normal:Vector2,velocity:Vector2}
type Contact=Hit&{pair:Pair}
type Fractions={safe:number,unsafe:number}
type Filter={collision_mask:number,collide_with_bodies:boolean,collide_with_areas:boolean,exclude:RID[]}
type ShapeQuery=Filter&{shape:Shape2D|null,transform:Transform2D,motion:Vector2,margin:number}
const zero=new Vector2()
const empty:Fractions={safe:1,unsafe:1}
const spaces=/* @__PURE__ */ new WeakMap<SceneTree,PhysicsDirectSpaceState2D>()

export function spaceFor(tree:SceneTree,bodies:Bodies,velocity:Velocity){
  let state=spaces.get(tree)
  if(!state){
    state=new PhysicsDirectSpaceState2D(tree,bodies,velocity)
    spaces.set(tree,state)
  }
  return state
}

class QueryFilter extends RefCounted implements Filter {
  #mask=0xffffffff
  #exclude:RID[]=[]
  collide_with_bodies=true
  collide_with_areas=false
  get collision_mask(){return this.#mask}
  set collision_mask(value:number){this.#mask=value>>>0}
  get exclude(){return this.#exclude.slice()}
  set exclude(value:RID[]){this.#exclude=Array.from(new Set(value))}
  get_exclude(){return this.exclude}
  set_exclude(value:RID[]){this.exclude=value}
  get_collision_mask(){return this.collision_mask}
  set_collision_mask(value:number){this.collision_mask=value}
  is_collide_with_areas_enabled(){return this.collide_with_areas}
  set_collide_with_areas(value:boolean){this.collide_with_areas=value}
  is_collide_with_bodies_enabled(){return this.collide_with_bodies}
  set_collide_with_bodies(value:boolean){this.collide_with_bodies=value}
}
export class PhysicsRayQueryParameters2D extends QueryFilter {
  from=zero
  to=zero
  hit_from_inside=false
  static create(from:Vector2,to:Vector2,collision_mask=0xffffffff,exclude:RID[]=[]){
    const q=new PhysicsRayQueryParameters2D()
    q.from=from;q.to=to;q.collision_mask=collision_mask;q.exclude=exclude
    return q
  }
  set_from(value:Vector2){this.from=value}
  get_from(){return this.from}
  set_to(value:Vector2){this.to=value}
  get_to(){return this.to}
  set_hit_from_inside(value:boolean){this.hit_from_inside=value}
  is_hit_from_inside_enabled(){return this.hit_from_inside}
}
export class PhysicsPointQueryParameters2D extends QueryFilter {
  position=zero
  canvas_instance_id=0
  get_position(){return this.position}
  set_position(value:Vector2){this.position=value}
  get_canvas_instance_id(){return this.canvas_instance_id}
  set_canvas_instance_id(value:number){this.canvas_instance_id=value}
}
export class PhysicsShapeQueryParameters2D extends QueryFilter {
  transform=new Transform2D()
  motion=zero
  margin=0
  #resource:Shape2D|null=null
  #rid:RID=null
  get shape(){return this.#resource}
  set shape(value:Shape2D|null){this.#resource=value;this.#rid=value?.get_rid()??null}
  get shape_rid(){return this.#rid}
  set shape_rid(value:RID){
    if(this.#rid===value)return
    this.#resource=null;this.#rid=value
  }
  set_shape_rid(value:RID){this.shape_rid=value}
  get_shape_rid(){return this.shape_rid}
  set_shape(value:Shape2D|null){this.shape=value}
  get_shape(){return this.shape}
  set_transform(value:Transform2D){this.transform=value}
  get_transform(){return this.transform}
  set_motion(value:Vector2){this.motion=value}
  get_motion(){return this.motion}
  set_margin(value:number){this.margin=Math.fround(value)}
  get_margin(){return this.margin}
}

const assign=Symbol('assign')
class IntersectionResults extends RefCounted {
  #hits:Target[]=[]
  max_intersections=32;
  [assign](hits:Target[]){this.#hits=hits;return !!hits.length}
  get_max_intersections(){return this.max_intersections}
  set_max_intersections(max:number){this.max_intersections=max}
  get_intersection_count(){return this.#hits.length}
  get_collider_id(i:number){return this.#hits[i]?.node.get_instance_id()??0}
  get_collider_rid(i:number){const target=this.#hits[i];return target?targetRID(target):null}
  get_collider(i:number){const node=this.#hits[i]?.node;return node?.[alive]?node:null}
  get_collider_shape(i:number){return this.#hits[i]?.index??0}
}
export class PhysicsIntersectPointResult2D extends IntersectionResults {}
export class PhysicsIntersectShapeResult2D extends IntersectionResults {}
class HitResult extends RefCounted {
  protected hit?:Hit;
  [assign](hit:Hit|undefined){if(hit)this.hit=hit;return !!hit}
  get normal(){return this.hit?.normal??zero}
  get collider_id(){return this.hit?.target.node.get_instance_id()??0}
  get collider_rid(){return this.hit?targetRID(this.hit.target):null}
  get collider_shape(){return this.hit?.target.index??0}
  get_normal(){return this.normal}
  get_collider_id(){return this.collider_id}
  get_collider_rid(){return this.collider_rid}
  get_collider_shape(){return this.collider_shape}
}
export class PhysicsIntersectRayResult2D extends HitResult {
  get position(){return this.hit?.point??zero}
  get collider(){const node=this.hit?.target.node;return node?.[alive]?node:null}
  get_position(){return this.position}
  get_collider(){return this.collider}
}
export class PhysicsGetRestInfoResult2D extends HitResult {
  get point(){return this.hit?.point??zero}
  get collider_velocity(){return this.hit?.velocity??zero}
  get_point(){return this.point}
  get_collider_velocity(){return this.collider_velocity}
}
export class PhysicsCollideShapeResult2D extends RefCounted {
  #hits:Contact[]=[]
  max_collisions=32;
  [assign](hits:Contact[]){this.#hits=hits;return !!hits.length}
  set_max_collisions(max:number){this.max_collisions=max}
  get_max_collisions(){return this.max_collisions}
  get_collision_count(){return this.#hits.length}
  get_point_on_queried_shape(i:number){return this.#hits[i]?.pair.a??zero}
  get_point_on_colliding_shape(i:number){return this.#hits[i]?.point??zero}
}
export class PhysicsCastMotionResult2D extends RefCounted {
  #fractions=empty;
  [assign](fractions:Fractions){this.#fractions=fractions;return fractions.safe<1}
  get safe_fraction(){return this.#fractions.safe}
  get unsafe_fraction(){return this.#fractions.unsafe}
  get_safe_fraction(){return this.safe_fraction}
  get_unsafe_fraction(){return this.unsafe_fraction}
}

function bounds(box:Range2D,delta:Vector2,margin:number):Range2D{
  return {minX:box.minX+Math.min(0,delta.x)-margin,maxX:box.maxX+Math.max(0,delta.x)+margin,
          minY:box.minY+Math.min(0,delta.y)-margin,maxY:box.maxY+Math.max(0,delta.y)+margin}
}
function layerId(node:Node2D){
  for(let p=node.get_parent();p;p=p.get_parent())if(layerInfo in p)return p.get_instance_id()
  return 0
}
function describe(target:Target):Row{
  const {node,index}=target
  return new Map<string,unknown>([['rid',targetRID(target)],['collider_id',node.get_instance_id()],
    ['collider',node],['shape',index]])
}
function rayRow(hit?:Hit):Row{
  if(!hit)return new Map()
  const {point,normal,target:{node,index}}=hit
  return new Map<string,unknown>([['position',point],['normal',normal],['collider_id',node.get_instance_id()],
    ['collider',node],['shape',index],['rid',targetRID(hit.target)]])
}
function restRow(hit?:Hit,cast=false):Row{
  if(!hit)return new Map()
  const {point,normal,velocity,target:{node,index}}=hit
  const row=new Map<string,unknown>([['point',point],['normal',normal],['rid',targetRID(hit.target)]])
  if(cast)row.set('collider',node)
  row.set('collider_id',node.get_instance_id());row.set('shape',index);row.set('linear_velocity',velocity)
  return row
}

const rayQuery=Symbol('rayQuery'),cast=Symbol('cast')
function queriedShape(q:ShapeQuery){
  const shape=q.shape??(q instanceof PhysicsShapeQueryParameters2D?ridOwner(q.shape_rid):null)
  return shape instanceof Shape2D?shape:null
}
export class PhysicsDirectSpaceState2D extends GDObject {
  constructor(private readonly tree?:SceneTree,private readonly bodies:Bodies=()=>[],
              private readonly velocity:Velocity=()=>zero){super()}
  private *targets(q:Filter,range:Range2D){
    const {collision_mask:mask,exclude}=q
    if(!mask)return
    if(q.collide_with_bodies)for(const target of this.bodies(range,mask)){
      if(!exclude.length||!exclude.includes(targetRID(target)))yield target
    }
    if(!this.tree||!q.collide_with_areas)return
    for(const node of this.tree[treeColliders]()){
      if(!(node instanceof Area2D)||!(node.collision_layer&mask)||exclude.includes(node.get_rid()))continue
      const shapes:Target[]=[]
      visitShapes(node,(_,box,index)=>{if(intersects(box,range))shapes.push({node,box,index})})
      yield* shapes
    }
  }
  [rayQuery](q:Filter,from:Vector2,to:Vector2,inside:boolean):Hit|undefined{
    const motion=to.minus(from)
    const range=bounds({minX:from.x,minY:from.y,maxX:from.x,maxY:from.y},motion,0)
    let first=Infinity,hit:Hit|undefined
    for(const target of this.targets(q,range)){
      if(containsPoint(target.box,from)){
        if(inside)return {target,point:from,normal:zero,velocity:zero}
        continue
      }
      const result=rayIn(core(target.box),from,motion)
      if(result&&result.fraction<first){
        hit={target,point:result.point,normal:result.normal,velocity:zero}
        first=result.fraction
      }
    }
    return hit
  }
  private points(q:PhysicsPointQueryParameters2D,max:number){
    const {position:p,canvas_instance_id:id}=q,hits:Target[]=[]
    if(max>0)for(const target of this.targets(q,{minX:p.x,minY:p.y,maxX:p.x,maxY:p.y})){
      if(id===layerId(target.node)&&containsPoint(target.box,p))hits.push(target)
      if(hits.length>=max)break
    }
    return hits
  }
  private contacts(q:ShapeQuery,max:number,perShape=false){
    const hits:Contact[]=[],shape=queriedShape(q)
    if(!shape||max<=0)return hits
    const seen=concaveSegments&&perShape?new Map<Node2D,Set<number>>():undefined
    for(const box of shapeBoundaries(shape,q.transform.affine)){
      const a=core(box,q.motion,q.margin)
      for(const target of this.targets(q,bounds(box,q.motion,q.margin))){
        if(seen?.get(target.node)?.has(target.index))continue
        for(const pair of pairs(a,core(target.box))){
          const velocity=(typeof GDMINI_TILE_SURFACES==='undefined'||GDMINI_TILE_SURFACES)&&target.surface?
            surfaceVelocity(target.surface,pair.b):this.velocity(target.node,pair.b)
          hits.push({target,pair,point:pair.b,normal:pair.normal,velocity})
          if(hits.length>=max)return hits
          if(seen){
            let indices=seen.get(target.node)
            if(!indices)seen.set(target.node,indices=new Set())
            indices.add(target.index)
          }
          if(perShape)break
        }
      }
    }
    return hits
  }
  private fractions(q:ShapeQuery):Fractions{
    const shape=queriedShape(q)
    if(!shape||!q.motion.x&&!q.motion.y)return empty
    let first=Infinity,strict=false
    for(const box of shapeBoundaries(shape,q.transform.affine)){
      const a=core(box,zero,q.margin)
      for(const target of this.targets(q,bounds(box,q.motion,q.margin))){
        const hit=sweep(a,core(target.box),q.motion)
        if(hit&&first>hit.fraction){
          first=hit.fraction
          if(typeof GDMINI_WORLD_BOUNDARY==='undefined'||GDMINI_WORLD_BOUNDARY)
            strict=!!a.plane||'plane' in target.box
        }
      }
    }
    return first===Infinity?empty:bracket(first,strict)
  }
  private rest(q:ShapeQuery){
    let best:Contact|undefined
    for(const h of this.contacts(q,Infinity,true)){
      if(!best||h.pair.depth>best.pair.depth)best=h
    }
    return best
  }
  [cast](q:ShapeQuery,max:number){
    const fractions=q.motion.x||q.motion.y?this.fractions(q):{safe:0,unsafe:0}
    // ShapeCast moves to the unsafe pose after a successful sweep and
    // performs a static rest query there, excluding each reported RID.
    const at=fractions.unsafe<1?q.transform.translated(q.motion.times(fractions.unsafe+1e-5)):q.transform
    const contacts=this.contacts({...q,motion:zero,transform:at},Infinity,true)
    const seen=new Set<Node2D>(),hits:Contact[]=[]
    for(const hit of contacts.sort((a,b)=>b.pair.depth-a.pair.depth)){
      if(hits.length>=max)break
      if(!seen.has(hit.target.node)){seen.add(hit.target.node);hits.push(hit)}
    }
    return {fractions,hits}
  }
  intersect_ray(q:PhysicsRayQueryParameters2D){return rayRow(this[rayQuery](q,q.from,q.to,q.hit_from_inside))}
  intersect_point(q:PhysicsPointQueryParameters2D,max=32){return this.points(q,max).map(describe)}
  intersect_shape(q:PhysicsShapeQueryParameters2D,max=32){
    return this.contacts(q,max,true).map(h=>describe(h.target))
  }
  cast_motion(q:PhysicsShapeQueryParameters2D){
    const {safe,unsafe}=this.fractions(q)
    return markPacked([safe,unsafe],32)
  }
  collide_shape(q:PhysicsShapeQueryParameters2D,max=32){
    return this.contacts(q,max).flatMap(({pair})=>[pair.a,pair.b])
  }
  get_rest_info(q:PhysicsShapeQueryParameters2D){return restRow(this.rest(q))}
  intersect_ray_into(q:PhysicsRayQueryParameters2D,out:PhysicsIntersectRayResult2D){
    return out[assign](this[rayQuery](q,q.from,q.to,q.hit_from_inside))
  }
  intersect_point_into(q:PhysicsPointQueryParameters2D,out:PhysicsIntersectPointResult2D){
    return out[assign](this.points(q,out.max_intersections))
  }
  intersect_shape_into(q:PhysicsShapeQueryParameters2D,out:PhysicsIntersectShapeResult2D){
    return out[assign](this.contacts(q,out.max_intersections,true).map(hit=>hit.target))
  }
  cast_motion_into(q:PhysicsShapeQueryParameters2D,out:PhysicsCastMotionResult2D){
    return out[assign](this.fractions(q))
  }
  collide_shape_into(q:PhysicsShapeQueryParameters2D,out:PhysicsCollideShapeResult2D){
    return out[assign](this.contacts(q,out.max_collisions))
  }
  get_rest_info_into(q:PhysicsShapeQueryParameters2D,out:PhysicsGetRestInfoResult2D){
    return out[assign](this.rest(q))
  }
}

function bit(index:number){
  if(!Number.isInteger(index)||index<1||index>32)throw RangeError('Collision bit must be in 1..32')
  return 1<<(index-1)
}
abstract class CastNode extends Node2D implements Filter {
  #enabled=true
  #mask=1
  #exceptions=new Set<RID>()
  protected collided=false
  exclude_parent=true
  target_position=new Vector2(0,50)
  collide_with_bodies=true
  collide_with_areas=false
  get enabled(){return this.#enabled}
  set enabled(value:boolean){this.#enabled=value;if(!value)this.collided=false}
  set_enabled(value:boolean){this.enabled=value}
  is_enabled(){return this.enabled}
  is_colliding(){return this.collided}
  get collision_mask(){return this.#mask}
  set collision_mask(value:number){this.#mask=value>>>0}
  get_collision_mask(){return this.collision_mask}
  set_collision_mask(value:number){this.collision_mask=value}
  set_collision_mask_value(index:number,value:boolean){
    this.collision_mask=value?this.#mask|bit(index):this.#mask&~bit(index)
  }
  get_collision_mask_value(index:number){return !!(this.#mask&bit(index))}
  is_collide_with_areas_enabled(){return this.collide_with_areas}
  set_collide_with_areas(value:boolean){this.collide_with_areas=value}
  is_collide_with_bodies_enabled(){return this.collide_with_bodies}
  set_collide_with_bodies(value:boolean){this.collide_with_bodies=value}
  set_target_position(value:Vector2){this.target_position=value}
  get_target_position(){return this.target_position}
  set_exclude_parent_body(value:boolean){this.exclude_parent=value}
  get_exclude_parent_body(){return this.exclude_parent}
  get exclude(){
    const values=[...this.#exceptions],parent=this.get_parent()
    if(this.exclude_parent&&parent instanceof CollisionObject2D)values.push(parent.get_rid())
    return values
  }
  add_exception_rid(rid:RID){this.#exceptions.add(rid)}
  remove_exception_rid(rid:RID){this.#exceptions.delete(rid)}
  add_exception(node:CollisionObject2D){this.add_exception_rid(node.get_rid())}
  remove_exception(node:CollisionObject2D){this.remove_exception_rid(node.get_rid())}
  clear_exceptions(){this.#exceptions.clear()}
  protected space(){return this.get_world_2d()?.direct_space_state as PhysicsDirectSpaceState2D|undefined}
  override [internalActive](physics:boolean){return physics&&this.enabled}
}
export class RayCast2D extends CastNode {
  hit_from_inside=false
  #hit?:Hit
  #point=zero
  #normal=zero
  set_hit_from_inside(value:boolean){this.hit_from_inside=value}
  is_hit_from_inside_enabled(){return this.hit_from_inside}
  get_collider(){const node=this.#hit?.target.node;return node?.[alive]?node:null}
  get_collider_rid(){return this.#hit?targetRID(this.#hit.target):null}
  get_collider_shape(){return this.#hit?.target.index??0}
  get_collision_point(){return this.#point}
  get_collision_normal(){return this.#normal}
  force_raycast_update(){
    const end=this.target_position.equals(zero)?new Vector2(0,.01):this.target_position
    const hit=this.space()?.[rayQuery](this,this.global_position,this.to_global(end),this.hit_from_inside)
    this.#hit=hit;this.collided=!!hit
    if(hit){this.#point=hit.point;this.#normal=hit.normal}
  }
  override [internalStep](){this.force_raycast_update()}
}
export class ShapeCast2D extends CastNode {
  #hits:Hit[]=[]
  #fractions:Fractions={safe:0,unsafe:0}
  shape:Shape2D|null=null
  margin=0
  max_results=32
  get collision_result(){return this.#hits.map(h=>restRow(h,true))}
  get_collision_result(){return this.collision_result}
  set_shape(value:Shape2D|null){this.shape=value}
  get_shape(){return this.shape}
  set_margin(value:number){this.margin=Math.fround(value)}
  get_margin(){return this.margin}
  set_max_results(value:number){this.max_results=value}
  get_max_results(){return this.max_results}
  get_collision_count(){return this.#hits.length}
  get_collider(i:number){const node=this.#hits[i]?.target.node;return node?.[alive]?node:null}
  get_collider_rid(i:number){return this.#hits[i]?targetRID(this.#hits[i].target):null}
  get_collider_shape(i:number){return this.#hits[i]?.target.index??0}
  get_collision_point(i:number){return this.#hits[i]?.point??zero}
  get_collision_normal(i:number){return this.#hits[i]?.normal??zero}
  get_closest_collision_safe_fraction(){return this.#fractions.safe}
  get_closest_collision_unsafe_fraction(){return this.#fractions.unsafe}
  force_shapecast_update(){
    const transform=Transform2D.fromAffine(this.globalMatrix())
    const {shape,collision_mask,collide_with_areas,collide_with_bodies,margin,exclude}=this
    const query={transform,shape,motion:transform.basis_xform(this.target_position),margin,
      collision_mask,collide_with_areas,collide_with_bodies,exclude}
    const result=this.space()?.[cast](query,this.max_results)
    this.#hits=result?.hits??[]
    this.#fractions=result?.fractions??empty
    this.collided=!!this.#hits.length
  }
  override [internalStep](){this.force_shapecast_update()}
}

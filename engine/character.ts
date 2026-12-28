import {CollisionObject2D} from './collision.js'
import {entered} from './tree.js'
import {alive} from './object.js'
import type {PhysicsMaterial} from './physics-material.js'
import {surfaceVelocity} from './tile-surface.js'
import type {Transform2D} from './affine.js'
import {Vector2} from './value.js'
import {KinematicCollision2D,dot,normalAngle,motionOutput,type BodyQuery2D} from './physics-hit.js'
export {CollisionObject2D} from './collision.js'
declare const GDMINI_TRANSFORM_2D:boolean
declare const GDMINI_MOVING_PLATFORM:boolean
declare const GDMINI_TILE_SURFACES:boolean

// A closed, shape-free package may select this implementation. Direct SDK
// users, editable modules and any game using contact APIs keep the full class.
export class EmptyCharacterBody2D extends CollisionObject2D {
  input_pickable=false
  velocity=new Vector2()
  #last=new Vector2()
  #previous=new Vector2()
  get_last_motion(){return this.#last}
  get_position_delta(){return this.global_position.minus(this.#previous)}
  move_and_slide(){
    const tree=this.get_tree()
    if(!tree.inPhysics)throw Error('This profile requires movement in the physics phase')
    const motion=tree.services.motion
    if(!motion)throw Error('No motion provider')
    this.#previous=this.global_position
    const displacement=this.velocity.times(tree.dt)
    const hit=motion.testMotion(this.#previous,displacement)
    if(hit.collided)throw Error('This controller cannot resolve contacts')
    this.#last=groundedTravel(displacement,hit.travel,f(f(.08)+f(.001)))??hit.travel
    this.global_position=this.#previous.plus(this.#last)
    return false
  }
}

const f=Math.fround
const bodyMotion=Symbol('bodyMotion')
export const excludeMotion=Symbol('excludeMotion')
const zero=new Vector2()
const epsilon=1e-5
function small(v:Vector2){return Math.abs(v.x)<epsilon&&Math.abs(v.y)<epsilon}
function project(v:Vector2,n:Vector2){return n.times(dot(n,v))}
// Even an empty world goes through the first grounded correction. Sharing
// this operation keeps f32 positions identical after static specialization.
function groundedTravel(motion:Vector2,travel:Vector2,tolerance:number){
  const n=motion.length()>epsilon?motion.normalized():zero
  const projected=project(travel,n)
  return travel.minus(projected).length()<tolerance?projected:null
}
function slide(v:Vector2,n:Vector2){return v.minus(project(v,n))}
function positive(v:number){
  if(v<0||!Number.isFinite(f(v)))throw RangeError('Non-negative physics property required')
  return f(v)
}

// Reduced Godot 4.8 PhysicsBody2D and CharacterBody2D controller. See
// Godot-MIT.txt and design/physics.md. The motion backend never sets a pose.
export abstract class PhysicsBody2D extends CollisionObject2D {
  input_pickable=false
  #exceptions?:Set<PhysicsBody2D>
  get_collision_exceptions(){
    return this.#exceptions?Array.from(this.#exceptions).filter(n=>n[alive]):[]
  }
  add_collision_exception_with(body:PhysicsBody2D){
    if(!(body instanceof PhysicsBody2D))throw TypeError('Expected a PhysicsBody2D')
    ;(this.#exceptions??=new Set()).add(body)
  }
  remove_collision_exception_with(body:PhysicsBody2D){this.#exceptions?.delete(body)}
  [excludeMotion](body:PhysicsBody2D){return this.#exceptions?.has(body)||body.#exceptions?.has(this)}
  get_gravity(){
    if(!this.is_inside_tree())return zero
    const backend=this.get_tree().services.motion as BodyQuery2D|undefined
    return backend?.gravityFor?.(this)??zero
  }
  test_move(from:Transform2D,motion:Vector2,collision:KinematicCollision2D|null=null,
            safe_margin=.08,recovery_as_collision=false){
    const backend=this.get_tree().services.motion as BodyQuery2D|undefined
    if(!backend)throw Error('No motion provider')
    const result=backend.testMotion(from.origin,motion,this,positive(safe_margin),recovery_as_collision,from.affine)
    collision?.[motionOutput](result,motion)
    return result.collided
  }
  protected [bodyMotion](motion:Vector2,testOnly:boolean,margin:number,recover:boolean,cancelSlide:boolean,exclude?:object,snap=false){
    const tree=this.get_tree()
    if(!tree.inPhysics)throw Error('This profile requires movement in the physics phase')
    const backend=tree.services.motion as BodyQuery2D|undefined
    if(!backend)throw Error('No motion provider')
    const start=this.global_position
    const skip=exclude instanceof PhysicsBody2D?{node:exclude}:exclude?{rids:new Set([exclude])}:snap?{separation:true}:undefined
    const result=backend.testMotion(start,motion,this,margin,recover,undefined,skip)
    const info=result.contact
    if(result.collided&&!info)throw Error('This controller requires detailed contacts')
    let travel=result.travel,remainder=result.remainder??motion.minus(travel)
    if(cancelSlide){
      const len=motion.length(),precision=f(.001+(info?f(len*f(info.unsafe-info.safe)):0))
      if(!info||info.depth<=f(margin+precision)){
        const projected=groundedTravel(motion,travel,f(margin+precision))
        if(projected){
          travel=projected
          remainder=motion.minus(travel)
        }
      }
    }
    if(!testOnly){
      // PhysicsBody2D commits the translated global transform. Decomposing
      // its single-precision basis matters when a later script rotates it.
      const at=start.plus(travel)
      if(typeof GDMINI_TRANSFORM_2D==='undefined'||GDMINI_TRANSFORM_2D)
        this.global_transform=this.global_transform.withOrigin(at)
      else this.global_position=at
    }
    const hit=info?new KinematicCollision2D(info,travel,remainder):null
    return {hit,travel,remainder}
  }
  move_and_collide(motion:Vector2,test_only=false,safe_margin=.08,recovery_as_collision=false){
    return this[bodyMotion](motion,test_only,positive(safe_margin),recovery_as_collision,true).hit
  }
}
export class StaticBody2D extends PhysicsBody2D {
  physics_material_override:PhysicsMaterial|null=null
  constant_linear_velocity=zero
  constant_angular_velocity=0
  set_physics_material_override(v:PhysicsMaterial|null){this.physics_material_override=v}
  get_physics_material_override(){return this.physics_material_override}
  set_constant_linear_velocity(v:Vector2){this.constant_linear_velocity=v}
  get_constant_linear_velocity(){return this.constant_linear_velocity}
  set_constant_angular_velocity(v:number){this.constant_angular_velocity=v}
  get_constant_angular_velocity(){return this.constant_angular_velocity}
}

export class CharacterBody2D extends PhysicsBody2D {
  static readonly PLATFORM_ON_LEAVE_ADD_VELOCITY=0
  static readonly PLATFORM_ON_LEAVE_ADD_UPWARD_VELOCITY=1
  static readonly PLATFORM_ON_LEAVE_DO_NOTHING=2
  static readonly MOTION_MODE_GROUNDED=0
  static readonly MOTION_MODE_FLOATING=1
  velocity=new Vector2()
  #motionMode=0
  #up=new Vector2(0,-1)
  #max=4
  #margin=f(.08)
  #snap=1
  #angle=f(Math.PI/4)
  #wallAngle=f(Math.PI/12)
  floor_constant_speed=false
  floor_stop_on_slope=true
  floor_block_on_wall=true
  slide_on_ceiling=true
  #floor=false
  #ceiling=false
  #wall=false
  #floorNormal=zero
  #wallNormal=zero
  #last=zero
  #previous=zero
  #real=zero
  #platform?:PhysicsBody2D
  #tile?:ReturnType<KinematicCollision2D['$tilePlatform']>
  #platformVelocity=zero
  platform_on_leave=0
  platform_floor_layers=0xffffffff
  platform_wall_layers=0
  get_platform_velocity(){return this.#platformVelocity}
  get_platform_on_leave(){return this.platform_on_leave}
  set_platform_on_leave(v:number){this.platform_on_leave=v}
  get_platform_floor_layers(){return this.platform_floor_layers}
  set_platform_floor_layers(v:number){this.platform_floor_layers=v>>>0}
  get_platform_wall_layers(){return this.platform_wall_layers}
  set_platform_wall_layers(v:number){this.platform_wall_layers=v>>>0}
  #hits:KinematicCollision2D[]=[]
  override [entered](){
    super[entered]()
    const backend=this.get_tree().services.motion as BodyQuery2D|undefined
    backend?.watchCharacter?.(this)
  }
  get motion_mode(){return this.#motionMode}
  set motion_mode(v:number){
    if(v!==0&&v!==1)throw RangeError('Invalid character motion mode')
    this.#motionMode=v
  }
  get up_direction(){return this.#up}
  set up_direction(v:Vector2){
    if(!v.length()||!Number.isFinite(v.length()))throw RangeError('Nonzero up direction required')
    this.#up=v.normalized()
  }
  get max_slides(){return this.#max}
  set max_slides(v:number){
    if(!Number.isInteger(v)||v<1||v>2147483647)throw RangeError('Invalid slide limit')
    this.#max=v
  }
  get safe_margin(){return this.#margin}
  set safe_margin(v:number){this.#margin=positive(v)}
  get floor_snap_length(){return this.#snap}
  set floor_snap_length(v:number){this.#snap=positive(v)}
  get floor_max_angle(){return this.#angle}
  set floor_max_angle(v:number){this.#angle=positive(v)}
  get wall_min_slide_angle(){return this.#wallAngle}
  set wall_min_slide_angle(v:number){this.#wallAngle=positive(v)}
  set_motion_mode(value:number){this.motion_mode=value}
  get_motion_mode(){return this.motion_mode}
  set_up_direction(value:Vector2){this.up_direction=value}
  get_up_direction(){return this.up_direction}
  set_max_slides(value:number){this.max_slides=value}
  get_max_slides(){return this.max_slides}
  set_safe_margin(value:number){this.safe_margin=value}
  get_safe_margin(){return this.safe_margin}
  set_floor_snap_length(value:number){this.floor_snap_length=value}
  get_floor_snap_length(){return this.floor_snap_length}
  set_floor_max_angle(value:number){this.floor_max_angle=value}
  get_floor_max_angle(){return this.floor_max_angle}
  set_wall_min_slide_angle(value:number){this.wall_min_slide_angle=value}
  get_wall_min_slide_angle(){return this.wall_min_slide_angle}
  set_floor_stop_on_slope_enabled(value:boolean){this.floor_stop_on_slope=value}
  is_floor_stop_on_slope_enabled(){return this.floor_stop_on_slope}
  set_floor_constant_speed_enabled(value:boolean){this.floor_constant_speed=value}
  is_floor_constant_speed_enabled(){return this.floor_constant_speed}
  set_floor_block_on_wall_enabled(value:boolean){this.floor_block_on_wall=value}
  is_floor_block_on_wall_enabled(){return this.floor_block_on_wall}
  set_slide_on_ceiling_enabled(value:boolean){this.slide_on_ceiling=value}
  is_slide_on_ceiling_enabled(){return this.slide_on_ceiling}
  get_velocity(){return this.velocity}
  set_velocity(v:Vector2){this.velocity=v}
  get_position_delta(){return this.global_position.minus(this.#previous)}
  get_last_motion(){return this.#last}
  get_real_velocity(){return this.#real}
  get_slide_collision_count(){return this.#hits.length}
  get_slide_collision(index:number){return this.#hits[index]??null}
  get_last_slide_collision(){return this.get_slide_collision(this.#hits.length-1)}
  get_floor_normal(){return this.#floorNormal}
  get_wall_normal(){return this.#wallNormal}
  get_floor_angle(up=new Vector2(0,-1)){return normalAngle(this.#floorNormal,up)}
  is_on_floor(){return this.#floor}
  is_on_wall(){return this.#wall}
  is_on_ceiling(){return this.#ceiling}
  is_on_floor_only(){return this.#floor&&!this.#wall&&!this.#ceiling}
  is_on_wall_only(){return this.#wall&&!this.#floor&&!this.#ceiling}
  is_on_ceiling_only(){return this.#ceiling&&!this.#floor&&!this.#wall}
  #rememberPlatform(hit:KinematicCollision2D){
    const body=hit.get_collider()
    if(body instanceof PhysicsBody2D){
      this.#platform=body
      this.#tile=undefined
      this.#platformVelocity=hit.get_collider_velocity()
    }else if(typeof GDMINI_TILE_SURFACES==='undefined'||GDMINI_TILE_SURFACES){
      this.#platform=undefined
      this.#tile=hit.$tilePlatform()
      this.#platformVelocity=hit.get_collider_velocity()
    }
  }
  #classify(hit:KinematicCollision2D){
    this.#hits.push(hit)
    const n=hit.get_normal()
    if(!this.motion_mode&&hit.get_angle(this.#up)<=this.#angle+.01){
      this.#floor=true;this.#floorNormal=n
      if(typeof GDMINI_MOVING_PLATFORM==='undefined'||GDMINI_MOVING_PLATFORM)this.#rememberPlatform(hit)
    }else if(!this.motion_mode&&hit.get_angle(this.#up.times(-1))<=this.#angle+.01){
      this.#ceiling=true
    }else{
      this.#wall=true;this.#wallNormal=n
      if((typeof GDMINI_MOVING_PLATFORM==='undefined'||GDMINI_MOVING_PLATFORM)&&!this.#floor&&
        !(hit.get_collider() instanceof CharacterBody2D))this.#rememberPlatform(hit)
    }
    return n
  }
  #snapFloor(wallAsFloor=false,checkOnly=false){
    if(this.#floor)return false
    const down=this.#up.times(-Math.max(this.#snap,this.#margin))
    const {hit,travel}=this[bodyMotion](down,true,this.#margin,true,false,undefined,true)
    if(!hit)return false
    const slope=hit.get_angle(this.#up)<=this.#angle+.01
    if(!slope&&!(wallAsFloor&&hit.get_angle(this.#up.times(-1))>this.#angle+.01))return false
    if(!checkOnly){
      this.#floor=true;this.#floorNormal=hit.get_normal()
      if(typeof GDMINI_MOVING_PLATFORM==='undefined'||GDMINI_MOVING_PLATFORM)this.#rememberPlatform(hit)
      if(travel.length()>this.#margin)this.global_position=this.global_position.plus(project(travel,this.#up))
    }
    return true
  }
  apply_floor_snap(){this.#snapFloor()}
  move_and_slide(){
    const tree=this.get_tree()
    if(!tree.inPhysics)throw Error('This profile requires movement in the physics phase')
    this.#previous=this.global_position
    const wasFloor=this.#floor,previousNormal=this.#floorNormal
    let carry=zero
    const platform=this.#platform
    let exclude:object|undefined=platform
    if(typeof GDMINI_MOVING_PLATFORM==='undefined'||GDMINI_MOVING_PLATFORM){
      const layers=wasFloor?this.platform_floor_layers:this.#wall?this.platform_wall_layers:0
      if(platform?.[alive]&&platform.is_inside_tree()&&(platform.collision_layer&layers)){
        const provider=tree.services.motion as BodyQuery2D|undefined
        carry=provider?.velocityFor?.(platform,this.global_position)??this.#platformVelocity
      }else if((typeof GDMINI_TILE_SURFACES==='undefined'||GDMINI_TILE_SURFACES)&&this.#tile){
        const {node,rid,layer,surface}=this.#tile
        if(node[alive]&&node.is_inside_tree()&&(layer&layers)&&'has_body_rid' in node&&
          typeof node.has_body_rid==='function'&&node.has_body_rid(rid)){
          carry=surfaceVelocity(surface,this.global_position)
          exclude=rid
        }
        this.#tile=undefined
      }
      this.#platform=undefined;this.#platformVelocity=zero
    }
    this.#hits.length=0
    this.#last=this.#floorNormal=zero
    this.#floor=this.#ceiling=this.#wall=false
    if((typeof GDMINI_MOVING_PLATFORM==='undefined'||GDMINI_MOVING_PLATFORM)&&!small(carry)){
      const {hit}=this[bodyMotion](carry.times(tree.dt),false,this.#margin,true,false,exclude)
      if(hit)this.#classify(hit)
    }
    const motion=this.velocity.times(tree.dt)
    if(this.#motionMode===1)this.#floating(motion)
    else this.#grounded(motion,wasFloor,previousNormal)
    const delta=this.get_position_delta()
    this.#real=new Vector2(delta.x/f(tree.dt),delta.y/f(tree.dt))
    if((typeof GDMINI_MOVING_PLATFORM==='undefined'||GDMINI_MOVING_PLATFORM)&&!this.#floor&&!this.#wall&&
        this.platform_on_leave!==2&&!small(carry)){
      if(this.platform_on_leave===1&&dot(carry,this.#up)<0)carry=slide(carry,this.#up)
      this.velocity=this.velocity.plus(carry)
    }
    return this.#hits.length>0
  }
  #floating(motion:Vector2){
    for(let i=0;i<this.#max;i++){
      const {hit,travel,remainder}=this[bodyMotion](motion,false,this.#margin,true,false)
      this.#last=travel
      if(!hit)break
      const n=this.#classify(hit)
      if(small(remainder))break
      if(this.#wallAngle&&hit.get_angle(this.velocity.normalized().times(-1))<this.#wallAngle+.01)break
      const tangent=slide(remainder,n)
      motion=i===0?tangent.normalized().times(f(motion.length()-travel.length())):tangent
      if(dot(motion,this.velocity)<=0||small(motion))break
    }
  }
  #grounded(motion:Vector2,wasFloor:boolean,previousNormal:Vector2){
    const up=this.#up,horizontal=slide(motion,up),rising=dot(this.velocity,up)>0
    let sliding=!this.floor_stop_on_slope,constant=sliding,prior=zero
    for(let i=0;i<this.#max;i++){
      const before=this.global_position
      const {hit,travel,remainder}=this[bodyMotion](motion,false,this.#margin,true,!sliding)
      this.#last=travel
      if(hit){
        const n=this.#classify(hit)
        if(this.#floor&&this.floor_stop_on_slope&&this.velocity.normalized().plus(up).length()<.01){
          if(travel.length()<=this.#margin+epsilon)this.global_position=this.global_position.minus(travel)
          this.velocity=this.#last=zero
          break
        }
        if(small(remainder))break
        if(this.floor_block_on_wall&&this.#wall&&dot(horizontal,n)<=0){
          if(wasFloor&&!this.#floor&&!rising){
            if(travel.length()<=this.#margin+epsilon)this.global_position=this.global_position.minus(travel)
            this.#snapFloor(true)
            this.velocity=this.#last=zero
            break
          }
          motion=this.#floor?remainder:slide(project(remainder,up),n)
        }else if(this.floor_constant_speed&&this.is_on_floor_only()&&constant&&wasFloor&&dot(motion,n)<0){
          constant=false
          const distance=f(horizontal.length()-slide(travel,up).length())-slide(prior,up).length()
          motion=slide(remainder,n).normalized().times(distance)
        }else if((sliding||!this.#floor)&&(!this.#ceiling||this.slide_on_ceiling||!rising)){
          const tangent=slide(remainder,n)
          motion=dot(tangent,this.velocity)>0?tangent:zero
          if(this.slide_on_ceiling&&this.#ceiling)this.velocity=rising?slide(this.velocity,n):project(this.velocity,up)
        }else{
          motion=remainder
          if(this.#ceiling&&!this.slide_on_ceiling&&rising){
            this.velocity=slide(this.velocity,up)
            motion=slide(motion,up)
          }
        }
        prior=travel
      }else if(this.floor_constant_speed&&!i&&wasFloor&&!rising&&this.#snapFloor(false,true)){
        constant=false;sliding=true
        this.global_position=before
        motion=slide(motion,previousNormal).normalized().times(horizontal.length())
      }else break
      constant=!constant&&!sliding
      sliding=true
      if(small(motion))break
    }
    if(wasFloor&&!rising)this.#snapFloor()
    if(this.is_on_wall_only()&&dot(horizontal,this.#hits[0].get_normal())<0){
      const tangent=slide(this.velocity,this.#hits[0].get_normal())
      const vertical=project(this.velocity,up)
      this.velocity=dot(horizontal,tangent)<0?vertical:vertical.plus(slide(tangent,up))
    }
    if(this.#floor&&!rising)this.velocity=slide(this.velocity,up)
  }
}

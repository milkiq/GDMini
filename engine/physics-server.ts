import {Transform2D} from './affine.js'
import {PhysicsBody2D,StaticBody2D} from './character.js'
import {AnimatableBody2D} from './moving-platform.js'
import {alive,RefCounted} from './object.js'
import type {BodyQuery2D,Contact2D,Motion2D} from './physics-hit.js'
import {PhysicsMaterial} from './physics-material.js'
import {PhysicsDirectBodyState2D,RigidBody2D,rigidState} from './rigid-body.js'
import {Vector2} from './value.js'
import {objectRID,ridOwner} from './variants.js'
import {World2D} from './world.js'
import {JointServer} from './joint-server.js'
declare const GDMINI_JOINT_SERVER_2D:boolean

type Handle=object|null
const zero=/* @__PURE__ */ new Vector2()
const output=Symbol('output')
function resolve(id:Handle){
  const owner=ridOwner(id)
  if(!(owner instanceof PhysicsBody2D)||!owner[alive])throw TypeError('Invalid body RID')
  return owner
}
function dynamic(id:Handle){
  const owner=resolve(id)
  if(!(owner instanceof RigidBody2D))throw TypeError('Expected a rigid body RID')
  return owner
}
function provider(owner:PhysicsBody2D){
  const service=owner.get_tree().services.motion as BodyQuery2D|undefined
  if(!service)throw Error('No motion provider')
  return service
}

export class PhysicsTestMotionParameters2D extends RefCounted {
  from=new Transform2D()
  motion=zero
  margin=Math.fround(.08)
  collide_separation_ray=false
  recovery_as_collision=false
  #bodies:Handle[]=[]
  #objects:number[]=[]
  get exclude_bodies(){return this.#bodies.slice()}
  set exclude_bodies(list:Handle[]){this.#bodies=list.slice()}
  get exclude_objects(){return this.#objects.slice()}
  set exclude_objects(list:number[]){this.#objects=list.slice()}
  set_from(value:Transform2D){this.from=value}
  get_from(){return this.from}
  set_motion(value:Vector2){this.motion=value}
  get_motion(){return this.motion}
  set_margin(value:number){this.margin=value}
  get_margin(){return this.margin}
  set_exclude_bodies(value:Handle[]){this.exclude_bodies=value}
  get_exclude_bodies(){return this.exclude_bodies}
  set_exclude_objects(value:number[]){this.exclude_objects=value}
  get_exclude_objects(){return this.exclude_objects}
  set_collide_separation_ray_enabled(value:boolean){this.collide_separation_ray=value}
  is_collide_separation_ray_enabled(){return this.collide_separation_ray}
  set_recovery_as_collision_enabled(value:boolean){this.recovery_as_collision=value}
  is_recovery_as_collision_enabled(){return this.recovery_as_collision}
}
export class PhysicsTestMotionResult2D extends RefCounted {
  #motion?:Motion2D;
  #last?:Omit<Contact2D,'collider'|'localShape'|'colliderShape'|'surface'>;
  [output](motion:Motion2D){
    this.#motion=motion
    // A miss refreshes travel and clears the object ID. Native 4.8 keeps
    // the last geometric result and RID, without retaining the old node.
    if(motion.contact){
      const {normal,point,depth,colliderRID,collider,velocity,localShapeIndex,colliderShapeIndex,safe,unsafe}=motion.contact
      this.#last={normal,point,depth,colliderRID:colliderRID??objectRID(collider),velocity,localShapeIndex,colliderShapeIndex,safe,unsafe}
    }
  }
  get_travel(){return this.#motion?.travel??zero}
  get_remainder(){return this.#motion?.remainder??zero}
  get_collision_point(){return this.#last?.point??zero}
  get_collision_normal(){return this.#last?.normal??zero}
  get_collider_velocity(){return this.#last?.velocity??zero}
  get_collider_id(){return this.#motion?.contact?.collider.get_instance_id()??0}
  get_collider_rid(){return this.#last?.colliderRID??null}
  get_collider(){
    const node=this.#motion?.contact?.collider
    return node?.[alive]?node:null
  }
  get_collider_shape(){return this.#last?.colliderShapeIndex??0}
  get_collision_local_shape(){return this.#last?.localShapeIndex??0}
  get_collision_depth(){return this.#last?.depth??0}
  get_collision_safe_fraction(){return this.#last?.safe??0}
  get_collision_unsafe_fraction(){return this.#last?.unsafe??0}
}

// RIDs here are issued by scene objects. Standalone bodies and custom
// spaces require independent lifetimes, which this runtime does not expose.
const PhysicsBase=(typeof GDMINI_JOINT_SERVER_2D==='undefined'||GDMINI_JOINT_SERVER_2D?
  JointServer:class {}) as typeof JointServer
export class PhysicsServer2D extends PhysicsBase {
  private constructor(){super()}
  static space_get_direct_state(id:Handle){
    const world=ridOwner(id)
    return world instanceof World2D?world.direct_space_state:null
  }
  static body_get_space(id:Handle){
    const body=resolve(id)
    return body.is_inside_tree()&&body.$physicsMode!==0?body.get_world_2d()?.space??null:null
  }
  static body_get_mode(id:Handle){
    const body=resolve(id)
    if(body.$physicsMode===1)return 0
    return body instanceof RigidBody2D?body.freeze?body.freeze_mode:body.lock_rotation?3:2:
      body instanceof StaticBody2D&&!(body instanceof AnimatableBody2D)?0:1
  }
  static body_get_shape_count(id:Handle){
    const body=resolve(id)
    return body.get_shape_owners().reduce((n,key)=>n+body.shape_owner_get_shape_count(key),0)
  }
  static body_get_shape(id:Handle,index:number){
    const body=resolve(id),key=body.shape_find_owner(index)
    if(key<0)return null
    for(let i=0;i<body.shape_owner_get_shape_count(key);i++)
      if(body.shape_owner_get_shape_index(key,i)===index)return body.shape_owner_get_shape(key,i)?.get_rid()??null
    return null
  }
  static body_get_shape_transform(id:Handle,index:number){
    const body=resolve(id),key=body.shape_find_owner(index)
    return key<0?new Transform2D():body.shape_owner_get_transform(key)
  }
  static body_set_shape_disabled(id:Handle,index:number,disabled:boolean){
    const body=resolve(id),key=body.shape_find_owner(index)
    if(key>=0){
      if(body.shape_owner_get_shape_count(key)!==1)throw Error('A polygon owner contains multiple shapes')
      body.shape_owner_set_disabled(key,disabled)
    }
  }
  static body_get_object_instance_id(id:Handle){return resolve(id).get_instance_id()}
  static body_set_continuous_collision_detection_mode(id:Handle,v:number){dynamic(id).continuous_cd=v}
  static body_get_continuous_collision_detection_mode(id:Handle){return dynamic(id).continuous_cd}
  static body_set_collision_layer(id:Handle,v:number){resolve(id).collision_layer=v}
  static body_get_collision_layer(id:Handle){return resolve(id).collision_layer}
  static body_set_collision_priority(id:Handle,value:number){
    if(!(value>0&&Number.isFinite(Math.fround(value))))throw RangeError('Invalid collision priority')
    resolve(id).$serverPriority=Math.fround(value)
  }
  static body_get_collision_priority(id:Handle){return resolve(id).$serverPriority}
  static body_set_collision_mask(id:Handle,v:number){resolve(id).collision_mask=v}
  static body_get_collision_mask(id:Handle){return resolve(id).collision_mask}
  static body_get_direct_state(id:Handle){
    const body=resolve(id)
    if(!body.is_inside_tree())return null
    if(body instanceof RigidBody2D)return body[rigidState]
    const state=new PhysicsDirectBodyState2D(body),motion=provider(body)
    state.linear_velocity=motion.velocityFor?.(body,body.global_position)??zero
    state.angular_velocity=motion.angularFor?.(body)??0
    state.inverse_mass=0
    state.sleeping=!state.linear_velocity.length()&&!state.angular_velocity
    state.step=body.get_tree().physicsDelta
    state.total_gravity=body.get_gravity()
    return state
  }
  static body_get_state(id:Handle,key:number):unknown{
    const body=resolve(id),state=this.body_get_direct_state(id)
    switch(key){
      case 0:return state?.transform??body.global_transform
      case 1:return state?.linear_velocity??zero
      case 2:return state?.angular_velocity??0
      case 3:return state?.sleeping??true
      case 4:return body instanceof RigidBody2D?body.can_sleep:true
      default:throw RangeError('Unknown body state')
    }
  }
  static body_set_state(id:Handle,key:number,value:unknown){
    const body=resolve(id)
    if(key===0&&value instanceof Transform2D){
      if(body instanceof RigidBody2D){
        body[rigidState].transform=value
        body[rigidState].wake()
      }else body.global_transform=value
    }else if(key===1&&value instanceof Vector2&&body instanceof StaticBody2D)body.constant_linear_velocity=value
    else if(key===2&&typeof value==='number'&&body instanceof StaticBody2D)body.constant_angular_velocity=value
    else if(body instanceof RigidBody2D){
      const state=body[rigidState]
      if(key===1&&value instanceof Vector2){state.linear_velocity=value;state.wake()}
      else if(key===2&&typeof value==='number'){state.angular_velocity=value;state.wake()}
      else if(key===3&&typeof value==='boolean')state.set_sleep_state(value)
      else if(key===4&&typeof value==='boolean')body.can_sleep=value
      else throw TypeError('Invalid rigid body state')
    }else throw TypeError('Invalid body state')
  }
  static body_get_param(id:Handle,key:number):unknown{
    const body=resolve(id),m=body instanceof RigidBody2D||body instanceof StaticBody2D?body.physics_material_override:null
    if(key===0)return !m?0:m.absorbent?-m.bounce:m.bounce
    if(key===1)return !m?1:m.rough?-m.friction:m.friction
    const b=dynamic(id),s=b[rigidState]
    switch(key){
      case 2:return b.mass
      case 3:return b.inertia||(s.inverse_inertia?1/s.inverse_inertia:0)
      case 4:return s.center_of_mass_local
      case 5:return b.gravity_scale
      case 6:return b.linear_damp_mode
      case 7:return b.angular_damp_mode
      case 8:return b.linear_damp
      case 9:return b.angular_damp
      default:throw RangeError('Unknown body parameter')
    }
  }
  static body_set_param(id:Handle,key:number,value:unknown){
    const body=resolve(id)
    if((key===0||key===1)&&typeof value==='number'&&(body instanceof RigidBody2D||body instanceof StaticBody2D)){
      const m=body.physics_material_override?.duplicate()??new PhysicsMaterial()
      if(key===0){m.bounce=Math.abs(value);m.absorbent=value<0}
      else{m.friction=Math.abs(value);m.rough=value<0}
      body.physics_material_override=m
      return
    }
    const b=dynamic(id)
    if(key===4&&value instanceof Vector2){b.center_of_mass_mode=1;b.center_of_mass=value;return}
    if(typeof value!=='number')throw TypeError('Expected a numeric body parameter')
    switch(key){
      case 2:b.mass=value;break
      case 3:b.inertia=value;break
      case 5:b.gravity_scale=value;break
      case 6:b.linear_damp_mode=value;break
      case 7:b.angular_damp_mode=value;break
      case 8:b.linear_damp=value;break
      case 9:b.angular_damp=value;break
      default:throw RangeError('Unknown body parameter')
    }
  }
  static body_reset_mass_properties(id:Handle){
    const b=dynamic(id)
    b.inertia=0;b.center_of_mass_mode=0;b.center_of_mass=zero
  }
  static body_apply_central_impulse(id:Handle,v:Vector2){dynamic(id).apply_central_impulse(v)}
  static body_apply_torque_impulse(id:Handle,v:number){dynamic(id).apply_torque_impulse(v)}
  static body_apply_impulse(id:Handle,v:Vector2,p=zero){dynamic(id).apply_impulse(v,p)}
  static body_apply_central_force(id:Handle,v:Vector2){dynamic(id).apply_central_force(v)}
  static body_apply_force(id:Handle,v:Vector2,p=zero){dynamic(id).apply_force(v,p)}
  static body_apply_torque(id:Handle,v:number){dynamic(id).apply_torque(v)}
  static body_add_constant_central_force(id:Handle,v:Vector2){dynamic(id).add_constant_central_force(v)}
  static body_add_constant_force(id:Handle,v:Vector2,p=zero){dynamic(id).add_constant_force(v,p)}
  static body_add_constant_torque(id:Handle,v:number){dynamic(id).add_constant_torque(v)}
  static body_set_constant_force(id:Handle,v:Vector2){dynamic(id).constant_force=v}
  static body_get_constant_force(id:Handle){return dynamic(id).constant_force}
  static body_set_constant_torque(id:Handle,v:number){dynamic(id).constant_torque=v}
  static body_get_constant_torque(id:Handle){return dynamic(id).constant_torque}
  static body_set_axis_velocity(id:Handle,v:Vector2){dynamic(id).set_axis_velocity(v)}
  static body_add_collision_exception(id:Handle,other:Handle){resolve(id).add_collision_exception_with(resolve(other))}
  static body_remove_collision_exception(id:Handle,other:Handle){resolve(id).remove_collision_exception_with(resolve(other))}
  static body_set_max_contacts_reported(id:Handle,count:number){dynamic(id).max_contacts_reported=count}
  static body_get_max_contacts_reported(id:Handle){return dynamic(id).max_contacts_reported}
  static body_set_omit_force_integration(id:Handle,v:boolean){dynamic(id).custom_integrator=v}
  static body_is_omitting_force_integration(id:Handle){return dynamic(id).custom_integrator}
  static body_test_motion(id:Handle,p:PhysicsTestMotionParameters2D,out?:PhysicsTestMotionResult2D|null){
    const body=resolve(id),motion=provider(body)
    const hit=motion.testMotion(p.from.origin,p.motion,body,p.margin,p.recovery_as_collision,p.from.affine,
      {rids:new Set(p.exclude_bodies),ids:new Set(p.exclude_objects),separation:p.collide_separation_ray})
    out?.[output](hit)
    return hit.collided
  }
}

import {Transform2D} from './affine.js'
import type {Node2D} from './canvas.js'
import {PhysicsBody2D} from './character.js'
import {alive,GDObject,Signal} from './object.js'
import {dot,type BodyQuery2D} from './physics-hit.js'
import type {PhysicsMaterial} from './physics-material.js'
import {entered,leaving} from './tree.js'
import {Vector2} from './value.js'

const f=Math.fround
const zero=/* @__PURE__ */ new Vector2()
const cross=(r:Vector2,v:Vector2)=>f(r.x*v.y-r.y*v.x)
export const rigidState=Symbol('rigidState')
export const rigidSync=Symbol('rigidSync')
export type RigidContact={
  node:Node2D;rid:object;shape:number;otherShape:number;point:Vector2;otherPoint:Vector2
  normal:Vector2;velocity:Vector2;otherVelocity:Vector2;impulse:Vector2;nextImpulse?:Vector2
}

// The body publishes the previous step at synchronization. PhysicsServer2D
// and impulses operate on this state immediately, even between two flushes.
export class PhysicsDirectBodyState2D extends GDObject {
  inverse_mass=1
  inverse_inertia=0
  step=0
  total_gravity=zero
  total_linear_damp=0
  total_angular_damp=0
  center_of_mass_local=zero
  linear_velocity=zero
  angular_velocity=0
  sleeping=false
  contacts:RigidContact[]=[]
  force=zero
  torque=0
  constantForce=zero
  constantTorque=0
  idleTime=0
  pending=false
  pose=new Transform2D()
  constructor(readonly owner?:PhysicsBody2D){super()}
  get transform(){return this.pending||!this.owner?this.pose:this.owner.global_transform}
  set transform(v:Transform2D){this.pose=v;this.pending=true}
  get center_of_mass(){return this.transform.basis_xform(this.center_of_mass_local)}
  get collision_layer(){return this.owner?.collision_layer??0}
  set collision_layer(v:number){if(this.owner)this.owner.collision_layer=v}
  get collision_mask(){return this.owner?.collision_mask??0}
  set collision_mask(v:number){if(this.owner)this.owner.collision_mask=v}
  get_velocity_at_local_position(offset:Vector2){
    const r=offset.minus(this.center_of_mass)
    return this.linear_velocity.plus(new Vector2(-r.y*this.angular_velocity,r.x*this.angular_velocity))
  }
  wake(){
    if(!this.inverse_mass)return
    this.sleeping=false
    this.idleTime=0
  }
  set_sleep_state(value:boolean){
    if(value){this.linear_velocity=zero;this.angular_velocity=0;this.sleeping=true}
    else this.wake()
  }
  is_sleeping(){return this.sleeping}
  apply_central_impulse(impulse:Vector2){
    this.wake()
    this.linear_velocity=this.linear_velocity.plus(impulse.times(this.inverse_mass))
  }
  apply_torque_impulse(impulse:number){
    this.wake()
    this.angular_velocity=f(this.angular_velocity+impulse*this.inverse_inertia)
  }
  apply_impulse(impulse:Vector2,position=zero){
    this.apply_central_impulse(impulse)
    this.apply_torque_impulse(cross(position.minus(this.center_of_mass),impulse))
  }
  apply_central_force(force=zero){this.wake();this.force=this.force.plus(force)}
  apply_torque(torque:number){this.wake();this.torque=f(this.torque+torque)}
  apply_force(force:Vector2,position=zero){
    this.apply_central_force(force)
    this.apply_torque(cross(position.minus(this.center_of_mass),force))
  }
  add_constant_central_force(force=zero){this.set_constant_force(this.constantForce.plus(force))}
  add_constant_torque(torque:number){this.set_constant_torque(this.constantTorque+torque)}
  add_constant_force(force:Vector2,position=zero){
    this.add_constant_central_force(force)
    this.add_constant_torque(cross(position.minus(this.center_of_mass),force))
  }
  set_constant_force(v:Vector2){this.constantForce=v;if(v.x||v.y)this.wake()}
  get_constant_force(){return this.constantForce}
  set_constant_torque(v:number){this.constantTorque=f(v);if(v)this.wake()}
  get_constant_torque(){return this.constantTorque}
  integrate_forces(){
    const dt=this.step
    this.linear_velocity=this.linear_velocity.times(Math.max(0,1-dt*this.total_linear_damp)).plus(this.total_gravity.times(dt))
    this.angular_velocity=f(this.angular_velocity*Math.max(0,1-dt*this.total_angular_damp))
  }
  get_contact_count(){return this.contacts.length}
  get_contact_local_position(i:number){return this.contacts[i]?.point??zero}
  get_contact_local_normal(i:number){return this.contacts[i]?.normal??zero}
  get_contact_local_shape(i:number){return this.contacts[i]?.shape??0}
  get_contact_local_velocity_at_position(i:number){return this.contacts[i]?.velocity??zero}
  get_contact_collider(i:number){return this.contacts[i]?.rid??null}
  get_contact_collider_position(i:number){return this.contacts[i]?.otherPoint??zero}
  get_contact_collider_id(i:number){return this.contacts[i]?.node.get_instance_id()??0}
  get_contact_collider_object(i:number){
    const node=this.contacts[i]?.node
    return node?.[alive]?node:null
  }
  get_contact_collider_shape(i:number){return this.contacts[i]?.otherShape??0}
  get_contact_collider_velocity_at_position(i:number){return this.contacts[i]?.otherVelocity??zero}
  get_contact_impulse(i:number){return this.contacts[i]?.impulse??zero}
  get_space_state(){return this.owner?.get_world_2d()?.direct_space_state??null}
  get_total_gravity(){return this.total_gravity}
  get_total_linear_damp(){return this.total_linear_damp}
  get_total_angular_damp(){return this.total_angular_damp}
  get_center_of_mass(){return this.center_of_mass}
  get_center_of_mass_local(){return this.center_of_mass_local}
  get_inverse_mass(){return this.inverse_mass}
  get_inverse_inertia(){return this.inverse_inertia}
  set_linear_velocity(value:Vector2){this.linear_velocity=value}
  get_linear_velocity(){return this.linear_velocity}
  set_angular_velocity(value:number){this.angular_velocity=value}
  get_angular_velocity(){return this.angular_velocity}
  set_transform(value:Transform2D){this.transform=value}
  get_transform(){return this.transform}
  set_collision_layer(value:number){this.collision_layer=value}
  get_collision_layer(){return this.collision_layer}
  set_collision_mask(value:number){this.collision_mask=value}
  get_collision_mask(){return this.collision_mask}
  get_step(){return this.step}
}

type Tracked=Map<Node2D,Map<string,RigidContact>>
type ShapeEvent=[object,Node2D,number,number]
function nonnegative(value:number){
  if(!(value>=0&&Number.isFinite(f(value))))throw RangeError('Nonnegative finite value required')
  return f(value)
}
export class RigidBody2D extends PhysicsBody2D {
  protected override $physicsChanged(mode:number){
    const state=this[rigidState]
    if(mode!==2)state.pending=false
    if(mode===1){
      state.linear_velocity=zero;state.angular_velocity=0
      state.inverse_mass=0;state.inverse_inertia=0
    }
  }
  readonly body_entered=new Signal<[Node2D]>(this)
  readonly body_exited=new Signal<[Node2D]>(this)
  readonly body_shape_entered=new Signal<ShapeEvent>(this)
  readonly body_shape_exited=new Signal<ShapeEvent>(this)
  readonly sleeping_state_changed=new Signal<[]>(this)
  readonly [rigidState]=new PhysicsDirectBodyState2D(this)
  #mass=1
  #inertia=0
  #velocity=zero
  #spin=0
  #sleeping=false
  #canSleep=true
  #freeze=false
  #maxContacts=0
  #monitor=false
  #tracked:Tracked=new Map()
  #locked=false
  #linearDamp=0
  #angularDamp=0
  physics_material_override:PhysicsMaterial|null=null
  center_of_mass_mode=0
  center_of_mass=zero
  gravity_scale=1
  freeze_mode=0
  custom_integrator=false
  continuous_cd=0
  linear_damp_mode=0
  angular_damp_mode=0
  override [entered](){
    super[entered]()
    const provider=this.get_tree().services.motion as BodyQuery2D|undefined
    provider?.watchCharacter?.(this)
  }
  override [leaving](){
    this.#tracked.clear()
    this[rigidState].pending=false
    this[rigidState].contacts=[]
    super[leaving]()
  }
  get mass(){return this.#mass}
  set mass(v:number){
    if(!(v>0))throw RangeError('Positive mass required')
    this.#mass=nonnegative(v)
  }
  get inertia(){return this.#inertia}
  set inertia(v:number){this.#inertia=nonnegative(v)}
  get linear_damp(){return this.#linearDamp}
  set linear_damp(v:number){this.#linearDamp=nonnegative(v)}
  get angular_damp(){return this.#angularDamp}
  set angular_damp(v:number){this.#angularDamp=nonnegative(v)}
  get max_contacts_reported(){return this.#maxContacts}
  set max_contacts_reported(v:number){
    if(!Number.isInteger(v)||v<0)throw RangeError('Nonnegative contact limit required')
    this.#maxContacts=v
  }
  get contact_monitor(){return this.#monitor}
  set contact_monitor(v:boolean){this.#monitor=v;if(!v)this.#tracked.clear()}
  get freeze(){return this.#freeze}
  set freeze(v:boolean){
    if(this.#freeze===v)return
    this.#freeze=v
    const s=this[rigidState]
    if(v)s.pending=false
    s.inverse_mass=v?0:f(1/this.mass)
    s.inverse_inertia=0
    s.set_sleep_state(v)
  }
  get can_sleep(){return this.#canSleep}
  set can_sleep(v:boolean){this.#canSleep=v;if(!v)this[rigidState].wake()}
  get sleeping(){return this.#sleeping}
  set sleeping(v:boolean){this.#sleeping=v;this[rigidState].set_sleep_state(v)}
  get lock_rotation(){return this.#locked}
  set lock_rotation(v:boolean){
    this.#locked=v
    if(v){this[rigidState].inverse_inertia=0;this[rigidState].angular_velocity=0}
  }
  get linear_velocity(){return this.#velocity}
  set linear_velocity(v:Vector2){this.#velocity=v;this[rigidState].linear_velocity=v;this[rigidState].wake()}
  get angular_velocity(){return this.#spin}
  set angular_velocity(v:number){this.#spin=f(v);this[rigidState].angular_velocity=this.#spin;this[rigidState].wake()}
  get constant_force(){return this[rigidState].constantForce}
  set constant_force(v:Vector2){this[rigidState].set_constant_force(v)}
  get constant_torque(){return this[rigidState].constantTorque}
  set constant_torque(v:number){this[rigidState].set_constant_torque(v)}
  override get_gravity(){return this[rigidState].total_gravity}
  get_velocity_at_local_position(position:Vector2){return this[rigidState].get_velocity_at_local_position(position)}
  get_velocity_at_position(point:Vector2){return this.get_velocity_at_local_position(point.minus(this.global_position))}
  set_axis_velocity(v:Vector2){
    const n=v.normalized()
    this.linear_velocity=this.linear_velocity.minus(n.times(dot(this.linear_velocity,n))).plus(v)
  }
  apply_central_impulse(impulse=zero){this[rigidState].apply_central_impulse(impulse)}
  apply_impulse(impulse:Vector2,position=zero){this[rigidState].apply_impulse(impulse,position)}
  apply_torque_impulse(impulse:number){this[rigidState].apply_torque_impulse(impulse)}
  apply_central_force(force:Vector2){this[rigidState].apply_central_force(force)}
  apply_force(force:Vector2,position=zero){this[rigidState].apply_force(force,position)}
  apply_torque(torque:number){this[rigidState].apply_torque(torque)}
  add_constant_central_force(force:Vector2){this[rigidState].add_constant_central_force(force)}
  add_constant_force(force:Vector2,position=zero){this[rigidState].add_constant_force(force,position)}
  add_constant_torque(torque:number){this[rigidState].add_constant_torque(torque)}
  get_contact_count(){return this[rigidState].contacts.length}
  get_colliding_bodies(){return Array.from(this.#tracked.keys()).filter(n=>n[alive]&&n.is_inside_tree())}
  _integrate_forces(_state:PhysicsDirectBodyState2D){}
  #publish(s:PhysicsDirectBodyState2D){
    this.global_transform=s.pose
    this.#velocity=s.linear_velocity
    this.#spin=s.angular_velocity
    if(this.#sleeping!==s.sleeping){
      this.#sleeping=s.sleeping
      this.sleeping_state_changed.emit()
    }
  }
  [rigidSync](){
    const s=this[rigidState]
    if(!s.pending)return
    this.#publish(s)
    if(this._integrate_forces!==RigidBody2D.prototype._integrate_forces&&this.is_inside_tree()){
      this._integrate_forces(s)
      if(this.is_inside_tree())this.#publish(s)
    }
    s.pending=false
    if(!this.#monitor||!this.is_inside_tree())return
    const next:Tracked=new Map(),previous=this.#tracked
    for(const hit of s.contacts){
      const other=hit.node
      if(!other[alive]||!other.is_inside_tree())continue
      let shapes=next.get(other)
      if(!shapes)next.set(other,shapes=new Map())
      shapes.set(hit.shape+':'+hit.otherShape,hit)
    }
    this.#tracked=next
    for(const [other,shapes] of previous){
      if(!other[alive])continue
      if(!next.has(other))this.body_exited.emit(other)
      for(const [key,hit] of shapes)if(!next.get(other)?.has(key))
        this.body_shape_exited.emit(hit.rid,other,hit.otherShape,hit.shape)
    }
    for(const [other,shapes] of next){
      if(!previous.has(other))this.body_entered.emit(other)
      for(const [key,hit] of shapes)if(!previous.get(other)?.has(key))
        this.body_shape_entered.emit(hit.rid,other,hit.otherShape,hit.shape)
    }
  }
  set_mass(value:number){this.mass=value}
  get_mass(){return this.mass}
  set_inertia(value:number){this.inertia=value}
  get_inertia(){return this.inertia}
  set_center_of_mass_mode(value:number){this.center_of_mass_mode=value}
  get_center_of_mass_mode(){return this.center_of_mass_mode}
  set_center_of_mass(value:Vector2){this.center_of_mass=value}
  get_center_of_mass(){return this.center_of_mass}
  set_physics_material_override(value:PhysicsMaterial|null){this.physics_material_override=value}
  get_physics_material_override(){return this.physics_material_override}
  set_gravity_scale(value:number){this.gravity_scale=value}
  get_gravity_scale(){return this.gravity_scale}
  set_linear_damp_mode(value:number){this.linear_damp_mode=value}
  get_linear_damp_mode(){return this.linear_damp_mode}
  set_angular_damp_mode(value:number){this.angular_damp_mode=value}
  get_angular_damp_mode(){return this.angular_damp_mode}
  set_linear_damp(value:number){this.linear_damp=value}
  get_linear_damp(){return this.linear_damp}
  set_angular_damp(value:number){this.angular_damp=value}
  get_angular_damp(){return this.angular_damp}
  set_linear_velocity(value:Vector2){this.linear_velocity=value}
  get_linear_velocity(){return this.linear_velocity}
  set_angular_velocity(value:number){this.angular_velocity=value}
  get_angular_velocity(){return this.angular_velocity}
  set_max_contacts_reported(value:number){this.max_contacts_reported=value}
  get_max_contacts_reported(){return this.max_contacts_reported}
  set_continuous_collision_detection_mode(value:number){this.continuous_cd=value}
  get_continuous_collision_detection_mode(){return this.continuous_cd}
  set_constant_force(value:Vector2){this.constant_force=value}
  get_constant_force(){return this.constant_force}
  set_constant_torque(value:number){this.constant_torque=value}
  get_constant_torque(){return this.constant_torque}
  set_sleeping(value:boolean){this.sleeping=value}
  is_sleeping(){return this.sleeping}
  set_lock_rotation_enabled(value:boolean){this.lock_rotation=value}
  is_lock_rotation_enabled(){return this.lock_rotation}
  set_freeze_enabled(value:boolean){this.freeze=value}
  is_freeze_enabled(){return this.freeze}
  set_freeze_mode(value:number){this.freeze_mode=value}
  get_freeze_mode(){return this.freeze_mode}
  set_use_custom_integrator(value:boolean){this.custom_integrator=value}
  is_using_custom_integrator(){return this.custom_integrator}
  set_contact_monitor(value:boolean){this.contact_monitor=value}
  is_contact_monitor_enabled(){return this.contact_monitor}
  set_can_sleep(value:boolean){this.can_sleep=value}
  is_able_to_sleep(){return this.can_sleep}
}

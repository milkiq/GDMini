import type {PhysicsBody2D} from './character.js'
import {Joint2D,buildJoint,jointState} from './joint.js'
import {biasVelocity,contactPair,zero,type JointSolver} from './joint-step.js'
import {vectorAngle,vectorRotated} from './value.js'

const f=Math.fround
function clamp(v:number,lo:number,hi:number){return Math.max(lo,Math.min(hi,v))}
export class PinJoint2D extends Joint2D {
  #params=[0,0,0,0]
  #flags=[false,false]
  #param(i:number,v:number){
    v=f(v)
    if(this.#params[i]!==v)this.#params[i]=this[jointState].params[i]=v
  }
  #flag(i:number,v:boolean){
    if(this.#flags[i]!==v)this.#flags[i]=this[jointState].flags[i]=v
  }
  get softness(){return this.#params[0]}
  set softness(v:number){this.#param(0,v)}
  set_softness(v:number){this.softness=v}
  get_softness(){return this.softness}
  get angular_limit_upper(){return this.#params[1]}
  set angular_limit_upper(v:number){this.#param(1,v)}
  set_angular_limit_upper(v:number){this.angular_limit_upper=v}
  get_angular_limit_upper(){return this.angular_limit_upper}
  get angular_limit_lower(){return this.#params[2]}
  set angular_limit_lower(v:number){this.#param(2,v)}
  set_angular_limit_lower(v:number){this.angular_limit_lower=v}
  get_angular_limit_lower(){return this.angular_limit_lower}
  get motor_target_velocity(){return this.#params[3]}
  set motor_target_velocity(v:number){this.#param(3,v)}
  set_motor_target_velocity(v:number){this.motor_target_velocity=v}
  get_motor_target_velocity(){return this.motor_target_velocity}
  get angular_limit_enabled(){return this.#flags[0]}
  set angular_limit_enabled(v:boolean){this.#flag(0,v)}
  set_angular_limit_enabled(v:boolean){this.angular_limit_enabled=v}
  is_angular_limit_enabled(){return this.angular_limit_enabled}
  get motor_enabled(){return this.#flags[1]}
  set motor_enabled(v:boolean){this.#flag(1,v)}
  set_motor_enabled(v:boolean){this.motor_enabled=v}
  is_motor_enabled(){return this.motor_enabled}

  override [buildJoint](first:PhysicsBody2D,second:PhysicsBody2D):JointSolver{
    const state=this[jointState],origin=this.global_position
    const x=first.to_local(origin),y=second.to_local(origin)
    const initial=vectorAngle(second.global_position.minus(first.global_position))
    state.type=0
    state.params=this.#params.slice()
    state.flags=this.#flags.slice()
    let accumulated=zero,torque=0
    return (a,b,dt)=>{
      const [bias,maxBias,maxForce]=state.common
      const [softness,upper,lower,target]=state.params
      const [limits,motor]=state.flags
      const pair=contactPair(a,b,a.pose.basis_xform(x),b.pose.basis_xform(y))
      const project=pair.massMatrix(softness),correction=biasVelocity(pair.delta,bias,dt)
      pair.push(accumulated)
      const limit=f(maxForce*dt),inertia=f(a.inertia+b.inertia)
      let drive=0,lo=-limit,hi=limit
      if(limits){
        // 4.8 measures the angle of the line between the body origins
        // relative to the line at attachment, even for an offset pivot.
        const angle=vectorAngle(vectorRotated(b.pose.origin.minus(a.pose.origin),-initial))
        const error=f(angle>upper?angle-upper:angle<lower?angle-lower:0)
        drive=f(clamp((1+Math.pow(.85,60*dt))*error/dt,-maxBias,maxBias))
        if(Math.abs(drive)<=1e-5)torque=0
        else if(drive<0)lo=0
        else hi=0
      }
      return ()=>{
        const relative=pair.speed()
        if((limits||motor)&&inertia){
          const speed=f(f(b.angular()-a.angular())-(motor?target:0))
          const old=torque
          torque=clamp(f(old-f(f(drive+speed)*f(1/inertia))),lo,hi)
          const change=f(torque-old)
          // The native pin motor scales the angular impulse by each body's
          // inverse inertia before the body applies its torque impulse.
          a.torque(f(-change*a.inertia))
          b.torque(f(change*b.inertia))
        }
        const impulse=project(correction.minus(relative).minus(accumulated.times(softness)))
        pair.push(impulse)
        accumulated=accumulated.plus(impulse)
      }
    }
  }
}

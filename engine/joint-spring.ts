import type {PhysicsBody2D} from './character.js'
import {Joint2D,buildJoint,jointState} from './joint.js'
import {contactPair,type JointSolver} from './joint-step.js'
import {Vector2,vectorDot} from './value.js'

const f=Math.fround
export class DampedSpringJoint2D extends Joint2D {
  #length=50
  #rest=0
  #stiffness=20
  #damping=1
  get length(){return this.#length}
  set length(v:number){this.#length=f(v)}
  get_length(){return this.length}
  set_length(v:number){this.length=v}
  get rest_length(){return this.#rest}
  set rest_length(v:number){
    this.#rest=f(v)
    this[jointState].params[0]=this.#rest||this.#length
  }
  get_rest_length(){return this.rest_length}
  set_rest_length(v:number){this.rest_length=v}
  get stiffness(){return this.#stiffness}
  set stiffness(v:number){this.#stiffness=this[jointState].params[1]=f(v)}
  get_stiffness(){return this.stiffness}
  set_stiffness(v:number){this.stiffness=v}
  get damping(){return this.#damping}
  set damping(v:number){this.#damping=this[jointState].params[2]=f(v)}
  get_damping(){return this.damping}
  set_damping(v:number){this.damping=v}

  override [buildJoint](first:PhysicsBody2D,second:PhysicsBody2D):JointSolver{
    const state=this[jointState],start=this.global_position,end=this.to_global(new Vector2(0,this.length))
    const x=first.to_local(start),y=second.to_local(end)
    state.type=2
    state.params=[this.#rest||end.minus(start).length(),this.#stiffness,this.#damping]
    return (a,b,dt)=>{
      const pair=contactPair(a,b,a.pose.basis_xform(x),b.pose.basis_xform(y))
      const distance=pair.delta.length()
      if(!distance)return
      const n=pair.delta.normalized(),k=pair.along(n)
      if(!k)return
      const [rest,stiffness,damping]=state.params
      const loss=f(1-f(Math.exp(f(f(-damping*dt)*k))))
      const inv=f(1/k)
      pair.push(n.times(f(f(rest-distance)*stiffness)).times(dt))
      // The reference solver carries the previous residual into each pass.
      // A single damping impulse per frame gives a different spring decay.
      let target=0
      return ()=>{
        const speed=f(vectorDot(pair.speed(),n)-target),change=f(-speed*loss)
        target=f(speed+change)
        pair.push(n.times(change).times(inv))
      }
    }
  }
}

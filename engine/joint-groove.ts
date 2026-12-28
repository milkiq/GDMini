import type {PhysicsBody2D} from './character.js'
import {Joint2D,buildJoint,jointState} from './joint.js'
import {biasVelocity,contactPair,cross,zero,type JointSolver} from './joint-step.js'
import {Vector2,vectorDot,vectorLimitLength} from './value.js'

const f=Math.fround
export class GrooveJoint2D extends Joint2D {
  #length=50
  #offset=25
  get length(){return this.#length}
  set length(v:number){this.#length=f(v)}
  get_length(){return this.length}
  set_length(v:number){this.length=v}
  get initial_offset(){return this.#offset}
  set initial_offset(v:number){this.#offset=f(v)}
  get_initial_offset(){return this.initial_offset}
  set_initial_offset(v:number){this.initial_offset=v}

  override [buildJoint](first:PhysicsBody2D,second:PhysicsBody2D):JointSolver{
    const state=this[jointState],start=first.to_local(this.global_position)
    const end=first.to_local(this.to_global(new Vector2(0,this.length)))
    const anchor=second.to_local(this.to_global(new Vector2(0,this.initial_offset)))
    state.type=1
    let accumulated=zero
    return (a,b,dt)=>{
      const p=a.pose.times(start),q=a.pose.times(end),axis=q.minus(p).normalized()
      if(!axis.x&&!axis.y)return
      const n=new Vector2(-axis.y,axis.x),rb=b.pose.basis_xform(anchor)
      const distance=cross(b.pose.origin.plus(rb),n)
      const edge=distance<=cross(p,n)?1:distance>=cross(q,n)?-1:0
      const foot=edge===1?p:edge===-1?q:axis.times(distance).plus(n.times(vectorDot(n,p)))
      const pair=contactPair(a,b,foot.minus(a.pose.origin),rb),project=pair.massMatrix()
      const [bias,maxBias,maxForce]=state.common
      const correction=vectorLimitLength(biasVelocity(pair.delta,bias,dt),maxBias)
      const limit=f(maxForce*dt)
      pair.push(accumulated)
      return ()=>{
        const old=accumulated,j=old.plus(project(correction.minus(pair.speed())))
        // The tangent is free in the interior. An end stop can only push
        // the anchor back into the groove, never pull it toward the stop.
        const normal=n.times(f(vectorDot(j,n)/vectorDot(n,n)))
        accumulated=vectorLimitLength(edge*cross(j,n)>0?j:normal,limit)
        pair.push(accumulated.minus(old))
      }
    }
  }
}

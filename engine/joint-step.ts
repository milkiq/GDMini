// Point constraints for Godot Physics 2D. The bodies and contact solver share
// velocities and impulse application. See Godot-MIT.txt and docs/joints2d.md.
import type {Transform2D} from './affine.js'
import type {PhysicsBody2D} from './character.js'
import type {BodyQuery2D} from './physics-hit.js'
import type {PhysicsDirectBodyState2D} from './rigid-body.js'
import type {SceneTree} from './tree.js'
import {Vector2,vectorDot} from './value.js'

declare const GDMINI_JOINT_BIAS:number
declare const GDMINI_COLLISION_DISABLE_MODE:boolean
const f=Math.fround
export const zero=/* @__PURE__ */new Vector2()
export const cross=(a:Vector2,b:Vector2)=>f(f(a.x*b.y)-f(a.y*b.x))
type Dynamic={pose:Transform2D;center:Vector2;state:PhysicsDirectBodyState2D}
type End={
  pose:Transform2D
  offset:Vector2
  mass:number
  inertia:number
  velocity:(r:Vector2)=>Vector2
  angular:()=>number
  push:(r:Vector2,j:Vector2)=>void
  torque:(j:number)=>void
}
export type JointSolver=(a:End,b:End,dt:number)=>(()=>void)|undefined
type Constraint={a:PhysicsBody2D;b:PhysicsBody2D;prepare:JointSolver}
const active=/* @__PURE__ */new WeakMap<SceneTree,Set<Constraint>>()

export function registerJoint(tree:SceneTree,a:PhysicsBody2D,b:PhysicsBody2D,prepare:JointSolver){
  let constraints=active.get(tree)
  if(!constraints)active.set(tree,constraints=new Set())
  const entry={a,b,prepare}
  constraints.add(entry)
  return ()=>{constraints.delete(entry)}
}

// Static and kinematic bodies supply their surface velocity, but never
// receive impulses. Dynamic endpoints use the actor's current mass center.
export function prepareJoints<T extends Dynamic>(tree:SceneTree,bodies:ReadonlyMap<PhysicsBody2D,T>,dt:number,
  velocity:(actor:T,r:Vector2)=>Vector2,impulse:(actor:T,r:Vector2,j:Vector2,time:number)=>void){
  const entries=active.get(tree)
  if(!entries?.size)return
  const provider=tree.services.motion as BodyQuery2D
  const ends=new Map<PhysicsBody2D,End>(),steps:(()=>void)[]=[]
  const endpoint=(body:PhysicsBody2D)=>{
    let end=ends.get(body)
    if(end)return end
    const actor=bodies.get(body),state=actor?.state,pose=actor?.pose??body.global_transform
    const inertia=state?.inverse_inertia??0
    end={pose,inertia,mass:state?.inverse_mass??0,
      offset:state?pose.basis_xform(state.center_of_mass_local):zero,
      velocity:r=>actor?velocity(actor,r):provider.velocityFor?.(body,pose.origin.plus(r))??zero,
      angular:()=>state?state.angular_velocity:provider.angularFor?.(body)??0,
      push:(r,j)=>{if(actor)impulse(actor,r,j,0)},
      torque:j=>{
        if(!state||!inertia||!j)return
        if(state.sleeping)state.wake()
        state.angular_velocity=f(state.angular_velocity+f(j*inertia))
      }}
    ends.set(body,end)
    return end
  }
  for(const entry of entries){
    if((typeof GDMINI_COLLISION_DISABLE_MODE==='undefined'||GDMINI_COLLISION_DISABLE_MODE)&&
        (!entry.a.$physicsMode||!entry.b.$physicsMode))continue
    const a=endpoint(entry.a),b=endpoint(entry.b)
    if(!a.mass&&!b.mass)continue
    const solve=entry.prepare(a,b,dt)
    if(solve)steps.push(solve)
  }
  return steps
}

export function biasVelocity(delta:Vector2,bias:number,dt:number){
  const fallback=typeof GDMINI_JOINT_BIAS==='undefined'?.2:GDMINI_JOINT_BIAS
  return delta.times(-(bias||fallback)).times(1/dt)
}

export function contactPair(a:End,b:End,ra:Vector2,rb:Vector2){
  const x=ra.minus(a.offset),y=rb.minus(b.offset)
  return {
    delta:b.pose.origin.plus(rb).minus(a.pose.origin.plus(ra)),
    speed:()=>b.velocity(y).minus(a.velocity(x)),
    push:(j:Vector2)=>{a.push(x,j.times(-1));b.push(y,j)},
    along(n:Vector2){
      const u=cross(x,n),v=cross(y,n)
      return f(f(f(a.mass+f(f(a.inertia*u)*u))+b.mass)+f(f(b.inertia*v)*v))
    },
    // Inverse of the symmetric 2 by 2 effective mass matrix at the anchors.
    massMatrix(softness=0){
      const m=f(a.mass+b.mass)
      const term=(i:number,u:number,v:number)=>f(f(i*u)*v)
      const diagonal=(u:number,v:number)=>f(f(f(m+term(a.inertia,u,u))+term(b.inertia,v,v))+softness)
      const xx=diagonal(x.y,y.y),yy=diagonal(x.x,y.x)
      const xy=f(term(a.inertia,x.x,x.y)+term(b.inertia,y.x,y.y))
      const det=f(f(xx*yy)-f(xy*xy)),scale=det?f(1/det):0
      const first=new Vector2(yy*scale,xy*scale),second=new Vector2(xy*scale,xx*scale)
      return (v:Vector2)=>new Vector2(vectorDot(first,v),vectorDot(second,v))
    }
  }
}

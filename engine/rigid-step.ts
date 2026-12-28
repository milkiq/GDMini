import {Transform2D} from './affine.js'
import {visitShapes} from './area.js'
import type {Node2D} from './canvas.js'
import {PhysicsBody2D,StaticBody2D} from './character.js'
import type {Boundary2D} from './overlap.js'
import {barrier,type OneWayOptions} from './one-way.js'
import {surfaceVelocity,type WorldSurface} from './tile-surface.js'
import type {Range2D} from './physics-geometry.js'
import {dot} from './physics-hit.js'
import type {PhysicsMaterial} from './physics-material.js'
import {core,pairs,sweep,type Core,type Pair} from './physics-sweep.js'
import {RigidBody2D,rigidState,type PhysicsDirectBodyState2D,type RigidContact} from './rigid-body.js'
import type {SceneTree} from './tree.js'
import {Vector2} from './value.js'
import {objectRID} from './variants.js'
import {prepareJoints} from './joint-step.js'

declare const GDMINI_JOINTS_2D:boolean
declare const GDMINI_JOINT_ITERATIONS:number
declare const GDMINI_ONE_WAY:boolean
declare const GDMINI_WORLD_BOUNDARY:boolean
declare const GDMINI_TILE_SURFACES:boolean
declare const GDMINI_COLLISION_DISABLE_MODE:boolean
type Candidate={box:Boundary2D;node:Node2D;shape:OneWayOptions|null;index:number;layer:number;mask?:number;rid?:object;surface?:WorldSurface}
type Query=(range:Range2D,body:RigidBody2D)=>Candidate[]
type Fixture={owner:OneWayOptions;shape:Core;box:Boundary2D;index:number}
type Actor={
  body:RigidBody2D;state:PhysicsDirectBodyState2D;pose:Transform2D;center:Vector2;fixtures:Fixture[]
  motion:Vector2;correction:Vector2;previous:RigidContact[];order:number
}
type Contact={
  a:Actor;b?:Actor;ra:Vector2;rb:Vector2;normal:Vector2;tangent:Vector2;surfaceVelocity:Vector2
  normalMass:number;tangentMass:number;target:number;friction:number;time:number
  normalImpulse:number;tangentImpulse:number;recordA?:RigidContact;recordB?:RigidContact
}
const f=Math.fround
const zero=/* @__PURE__ */ new Vector2()
const cross=(a:Vector2,b:Vector2)=>a.x*b.y-a.y*b.x
const clamp=(x:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,x))

// Derive a centroid and unit-mass second moment in a nearby coordinate
// system. Subtracting the first vertex prevents cancellation on large maps.
function moments({points,radius:r}:Core){
  if(!points.length)return {area:0,center:zero,inertia:0}
  const origin=points[0]
  if(points.length===1)return {area:Math.PI*r*r,center:origin,inertia:r*r*.5}
  if(points.length===2){
    const d=points[1].minus(origin),h=d.length(),rect=h*2*r,caps=Math.PI*r*r
    const moment=rect*(h*h+4*r*r)/12+caps*(r*r*.5+h*h*.25+4*r*h/(3*Math.PI))
    return {area:rect+caps,center:origin.plus(d.times(.5)),inertia:moment/(rect+caps||1)}
  }
  let area=0,x=0,y=0,moment=0
  for(let i=1;i<points.length-1;i++){
    const a=points[i].minus(origin),b=points[i+1].minus(origin),w=cross(a,b)*.5
    x+=w*(a.x+b.x)/3;y+=w*(a.y+b.y)/3;area+=w
    moment+=w*(dot(a,a)+dot(a,b)+dot(b,b))/6
  }
  const offset=new Vector2(x/(area||1),y/(area||1))
  return {area,center:origin.plus(offset),inertia:Math.max(0,moment/(area||1)-dot(offset,offset))}
}

function prepare(body:RigidBody2D,order:number,dt:number,gravity:Vector2,damping:readonly number[]):Actor{
  const state=body[rigidState],pose=body.global_transform,fixtures:Fixture[]=[]
  visitShapes(body,(owner,box,index)=>fixtures.push({owner,box,index,shape:core(box)}))
  const weights=fixtures.map(c=>moments(c.shape))
  const area=weights.reduce((sum,c)=>sum+c.area,0)
  let center=pose.origin
  if(body.center_of_mass_mode===1)center=pose.times(body.center_of_mass)
  else if(area){
    let offset=zero
    for(const c of weights)offset=offset.plus(c.center.minus(pose.origin).times(c.area/area))
    center=center.plus(offset)
  }
  let inertia=body.inertia
  if(!inertia&&area)for(const c of weights){
    const delta=c.center.minus(center)
    inertia+=(c.inertia+dot(delta,delta))*body.mass*c.area/area
  }
  state.center_of_mass_local=body.center_of_mass_mode===1?body.center_of_mass:
    pose.affine_inverse().basis_xform(center.minus(pose.origin))
  state.inverse_mass=body.freeze?0:f(1/body.mass)
  state.inverse_inertia=body.freeze||body.lock_rotation||!inertia?0:f(1/inertia)
  state.step=dt
  const previous=state.contacts
  if(!body.freeze&&!state.sleeping){
    state.total_gravity=gravity.times(body.gravity_scale)
    state.total_linear_damp=f(body.linear_damp+(body.linear_damp_mode===0?damping[0]:0))
    state.total_angular_damp=f(body.angular_damp+(body.angular_damp_mode===0?damping[1]:0))
    if(!body.custom_integrator){
      const acceleration=state.force.plus(state.constantForce).times(state.inverse_mass).plus(state.total_gravity)
      state.linear_velocity=state.linear_velocity.times(Math.max(0,1-dt*state.total_linear_damp)).plus(acceleration.times(dt))
      state.angular_velocity=f(f(state.angular_velocity*Math.max(0,1-dt*state.total_angular_damp))+
        f((state.torque+state.constantTorque)*state.inverse_inertia*dt))
    }
    if(body.lock_rotation)state.angular_velocity=0
    state.contacts=[]
  }
  state.force=zero;state.torque=0
  return {body,state,pose,center,fixtures,motion:state.linear_velocity.times(dt),correction:zero,previous,order}
}
function velocity(actor:Actor,r:Vector2){
  const s=actor.state
  return s.linear_velocity.plus(new Vector2(-r.y*s.angular_velocity,r.x*s.angular_velocity))
}
function effective(actor:Actor|undefined,r:Vector2,n:Vector2){
  return actor?actor.state.inverse_mass+actor.state.inverse_inertia*cross(r,n)**2:0
}
function material(node:Node2D){
  return node instanceof RigidBody2D||node instanceof StaticBody2D?node.physics_material_override:null
}
function friction(m:PhysicsMaterial|null){return !m?1:m.rough?-m.friction:m.friction}
function bounce(m:PhysicsMaterial|null){return !m?0:m.absorbent?-m.bounce:m.bounce}

// A small residual angular velocity can turn a face contact into one
// extreme vertex. Clip the incident edge to the reference face instead.
// The second endpoint remains a real contact while still below that face.
function manifold(a:Core,b:Core){
  const hits=pairs(a,b)
  if(hits.length!==1||a.radius||b.radius||a.points.length<3||b.points.length<3)return hits
  const n=hits[0].normal,t=new Vector2(-n.y,n.x)
  function face(points:Vector2[],sign:number){
    let best=-Infinity,p=points[0],q=p
    for(let i=0;i<points.length;i++){
      const start=points[i],end=points[(i+1)%points.length],edge=end.minus(start)
      const score=sign*cross(n,edge)/edge.length()
      if(score>best){best=score;p=start;q=end}
    }
    const u=dot(p,t),v=dot(q,t)
    return {lo:Math.min(u,v),hi:Math.max(u,v),at:(s:number)=>p.plus(q.minus(p).times((s-u)/(v-u)))}
  }
  const left=face(a.points,-1),right=face(b.points,1)
  const lo=Math.max(left.lo,right.lo),hi=Math.min(left.hi,right.hi)
  if(hi-lo<1e-5)return hits
  const clipped:Pair[]=[]
  for(const s of [lo,hi]){
    const p=left.at(s),q=right.at(s),depth=dot(q.minus(p),n)
    if(depth>=-1e-5)clipped.push({a:p,b:q,normal:n,depth:Math.max(0,depth)})
  }
  return clipped.length===2?clipped:hits
}
function record(actor:Actor,hit:RigidContact){
  if(!actor.body.max_contacts_reported)return
  const state=actor.state
  if(state.contacts===actor.previous)state.contacts=[]
  if(state.contacts.length>=actor.body.max_contacts_reported)return
  const last=actor.previous.find(c=>c.rid===hit.rid&&c.shape===hit.shape&&c.otherShape===hit.otherShape&&
    c.point.minus(hit.point).length()<1.5)
  const report={...hit,impulse:last?.nextImpulse??zero}
  state.contacts.push(report)
  return report
}
function obstacleVelocity(other:Candidate,point:Vector2,surface:(node:Node2D,p:Vector2)=>Vector2){
  if((typeof GDMINI_TILE_SURFACES==='undefined'||GDMINI_TILE_SURFACES)&&other.surface)
    return surfaceVelocity(other.surface,point)
  return surface(other.node,point)
}
function allowsContact(a:Actor,b:Actor|undefined,fixture:Fixture,other:Candidate,
                       hit:Pair,surface:(node:Node2D,p:Vector2)=>Vector2){
  if(typeof GDMINI_ONE_WAY==='undefined'||GDMINI_ONE_WAY){
    for(const [owner,sign,index] of [[other.shape,1,other.index],[fixture.owner,-1,fixture.index]] as const){
      const face=barrier(owner,index,sign===1?other.surface:undefined)
      if(!face)continue
      const axis=face.direction
      const motion=a.state.linear_velocity.minus(b?.state.linear_velocity??obstacleVelocity(other,hit.b,surface))
      if(sign*dot(axis,hit.normal)>=-1e-5||sign*dot(axis,motion)<-1e-5)return false
    }
  }
  return true
}
function register(out:Contact[],a:Actor,b:Actor|undefined,fixture:Fixture,other:Candidate,
                  manifold:Pair[],surface:(node:Node2D,p:Vector2)=>Vector2,time=0){
  const ma=material(a.body),mb=material(other.node)
  const mu=Math.abs(Math.min(friction(ma),friction(mb))),restitution=clamp(bounce(ma)+bounce(mb),0,1)
  const invA=a.state.inverse_mass,invB=b?.state.inverse_mass??0
  if(!manifold.length||!invA&&!invB)return
  if(!allowsContact(a,b,fixture,other,manifold[0],surface))return
  // Use one split position correction per manifold so a box resting on two
  // support points receives the same correction as a disk of equal depth.
  const depth=Math.max(0,Math.max(...manifold.map(hit=>hit.depth))-.3)
  if(depth){
    const correction=manifold[0].normal.times(.8*depth/(invA+invB))
    a.correction=a.correction.plus(correction.times(invA))
    if(b)b.correction=b.correction.minus(correction.times(invB))
  }
  for(const p of manifold){
    const n=p.normal,t=new Vector2(-n.y,n.x)
    const ra=p.a.minus(a.center),rb=b?p.b.minus(b.center):zero
    const va=velocity(a,ra),vb=b?velocity(b,rb):obstacleVelocity(other,p.b,surface)
    const target=-restitution*Math.min(0,dot(va.minus(vb),n))
    const recordA=record(a,{node:other.node,rid:other.rid??objectRID(other.node),shape:fixture.index,
      otherShape:other.index,point:p.a,otherPoint:p.b,normal:n,velocity:va,otherVelocity:vb,impulse:zero})
    const recordB=b&&record(b,{node:a.body,rid:objectRID(a.body),shape:other.index,otherShape:fixture.index,
      point:p.b,otherPoint:p.a,normal:n.times(-1),velocity:vb,otherVelocity:va,impulse:zero})
    out.push({a,b,ra,rb,normal:n,tangent:t,surfaceVelocity:vb,time,friction:mu,target,
      normalMass:1/(effective(a,ra,n)+effective(b,rb,n)),tangentMass:1/(effective(a,ra,t)+effective(b,rb,t)),
      normalImpulse:0,tangentImpulse:0,recordA,recordB})
  }
}
function impulse(actor:Actor,r:Vector2,j:Vector2,time:number){
  const state=actor.state
  if(!state.inverse_mass)return
  if(state.sleeping&&j.length()>1e-5)state.wake()
  const change=j.times(state.inverse_mass)
  state.linear_velocity=state.linear_velocity.plus(change)
  state.angular_velocity=f(state.angular_velocity+cross(r,j)*state.inverse_inertia)
  // A swept collision only changes velocity for the rest of the step.
  if(time)actor.correction=actor.correction.minus(change.times(state.step*time))
}
function solve(c:Contact){
  const {a,b,ra,rb,normal:n,tangent:t,time}=c
  const relative=()=>velocity(a,ra).minus(b?velocity(b,rb):c.surfaceVelocity)
  const apply=(j:Vector2)=>{
    impulse(a,ra,j,time)
    if(b)impulse(b,rb,j.times(-1),time)
  }
  const old=c.normalImpulse
  c.normalImpulse=Math.max(0,old+(c.target-dot(relative(),n))*c.normalMass)
  if(c.normalImpulse!==old)apply(n.times(c.normalImpulse-old))
  const prev=c.tangentImpulse,limit=c.normalImpulse*c.friction
  c.tangentImpulse=clamp(prev-dot(relative(),t)*c.tangentMass,-limit,limit)
  if(c.tangentImpulse!==prev)apply(t.times(c.tangentImpulse-prev))
}
function finish(a:Actor,dt:number){
  const {state,body,pose}=a
  if(body.freeze||state.sleeping)return
  const next=pose.origin.plus(state.linear_velocity.times(dt)).plus(a.correction)
  if(state.angular_velocity){
    const basis=new Transform2D(f(pose.get_rotation()+dt*state.angular_velocity),pose.get_scale(),pose.get_skew(),zero)
    const offset=a.center.minus(pose.origin).minus(basis.basis_xform(state.center_of_mass_local))
    state.transform=basis.withOrigin(next.plus(offset))
  }else state.transform=pose.withOrigin(next)
  if(body.can_sleep&&state.linear_velocity.length()<2&&Math.abs(state.angular_velocity)<Math.PI/22.5){
    state.idleTime+=dt
    if(state.idleTime>.5)state.set_sleep_state(true)
  }else state.idleTime=0
}

export function stepRigid(tree:SceneTree,actors:Set<Node2D>,fields:(actor:RigidBody2D)=>{next:Vector2;damping?:readonly [number,number]},
                          query:Query,surface:(node:Node2D,point:Vector2)=>Vector2){
  const dt=f(tree.physicsDelta),damping=tree.services.damping2d??[.1,1],bodies=new Map<RigidBody2D,Actor>()
  if(!dt)return
  let padding=0,continuous=false
  for(const node of actors)if(node instanceof RigidBody2D){
    if((typeof GDMINI_COLLISION_DISABLE_MODE==='undefined'||GDMINI_COLLISION_DISABLE_MODE)&&node.$physicsMode!==2)continue
    const effects=fields(node),a=prepare(node,bodies.size,dt,effects.next,effects.damping??damping)
    bodies.set(node,a)
    padding=Math.max(padding,Math.abs(a.motion.x),Math.abs(a.motion.y))
    continuous||=!!node.continuous_cd
  }
  if(!continuous)padding=0
  const contacts:Contact[]=[]
  for(const [body,a] of bodies){
    if(body.freeze||a.state.sleeping)continue
    for(const fixture of a.fixtures){
      const {box,shape}=fixture
      const range={minX:box.minX-2*padding,minY:box.minY-2*padding,maxX:box.maxX+2*padding,maxY:box.maxY+2*padding}
      let first=Infinity
      const swept:{b?:Actor;other:Candidate;at:Pair[]}[]=[]
      for(const other of query(range,body)){
        const node=other.node,mask=node instanceof PhysicsBody2D?node.collision_mask:other.mask??0
        if(!(body.collision_mask&other.layer)&&!(mask&body.collision_layer))continue
        const b=node instanceof RigidBody2D?bodies.get(node):undefined
        if(b&&b.order<a.order&&!b.state.sleeping&&!b.body.freeze)continue
        const otherShape=core(other.box),hits=manifold(shape,otherShape)
        if(hits.length){register(contacts,a,b,fixture,other,hits,surface);continue}
        if(!body.continuous_cd&&!b?.body.continuous_cd)continue
        const relative=a.motion.minus(b?.motion??zero),cast=sweep(shape,otherShape,relative)
        if(!cast||cast.fraction>first||dot(relative,cast.normal)>=0)continue
        const delta=relative.times(cast.fraction)
        const moved:Core={points:shape.points.map(p=>p.plus(delta)),radius:shape.radius+1e-4}
        if((typeof GDMINI_WORLD_BOUNDARY==='undefined'||GDMINI_WORLD_BOUNDARY)&&shape.plane){
          const {normal,distance}=shape.plane
          moved.plane={normal,distance:distance+dot(normal,delta)+1e-4}
        }
        const at=pairs(moved,otherShape).map(p=>({...p,a:p.a.minus(delta),depth:0}))
        if(!at.length||!allowsContact(a,b,fixture,other,at[0],surface))continue
        if(cast.fraction<first){first=cast.fraction;swept.length=0}
        swept.push({b,other,at})
      }
      for(const {b,other,at} of swept)register(contacts,a,b,fixture,other,at,surface,first)
    }
  }
  const joints=typeof GDMINI_JOINTS_2D==='undefined'||GDMINI_JOINTS_2D?
    prepareJoints(tree,bodies,dt,velocity,impulse):undefined
  const iterations=joints?.length&&typeof GDMINI_JOINT_ITERATIONS!=='undefined'?GDMINI_JOINT_ITERATIONS:16
  for(let i=0;i<iterations;i++){
    if(joints)for(const apply of joints)apply()
    for(const c of contacts)solve(c)
  }
  for(const c of contacts){
    const j=c.normal.times(c.normalImpulse).plus(c.tangent.times(c.tangentImpulse))
    if(c.recordA)c.recordA.nextImpulse=j
    if(c.recordB)c.recordB.nextImpulse=j.times(-1)
  }
  for(const a of bodies.values())finish(a,dt)
}

// 2D kinematic motion and spatial query service backed by Planck.js DynamicTree
// or optional @dimforge/rapier2d Wasm broad-phase.
import {Vector2} from './value.js'
import type {Affine,MotionQuery2D} from './ports.js'
import {childrenOf,physicsSystems,treeColliders,treeTileFields,type PhysicsSystem,type SceneTree} from './tree.js'
import {Node2D} from './canvas.js'
import {CONNECT_ONE_SHOT} from './object.js'
import {PhysicsBody2D,StaticBody2D} from './character.js'
import {CollisionObject2D} from './collision.js'
import {isShapeOwner,visitShapes,type ShapeOwner} from './area.js'
import {ensurePlanck,isRapierRuntime,overlap,rectangle,type Boundary2D} from './overlap.js'
import {castMotionAt,contactsAt,intersects,type Range2D} from './physics-geometry.js'
import {dot,type Contact2D,type Motion2D} from './physics-hit.js'
import * as P from 'planck'
import * as RAPIER from '@dimforge/rapier2d'

declare const GDMINI_RAPIER:boolean

const f=Math.fround
const zero=new Vector2()
type LocalShape={box:Boundary2D;shape:ShapeOwner;index:number}
type Solid={box:Boundary2D;node:Node2D;shape:ShapeOwner|null;index:number;layer:number}
type TileRect={x:number;y:number;width:number;height:number;layer:number;mask:number}
type Layer=Node2D&{staticRectangles():readonly TileRect[]}

type BodyLookup=((box:Boundary2D,mask:number)=>Iterable<Node2D>)&{
  staticVersion:number
  dynamicVersion:number
  queryStatic:(box:Boundary2D,mask:number,out:Set<Node2D>)=>void
  queryDynamic:(box:Boundary2D,mask:number,out:Set<Node2D>)=>void
}

interface BroadIndex<T extends {box:Boundary2D}> {
  insert(item:T):number
  update(id:number,item:T,prevBox:Boundary2D):void
  remove(id:number):void
  query(bounds:Range2D,visit:(item:T)=>void):void
  dispose():void
}

class PlanckBroadIndex<T extends {box:Boundary2D}> implements BroadIndex<T> {
  #tree:P.DynamicTree<T>
  #items:(T|undefined)[]=[]
  #aabb:P.AABB
  #qAabb:P.AABB
  #disp:P.Vec2
  constructor(){
    ensurePlanck()
    this.#tree=new P.DynamicTree<T>()
    this.#aabb=new P.AABB()
    this.#qAabb=new P.AABB()
    this.#disp=new P.Vec2(0,0)
  }
  insert(item:T){
    const b=item.box
    this.#aabb.lowerBound.setNum(b.minX,b.minY)
    this.#aabb.upperBound.setNum(b.maxX,b.maxY)
    const id=this.#tree.createProxy(this.#aabb,item)
    this.#items[id]=item
    return id
  }
  update(id:number,item:T,prevBox:Boundary2D){
    const b=item.box
    this.#items[id]=item
    this.#aabb.lowerBound.setNum(b.minX,b.minY)
    this.#aabb.upperBound.setNum(b.maxX,b.maxY)
    this.#disp.setNum(b.x-prevBox.x,b.y-prevBox.y)
    this.#tree.moveProxy(id,this.#aabb,this.#disp)
  }
  remove(id:number){
    this.#items[id]=undefined
    this.#tree.destroyProxy(id)
  }
  query(bounds:Range2D,visit:(item:T)=>void){
    this.#qAabb.lowerBound.setNum(bounds.minX,bounds.minY)
    this.#qAabb.upperBound.setNum(bounds.maxX,bounds.maxY)
    this.#tree.query(this.#qAabb,id=>{
      const item=this.#items[id]
      if(item&&intersects(item.box,bounds))visit(item)
      return true
    })
  }
  dispose(){this.#items.length=0}
}

class RapierBroadIndex<T extends {box:Boundary2D}> implements BroadIndex<T> {
  #world:RAPIER.World
  #nextId=1
  #byId=new Map<number,{col:RAPIER.Collider;item:T;hx:number;hy:number}>()
  #byHandle=new Map<number,{col:RAPIER.Collider;item:T;hx:number;hy:number}>()
  #dirty=false
  #center={x:0,y:0}
  #half={x:0,y:0}
  constructor(){
    this.#world=new RAPIER.World({x:0,y:0})
  }
  insert(item:T){
    const id=this.#nextId++
    const b=item.box
    const hx=Math.max(1e-4,(b.maxX-b.minX)*.5),hy=Math.max(1e-4,(b.maxY-b.minY)*.5)
    const col=this.#world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx,hy).setTranslation((b.minX+b.maxX)*.5,(b.minY+b.maxY)*.5).setSensor(true)
    )
    const rec={col,item,hx,hy}
    this.#byId.set(id,rec)
    this.#byHandle.set(col.handle,rec)
    this.#dirty=true
    return id
  }
  update(id:number,item:T){
    const rec=this.#byId.get(id)
    if(!rec)return
    const b=item.box
    const hx=Math.max(1e-4,(b.maxX-b.minX)*.5),hy=Math.max(1e-4,(b.maxY-b.minY)*.5)
    const cx=(b.minX+b.maxX)*.5,cy=(b.minY+b.maxY)*.5
    if(Math.abs(hx-rec.hx)<=1e-4&&Math.abs(hy-rec.hy)<=1e-4){
      rec.col.setTranslation({x:cx,y:cy})
      rec.item=item
      this.#dirty=true
      return
    }
    this.#byHandle.delete(rec.col.handle)
    this.#world.removeCollider(rec.col,false)
    const col=this.#world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx,hy).setTranslation(cx,cy).setSensor(true)
    )
    rec.col=col;rec.item=item;rec.hx=hx;rec.hy=hy
    this.#byHandle.set(col.handle,rec)
    this.#dirty=true
  }
  remove(id:number){
    const rec=this.#byId.get(id)
    if(!rec)return
    this.#byId.delete(id)
    this.#byHandle.delete(rec.col.handle)
    this.#world.removeCollider(rec.col,false)
    this.#dirty=true
  }
  query(bounds:Range2D,visit:(item:T)=>void){
    if(this.#dirty){this.#world.step();this.#dirty=false}
    this.#center.x=(bounds.minX+bounds.maxX)*.5
    this.#center.y=(bounds.minY+bounds.maxY)*.5
    this.#half.x=Math.max(0,(bounds.maxX-bounds.minX)*.5)
    this.#half.y=Math.max(0,(bounds.maxY-bounds.minY)*.5)
    this.#world.collidersWithAabbIntersectingAabb(this.#center,this.#half,col=>{
      const rec=this.#byHandle.get(col.handle)
      if(rec&&intersects(rec.item.box,bounds))visit(rec.item)
      return true
    })
  }
  dispose(){this.#world.free()}
}

function createIndex<T extends {box:Boundary2D}>():BroadIndex<T>{
  return (typeof GDMINI_RAPIER!=='undefined'?GDMINI_RAPIER:isRapierRuntime())?new RapierBroadIndex<T>():new PlanckBroadIndex<T>()
}

function sameAffine(a:Affine,b:Affine){
  return a===b||(a[0]===b[0]&&a[1]===b[1]&&a[2]===b[2]&&a[3]===b[3]&&a[4]===b[4]&&a[5]===b[5])
}
function shapes(body:PhysicsBody2D,committed?:WeakMap<ShapeOwner,Affine>){
  const result:LocalShape[]=[]
  visitShapes(body,(shape,box,index)=>result.push({shape,box,index}),committed)
  return result
}
function sweptOffset(box:Boundary2D,offset:Vector2,delta:Vector2,margin:number):Range2D{
  const ox=offset.x,oy=offset.y
  return {
    minX:box.minX+ox+Math.min(0,delta.x)-margin,
    minY:box.minY+oy+Math.min(0,delta.y)-margin,
    maxX:box.maxX+ox+Math.max(0,delta.x)+margin,
    maxY:box.maxY+oy+Math.max(0,delta.y)+margin
  }
}
function free(travel:Vector2):Motion2D{return {collided:false,travel,remainder:zero}}

type BodyProxy={id:number;solid:Solid}
type BodyRecord={isStatic:boolean;layer:number;proxies:BodyProxy[]}
type TileRecord={matrix:Affine;rects:readonly TileRect[];proxies:BodyProxy[]}
type WorldState={
  rapier:boolean
  staticIndex:BroadIndex<Solid>
  dynamicIndex:BroadIndex<Solid>
  bodies:Map<PhysicsBody2D,BodyRecord>
  tiles:Map<Layer,TileRecord>
  collidersRef?:readonly unknown[]
  cachedBodies:PhysicsBody2D[]
  staticVersion:number
  dynamicVersion:number
  lookup:BodyLookup
  query:(range:Range2D,mask:number,ignore:PhysicsBody2D|undefined,out:Solid[])=>void
}
type Sync={actors:Set<Node2D>;sync:PhysicsSystem}

export class PhysicsSpace2D implements MotionQuery2D {
  #frames=new WeakMap<SceneTree,Sync>()
  #states=new WeakMap<SceneTree,WorldState>()
  #committed=new WeakMap<ShapeOwner,Affine>()
  #kinematics=new WeakMap<Node2D,{matrix:Affine;position:Vector2;angle:number;linear:Vector2;angular:number}>()

  invalidateTopology(){}

  #snapshot(actor:Node2D,dt:number){
    const m=actor.globalMatrix(),prev=this.#kinematics.get(actor)
    if(prev&&prev.matrix===m){
      if(prev.linear.x!==0||prev.linear.y!==0||prev.angular!==0){
        this.#kinematics.set(actor,{matrix:m,position:prev.position,angle:prev.angle,linear:zero,angular:0})
      }
    }else{
      const [a,b,,,x,y]=m,angle=f(Math.atan2(b,a))
      const position=new Vector2(x,y)
      const delta=prev?position.minus(prev.position):zero
      const linear=new Vector2(delta.x/dt,delta.y/dt)
      const change=prev?f(angle-prev.angle):0
      const arc=change>Math.PI?change-2*Math.PI:change < -Math.PI?change+2*Math.PI:change
      this.#kinematics.set(actor,{matrix:m,position,angle,linear,angular:f(arc/dt)})
    }
    for(const child of childrenOf(actor)){
      if(isShapeOwner(child))this.#committed.set(child,child.globalMatrix())
    }
  }

  #velocity(actor:Node2D,point:Vector2){
    const pose=this.#kinematics.get(actor)
    if(!pose)return zero
    const r=point.minus(pose.position)
    return pose.linear.plus(new Vector2(-r.y*pose.angular,r.x*pose.angular))
  }

  watchCharacter(owner:Node2D){
    const tree=owner.get_tree()
    let frame=this.#frames.get(tree)
    if(!frame){
      const actors=new Set<Node2D>()
      const sync:PhysicsSystem={
        flushQueries:()=>{
          for(const actor of actors)this.#snapshot(actor,f(tree.dt))
        },
        step(){}
      }
      frame={actors,sync}
      this.#frames.set(tree,frame)
      tree[physicsSystems].add(sync)
    }
    const {actors,sync}=frame
    actors.add(owner)
    owner.tree_exiting.connect(()=>{
      actors.delete(owner)
      this.#kinematics.delete(owner)
      for(const child of childrenOf(owner))if(isShapeOwner(child))this.#committed.delete(child)
      if(!actors.size){
        this.#frames.delete(tree)
        tree[physicsSystems].delete(sync)
      }
    },CONNECT_ONE_SHOT)
  }

  #createState(useRapier:boolean):WorldState{
    const staticIndex=createIndex<Solid>()
    const dynamicIndex=createIndex<Solid>()
    const scratch:Solid[]=[]
    const query=(range:Range2D,mask:number,ignore:PhysicsBody2D|undefined,out:Solid[])=>{
      out.length=0
      if(!mask)return
      const visit=(s:Solid)=>{if(s.node!==ignore&&(s.layer&mask)!==0)out.push(s)}
      staticIndex.query(range,visit)
      dynamicIndex.query(range,visit)
    }
    const queryStatic=(box:Boundary2D,mask:number,out:Set<Node2D>)=>{
      if(!mask)return
      scratch.length=0
      staticIndex.query(box,s=>{if((s.layer&mask)!==0)scratch.push(s)})
      for(let i=0;i<scratch.length;i++){
        const s=scratch[i]
        if(!out.has(s.node)&&overlap(box,s.box))out.add(s.node)
      }
    }
    const queryDynamic=(box:Boundary2D,mask:number,out:Set<Node2D>)=>{
      if(!mask)return
      scratch.length=0
      dynamicIndex.query(box,s=>{if((s.layer&mask)!==0)scratch.push(s)})
      for(let i=0;i<scratch.length;i++){
        const s=scratch[i]
        if(!out.has(s.node)&&overlap(box,s.box))out.add(s.node)
      }
    }
    const lookup=Object.assign((box:Boundary2D,mask:number)=>{
      const nodes=new Set<Node2D>()
      queryStatic(box,mask,nodes)
      queryDynamic(box,mask,nodes)
      return nodes
    },{staticVersion:1,dynamicVersion:1,queryStatic,queryDynamic})
    return {
      rapier:useRapier,staticIndex,dynamicIndex,
      bodies:new Map(),tiles:new Map(),cachedBodies:[],
      staticVersion:1,dynamicVersion:1,lookup,query
    }
  }

  #syncWorld(tree:SceneTree):WorldState{
    const useRapier=typeof GDMINI_RAPIER!=='undefined'?GDMINI_RAPIER:isRapierRuntime()
    let state=this.#states.get(tree)
    if(!state||state.rapier!==useRapier){
      state?.staticIndex.dispose()
      state?.dynamicIndex.dispose()
      state=this.#createState(useRapier)
      this.#states.set(tree,state)
    }
    let staticDirty=false,dynamicDirty=false
    const colliders=tree[treeColliders]()
    if(state.collidersRef!==colliders){
      state.collidersRef=colliders
      const nextBodies:PhysicsBody2D[]=[]
      const present=new Set<PhysicsBody2D>()
      for(let i=0;i<colliders.length;i++){
        const n=colliders[i]
        if(n instanceof PhysicsBody2D){
          nextBodies.push(n)
          present.add(n)
        }
      }
      for(const [oldBody,rec] of state.bodies){
        if(!present.has(oldBody)){
          const idx=rec.isStatic?state.staticIndex:state.dynamicIndex
          for(let k=0;k<rec.proxies.length;k++)idx.remove(rec.proxies[k].id)
          state.bodies.delete(oldBody)
          if(rec.isStatic)staticDirty=true;else dynamicDirty=true
        }
      }
      state.cachedBodies=nextBodies
    }

    const live=this.#committed
    const bodies=state.cachedBodies
    const nextSolids:Solid[]=[]
    for(let i=0;i<bodies.length;i++){
      const body=bodies[i],isStatic=body instanceof StaticBody2D,layer=body.collision_layer
      const idx=isStatic?state.staticIndex:state.dynamicIndex
      let rec=state.bodies.get(body)
      nextSolids.length=0
      if(layer!==0){
        visitShapes(body,(shape,box,index)=>{
          nextSolids.push({shape,box,index,node:body,layer})
        },live)
      }
      if(!rec){
        const proxies:BodyProxy[]=[]
        for(let k=0;k<nextSolids.length;k++){
          const solid=nextSolids[k]
          proxies.push({id:idx.insert(solid),solid})
        }
        state.bodies.set(body,{isStatic,layer,proxies})
        if(proxies.length){if(isStatic)staticDirty=true;else dynamicDirty=true}
        continue
      }
      const oldProxies=rec.proxies
      if(rec.layer===layer&&oldProxies.length===nextSolids.length){
        let changed=false
        for(let k=0;k<nextSolids.length;k++){
          const next=nextSolids[k],prev=oldProxies[k].solid
          if(prev.box!==next.box||prev.shape!==next.shape||prev.index!==next.index){
            idx.update(oldProxies[k].id,next,prev.box)
            oldProxies[k].solid=next
            changed=true
          }
        }
        if(changed){if(isStatic)staticDirty=true;else dynamicDirty=true}
      }else{
        rec.layer=layer
        const common=Math.min(oldProxies.length,nextSolids.length)
        for(let k=0;k<common;k++){
          const next=nextSolids[k],prev=oldProxies[k].solid
          if(prev.box!==next.box||prev.shape!==next.shape||prev.index!==next.index||prev.layer!==next.layer){
            idx.update(oldProxies[k].id,next,prev.box)
            oldProxies[k].solid=next
          }
        }
        for(let k=common;k<oldProxies.length;k++)idx.remove(oldProxies[k].id)
        oldProxies.length=common
        for(let k=common;k<nextSolids.length;k++){
          const solid=nextSolids[k]
          oldProxies.push({id:idx.insert(solid),solid})
        }
        if(isStatic)staticDirty=true;else dynamicDirty=true
      }
    }

    const tileFields=tree[treeTileFields]()
    const seenTiles=new Set<Layer>()
    for(let i=0;i<tileFields.length;i++){
      const n=tileFields[i]
      if(n instanceof CollisionObject2D||!(n instanceof Node2D))continue
      const layer=n as Layer
      seenTiles.add(layer)
      const matrix=layer.globalMatrix(),rects=layer.staticRectangles()
      const prev=state.tiles.get(layer)
      if(prev&&prev.rects===rects&&sameAffine(matrix,prev.matrix))continue
      if(prev){
        for(let k=0;k<prev.proxies.length;k++)state.staticIndex.remove(prev.proxies[k].id)
      }
      const [a,b,c,d,ox,oy]=matrix
      const proxies:BodyProxy[]=[]
      for(let index=0;index<rects.length;index++){
        const {x,y,width,height,layer:bits}=rects[index]
        if(!bits)continue
        const u=x+width/2,v=y+height/2
        const center:Affine=[a,b,c,d,ox+a*u+c*v,oy+b*u+d*v]
        const solid:Solid={box:rectangle(center,new Vector2(width,height)),node:layer,shape:null,index,layer:bits}
        proxies.push({id:state.staticIndex.insert(solid),solid})
      }
      state.tiles.set(layer,{matrix,rects,proxies})
      staticDirty=true
    }
    if(state.tiles.size!==seenTiles.size){
      for(const [oldLayer,rec] of state.tiles){
        if(!seenTiles.has(oldLayer)){
          for(let k=0;k<rec.proxies.length;k++)state.staticIndex.remove(rec.proxies[k].id)
          state.tiles.delete(oldLayer)
          staticDirty=true
        }
      }
    }

    if(staticDirty)state.lookup.staticVersion=++state.staticVersion
    if(dynamicDirty)state.lookup.dynamicVersion=++state.dynamicVersion
    return state
  }

  bodyQuery(tree:SceneTree){return this.#syncWorld(tree).lookup}

  testMotion(origin:Vector2,motion:Vector2,body?:Node2D,requested=.08,recover=false):Motion2D{
    if(!(body instanceof PhysicsBody2D))throw Error('Motion queries require a PhysicsBody2D owner')
    if(!Number.isFinite(origin.x+origin.y+motion.x+motion.y+requested)||requested<0)
      throw RangeError('Invalid motion parameters')
    const mask=body.collision_mask,local=shapes(body)
    if(!mask||!local.length)return free(motion)
    const state=this.#syncWorld(body.get_tree())
    const margin=Math.max(f(requested),f(.0001)),minimum=f(margin*.05)
    const start=body.global_position
    const candidates:Solid[]=[]
    let position=origin,recovered=false

    // 1. Resolve existing penetration, including margin.
    const recoverSteps=(typeof GDMINI_RAPIER!=='undefined'?GDMINI_RAPIER:isRapierRuntime())?8:4
    for(let i=0;i<recoverSteps;i++){
      const offset=position.minus(start)
      let step=zero,count=0
      outer:for(let si=0;si<local.length;si++){
        const s=local[si]
        state.query(sweptOffset(s.box,offset,zero,margin),mask,body,candidates)
        for(let ci=0;ci<candidates.length;ci++){
          const other=candidates[ci]
          const pairs=contactsAt(s.box,offset,other.box,margin)
          for(let pi=0;pi<pairs.length;pi++){
            const [p,q]=pairs[pi]
            recovered=true
            const normal=p.minus(q).normalized()
            const depth=f(dot(normal,p.plus(step))-dot(normal,q))
            if(depth>minimum+1e-5)step=step.minus(normal.times(f(depth-minimum)).times(.4))
            if(++count>=32)break outer
          }
        }
      }
      if(!step.x&&!step.y)break
      position=position.plus(step)
    }

    // 2. Continuous swept query across candidate obstacles.
    const offset=position.minus(start)
    let safe=1,unsafe=1,best:LocalShape|undefined
    sweep:for(let si=0;si<local.length;si++){
      const s=local[si]
      state.query(sweptOffset(s.box,offset,motion,margin),mask,body,candidates)
      for(let ci=0;ci<candidates.length;ci++){
        const hit=castMotionAt(s.box,offset,candidates[ci].box,motion)
        if(hit&&hit.safe<safe){
          safe=hit.safe;unsafe=hit.unsafe;best=s
          if(!safe&&!unsafe)break sweep
        }
      }
    }

    // 3. Resolve contact normal, depth and collider at the unsafe fraction.
    const adjustment=position.minus(origin)
    if(safe<1||(recover&&recovered)){
      const point=position.plus(motion.times(unsafe)),rest=point.minus(start)
      const limit=Math.min(motion.length(),minimum)
      let contact:Contact2D|undefined
      const inspect=best?[best]:local
      for(let si=0;si<inspect.length;si++){
        const s=inspect[si]
        state.query(sweptOffset(s.box,rest,zero,margin),mask,body,candidates)
        for(let ci=0;ci<candidates.length;ci++){
          const other=candidates[ci]
          const pairs=contactsAt(s.box,rest,other.box,margin)
          for(let pi=0;pi<pairs.length;pi++){
            const [p,q]=pairs[pi]
            const v=q.minus(p),depth=v.length()
            if(depth<limit||depth<=(contact?.depth??0))continue
            contact={normal:v.normalized(),point:q,depth,safe,unsafe,localShape:s.shape,
                     velocity:this.#velocity(other.node,q),
                     collider:other.node,colliderShape:other.shape,colliderShapeIndex:other.index}
          }
        }
      }
      // If broad-phase picked best shape at grazing angle, fallback-check remaining local shapes
      if(!contact&&best&&local.length>1){
        for(let si=0;si<local.length;si++){
          const s=local[si]
          if(s===best)continue
          state.query(sweptOffset(s.box,rest,zero,margin),mask,body,candidates)
          for(let ci=0;ci<candidates.length;ci++){
            const other=candidates[ci]
            const pairs=contactsAt(s.box,rest,other.box,margin)
            for(let pi=0;pi<pairs.length;pi++){
              const [p,q]=pairs[pi]
              const v=q.minus(p),depth=v.length()
              if(depth<limit||depth<=(contact?.depth??0))continue
              contact={normal:v.normalized(),point:q,depth,safe,unsafe,localShape:s.shape,
                       velocity:this.#velocity(other.node,q),
                       collider:other.node,colliderShape:other.shape,colliderShapeIndex:other.index}
            }
          }
        }
      }
      if(contact){
        const path=motion.times(safe)
        return {travel:path.plus(adjustment),remainder:motion.minus(path),collided:true,contact}
      }
    }
    return free(motion.plus(adjustment))
  }
}

import {CollisionObject2D} from './collision.js'
import {Node2D} from './canvas.js'
import {childrenOf,entered,leaving,physicsSystems,treeColliders,type PhysicsSystem,type SceneTree} from './tree.js'
import {CapsuleShape2D,CircleShape2D,RectangleShape2D,SegmentShape2D} from './rectangle.js'
import {Signal} from './object.js'
import {
  circle,rectangle,capsule,segment,overlap,polygonContacts,segmentShapes,
  ensurePlanck,isRapierRuntime,type Boundary2D,type Convex2D
} from './overlap.js'
import type {Affine} from './ports.js'
import * as P from 'planck'
import * as RAPIER from '@dimforge/rapier2d'

declare const GDMINI_RAPIER:boolean

const spaces=new WeakMap<SceneTree,AreaSpace>()
export function editable(n:Node2D){
  if(n.is_inside_tree()&&spaces.get(n.get_tree())?.flushing)
    throw Error('Cannot change monitoring or shapes during area signal delivery. Defer the operation.')
}
type Primitive=RectangleShape2D|CircleShape2D|CapsuleShape2D|SegmentShape2D
type ShapeCache={matrix:Affine;shape:Primitive;rev:number;box:Boundary2D}
const cacheSlot1=Symbol('shapeCache1')
const cacheSlot2=Symbol('shapeCache2')
function sameAffine(a:Affine,b:Affine){
  return a===b||(a[0]===b[0]&&a[1]===b[1]&&a[2]===b[2]&&a[3]===b[3]&&a[4]===b[4]&&a[5]===b[5])
}
export class CollisionShape2D extends Node2D {
  #shape:Primitive|null=null
  #disabled=false;
  [cacheSlot1]?:ShapeCache;
  [cacheSlot2]?:ShapeCache
  get shape(){return this.#shape}
  set shape(v:Primitive|null){
    editable(this)
    if(v!==null&&!(v instanceof RectangleShape2D)&&!(v instanceof CircleShape2D)&&
      !(segmentShapes&&(v instanceof SegmentShape2D||v instanceof CapsuleShape2D)))throw TypeError('Unsupported Shape2D')
    this.#shape=v
  }
  get disabled(){return this.#disabled}
  set disabled(v:boolean){editable(this);this.#disabled=v}
  set_disabled(value:boolean){this.disabled=value}
  is_disabled(){return this.disabled}
  get_shape(){return this.shape}
  set_shape(value:Primitive|null){this.shape=value}
}
export function worldShape(child:CollisionShape2D,matrix=child.globalMatrix(),remember=true):Boundary2D{
  const shape=child.shape
  if(!shape)throw Error('Missing collision shape')
  const rev=shape.geometryRevision
  const c1=child[cacheSlot1]
  if(c1&&c1.shape===shape&&c1.rev===rev&&sameAffine(c1.matrix,matrix))return c1.box
  const c2=child[cacheSlot2]
  if(c2&&c2.shape===shape&&c2.rev===rev&&sameAffine(c2.matrix,matrix))return c2.box
  const box=segmentShapes&&shape instanceof CapsuleShape2D?capsule(matrix,shape.radius,shape.mid_height):
    segmentShapes&&shape instanceof SegmentShape2D?segment(matrix,shape.a,shape.b):
    shape instanceof CircleShape2D?circle(matrix,shape.radius):
    rectangle(matrix,(shape as RectangleShape2D).size)
  if(remember){
    child[cacheSlot2]=c1
    child[cacheSlot1]={matrix,shape,rev,box}
  }
  return box
}
export const convexPieces=Symbol('convexPieces')
type CompoundShape=Node2D&{disabled:boolean;[convexPieces](matrix?:Affine):readonly Convex2D[]}
export type ShapeOwner=CollisionShape2D|CompoundShape
export function isShapeOwner(child:unknown):child is ShapeOwner{
  return child instanceof CollisionShape2D||(polygonContacts&&child instanceof Node2D&&convexPieces in child)
}
export function visitShapes(node:Node2D,visit:(shape:ShapeOwner,box:Boundary2D,index:number)=>void,
                            committed?:WeakMap<ShapeOwner,Affine>){
  let index=0
  const children=childrenOf(node)
  for(let i=0;i<children.length;i++){
    const child=children[i]
    if(!isShapeOwner(child))continue
    if(child instanceof CollisionShape2D){
      if(!child.shape)continue
      if(!child.disabled)visit(child,worldShape(child,committed?.get(child)),index)
      index++
    }else if(polygonContacts){
      for(const box of child[convexPieces](committed?.get(child))){
        if(!child.disabled)visit(child,box,index)
        index++
      }
    }
  }
}
const report=Symbol('contacts')
const reportBodies=Symbol('bodyContacts')
const currentBodyCount=Symbol('currentBodyCount')
const currentAreaCount=Symbol('currentAreaCount')
export class Area2D extends CollisionObject2D {
  readonly area_entered=new Signal<[Area2D]>(this)
  readonly area_exited=new Signal<[Area2D]>(this)
  readonly body_entered=new Signal<[Node2D]>(this)
  readonly body_exited=new Signal<[Node2D]>(this)
  #bodies=new Map<Node2D,()=>void>()
  #seen=new Set<Area2D>()
  #monitoring=true
  #monitorable=true
  get monitoring(){return this.#monitoring}
  set monitoring(v:boolean){
    if(this.#monitoring===v)return
    editable(this)
    this.#monitoring=v
    if(!v){
      if(this.is_inside_tree())spaces.get(this.get_tree())?.cancel(this)
      this[report](new Set())
      this[reportBodies](new Set())
    }
  }
  get monitorable(){return this.#monitorable}
  set monitorable(v:boolean){editable(this);this.#monitorable=v}
  set_monitoring(value:boolean){this.monitoring=value}
  is_monitoring(){return this.monitoring}
  set_monitorable(value:boolean){this.monitorable=value}
  is_monitorable(){return this.monitorable}
  has_overlapping_areas(){if(!this.monitoring)throw Error("Monitoring disabled");return this.#seen.size>0}
  get_overlapping_areas(){if(!this.monitoring)throw Error("Monitoring disabled");return [...this.#seen]}
  overlaps_area(area:Area2D){return this.#seen.has(area)}
  has_overlapping_bodies(){if(!this.monitoring)throw Error('Monitoring disabled');return this.#bodies.size>0}
  get_overlapping_bodies(){if(!this.monitoring)throw Error('Monitoring disabled');return [...this.#bodies.keys()]}
  overlaps_body(body:Node2D){return this.#bodies.has(body)};
  [currentBodyCount](){return this.#bodies.size};
  [currentAreaCount](){return this.#seen.size}
  override [entered](){
    super[entered]()
    const tree=this.get_tree()
    let space=spaces.get(tree)
    if(!space){space=new AreaSpace(tree);spaces.set(tree,space);tree[physicsSystems].add(space)}
    space.add(this)
  }
  override [leaving](){
    const tree=this.get_tree(),space=spaces.get(tree)!
    space.remove(this)
    if(!space.size){space.dispose();tree[physicsSystems].delete(space);spaces.delete(tree)}
    super[leaving]()
  }
  [report](next:Set<Area2D>,reentered?:Set<Area2D>){
    for(const peer of [...this.#seen]){
      if(next.has(peer)&&!reentered?.has(peer))continue
      if(this.#seen.delete(peer))this.area_exited.emit(peer)
    }
    for(const peer of next){
      if(this.#seen.has(peer))continue
      this.#seen.add(peer);this.area_entered.emit(peer)
    }
  }
  [reportBodies](next:Set<Node2D>){
    for(const [body,leave] of [...this.#bodies])if(!next.has(body))leave()
    for(const body of next){
      if(this.#bodies.has(body)||!body.is_inside_tree())continue
      const leave=()=>{
        if(!this.#bodies.delete(body))return
        body.tree_exiting.disconnect(leave)
        this.body_exited.emit(body)
      }
      this.#bodies.set(body,leave)
      body.tree_exiting.connect(leave)
      this.body_entered.emit(body)
    }
  }
}

type SplitBodyQuery=((box:Boundary2D,mask:number)=>Iterable<Node2D>)&{
  staticVersion?:number
  dynamicVersion?:number
  queryStatic?:(box:Boundary2D,mask:number,out:Set<Node2D>)=>void
  queryDynamic?:(box:Boundary2D,mask:number,out:Set<Node2D>)=>void
}
type BodyQueries={bodyQuery?(tree:SceneTree):SplitBodyQuery}

type ShapeKey={resource:Primitive|null;nextPiece?:ShapeKey;detached?:boolean}
type AreaProxy={
  uid:number;treeId:number;node:Area2D;owner:ShapeOwner;shape:ShapeKey;box:Boundary2D
  contacts?:ShapeKey|Set<ShapeKey>
}
type PairState={peer:Area2D;enabled:boolean;touching:boolean}
type AreaRecord={
  monitoring:boolean
  monitorable:boolean
  layer:number
  mask:number
  proxies:AreaProxy[]
  staticBodies?:Node2D[]
  hadContacts?:boolean
}

function boxesOverlap(a:Boundary2D,b:Boundary2D){
  return a.minX<=b.maxX&&a.maxX>=b.minX&&a.minY<=b.maxY&&a.maxY>=b.minY
}

interface AreaBroadIndex {
  insert(p:AreaProxy):number
  update(id:number,p:AreaProxy,prev:Boundary2D):void
  remove(id:number):void
  query(box:Boundary2D,visit:(p:AreaProxy)=>void):void
  dispose():void
}

class PlanckAreaIndex implements AreaBroadIndex {
  #tree:P.DynamicTree<AreaProxy>
  #aabb:P.AABB
  #qAabb:P.AABB
  #disp:P.Vec2
  constructor(){
    ensurePlanck()
    this.#tree=new P.DynamicTree<AreaProxy>()
    this.#aabb=new P.AABB()
    this.#qAabb=new P.AABB()
    this.#disp=new P.Vec2(0,0)
  }
  insert(p:AreaProxy){
    this.#aabb.lowerBound.setNum(p.box.minX,p.box.minY)
    this.#aabb.upperBound.setNum(p.box.maxX,p.box.maxY)
    return this.#tree.createProxy(this.#aabb,p)
  }
  update(id:number,p:AreaProxy,prev:Boundary2D){
    this.#aabb.lowerBound.setNum(p.box.minX,p.box.minY)
    this.#aabb.upperBound.setNum(p.box.maxX,p.box.maxY)
    this.#disp.setNum(p.box.x-prev.x,p.box.y-prev.y)
    this.#tree.moveProxy(id,this.#aabb,this.#disp)
  }
  remove(id:number){this.#tree.destroyProxy(id)}
  query(box:Boundary2D,visit:(p:AreaProxy)=>void){
    this.#qAabb.lowerBound.setNum(box.minX,box.minY)
    this.#qAabb.upperBound.setNum(box.maxX,box.maxY)
    this.#tree.query(this.#qAabb,id=>{
      const p=this.#tree.getUserData(id)
      if(p&&boxesOverlap(box,p.box))visit(p)
      return true
    })
  }
  dispose(){}
}

class RapierAreaIndex implements AreaBroadIndex {
  #world:RAPIER.World
  #nextId=1
  #byId=new Map<number,{col:RAPIER.Collider;p:AreaProxy;hx:number;hy:number}>()
  #byHandle=new Map<number,{col:RAPIER.Collider;p:AreaProxy;hx:number;hy:number}>()
  #dirty=false
  #center={x:0,y:0}
  #half={x:0,y:0}
  constructor(){
    this.#world=new RAPIER.World({x:0,y:0})
  }
  insert(p:AreaProxy){
    const id=this.#nextId++
    const b=p.box,hx=Math.max(1e-4,(b.maxX-b.minX)*.5),hy=Math.max(1e-4,(b.maxY-b.minY)*.5)
    const col=this.#world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx,hy).setTranslation((b.minX+b.maxX)*.5,(b.minY+b.maxY)*.5).setSensor(true)
    )
    const rec={col,p,hx,hy}
    this.#byId.set(id,rec)
    this.#byHandle.set(col.handle,rec)
    this.#dirty=true
    return id
  }
  update(id:number,p:AreaProxy){
    const rec=this.#byId.get(id)
    if(!rec)return
    const b=p.box,hx=Math.max(1e-4,(b.maxX-b.minX)*.5),hy=Math.max(1e-4,(b.maxY-b.minY)*.5)
    const cx=(b.minX+b.maxX)*.5,cy=(b.minY+b.maxY)*.5
    if(Math.abs(hx-rec.hx)<=1e-4&&Math.abs(hy-rec.hy)<=1e-4){
      rec.col.setTranslation({x:cx,y:cy});rec.p=p;this.#dirty=true;return
    }
    this.#byHandle.delete(rec.col.handle)
    this.#world.removeCollider(rec.col,false)
    const col=this.#world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx,hy).setTranslation(cx,cy).setSensor(true)
    )
    rec.col=col;rec.p=p;rec.hx=hx;rec.hy=hy
    this.#byHandle.set(col.handle,rec)
    this.#dirty=true
  }
  remove(id:number){
    const rec=this.#byId.get(id)
    if(!rec)return
    this.#byId.delete(id)
    this.#byHandle.delete(rec.col.handle)
    this.#world.removeCollider(rec.col,false);this.#dirty=true
  }
  query(box:Boundary2D,visit:(p:AreaProxy)=>void){
    if(this.#dirty){this.#world.step();this.#dirty=false}
    this.#center.x=(box.minX+box.maxX)*.5;this.#center.y=(box.minY+box.maxY)*.5
    this.#half.x=Math.max(0,(box.maxX-box.minX)*.5);this.#half.y=Math.max(0,(box.maxY-box.minY)*.5)
    this.#world.collidersWithAabbIntersectingAabb(this.#center,this.#half,col=>{
      const rec=this.#byHandle.get(col.handle)
      if(rec&&boxesOverlap(box,rec.p.box))visit(rec.p)
      return true
    })
  }
  dispose(){this.#world.free()}
}

const emptySet=new Set<Node2D>()

// Per-tree discrete sensors backed by incremental broad-phase (Planck DynamicTree / Rapier World).
class AreaSpace implements PhysicsSystem {
  #nodes=new Set<Area2D>()
  #orderedAreas:Area2D[]=[]
  #areaOrder=new Map<Area2D,number>()
  #collidersRef?:readonly unknown[]
  #pending=new Map<Area2D,{hits:Set<Area2D>;reentered?:Set<Area2D>}>()
  #bodyPairs=new Map<Area2D,Set<Node2D>>()
  #records=new Map<Area2D,AreaRecord>()
  #shapeKeys=new WeakMap<ShapeOwner,ShapeKey>()
  #pairs=new Map<AreaProxy,Map<AreaProxy,PairState>>()
  // Keep peers affected by cancel() until step() recomputes their contacts, even if they never move.
  #affectedAreas=new Set<Area2D>()
  #index?:AreaBroadIndex
  #rapier?:boolean
  #nextUid=1
  #areasDirty=true
  #lastStaticVer=-1
  #lastDynamicVer=-1
  #hadQuery=false
  flushing=false

  constructor(private readonly tree:SceneTree){}
  get size(){return this.#nodes.size}

  #ensureIndex():AreaBroadIndex{
    const useRapier=typeof GDMINI_RAPIER!=='undefined'?GDMINI_RAPIER:isRapierRuntime()
    if(!this.#index||this.#rapier!==useRapier){
      this.#index?.dispose()
      this.#index=(typeof GDMINI_RAPIER!=='undefined'?GDMINI_RAPIER:isRapierRuntime())?new RapierAreaIndex():new PlanckAreaIndex()
      this.#rapier=useRapier
      this.#records.clear()
      this.#pairs.clear()
      this.#areasDirty=true
      this.#lastStaticVer=-1
      this.#lastDynamicVer=-1
    }
    return this.#index
  }

  dispose(){
    this.#index?.dispose()
    this.#index=undefined
    this.#records.clear()
    this.#pairs.clear()
    this.#affectedAreas.clear()
  }

  add(area:Area2D){
    this.#nodes.add(area)
    area.child_exiting_tree.connect(this.#shapeLeaving)
    this.#collidersRef=undefined
    this.#areasDirty=true
  }

  // A shape can leave and return to the same slot before the next sample.
  #shapeLeaving=(child:unknown)=>{
    if(!isShapeOwner(child))return
    const key=this.#shapeKeys.get(child)
    if(key)key.detached=true
  }

  // The same owner can get a new resource, and different owners can share one.
  // Keep the key stable when monitoring alone recreates an area's proxies.
  #shapeKey(owner:ShapeOwner,previous?:AreaProxy):ShapeKey{
    // visitShapes yields a polygon's convex pieces consecutively.
    if(previous?.owner===owner)return previous.shape.nextPiece??={resource:null}
    const resource=owner instanceof CollisionShape2D?owner.shape:null
    let key=this.#shapeKeys.get(owner)
    if(!key||key.detached||key.resource!==resource)this.#shapeKeys.set(owner,key={resource})
    return key
  }

  #detachProxy(proxy:AreaProxy,index:AreaBroadIndex){
    index.remove(proxy.treeId)
    const peers=this.#pairs.get(proxy)
    if(peers){
      for(const other of peers.keys()){
        this.#pairs.get(other)?.delete(proxy)
        this.#affectedAreas.add(other.node)
      }
      this.#pairs.delete(proxy)
    }
  }

  cancel(area:Area2D){
    this.#pending.delete(area)
    this.#bodyPairs.delete(area)
    const rec=this.#records.get(area)
    if(rec&&this.#index){
      for(let i=0;i<rec.proxies.length;i++)this.#detachProxy(rec.proxies[i],this.#index)
    }
    this.#records.delete(area)
    this.#areasDirty=true
  }

  remove(area:Area2D){
    this.#nodes.delete(area)
    area.child_exiting_tree.disconnect(this.#shapeLeaving)
    this.#affectedAreas.delete(area)
    this.#collidersRef=undefined
    this.cancel(area)
    for(const {hits} of this.#pending.values())hits.delete(area)
    for(const peer of this.#nodes){
      if(peer.overlaps_area(area))peer[report](new Set(peer.get_overlapping_areas().filter(n=>n!==area)))
    }
    area[report](new Set())
    area[reportBodies](new Set())
  }

  flushQueries(){
    this.flushing=true
    try{
      for(const [area,next] of this.#bodyPairs)area[reportBodies](next)
      for(const [area,{hits,reentered}] of this.#pending)area[report](hits,reentered)
    }finally{
      this.#pending.clear()
      this.#bodyPairs.clear()
      this.flushing=false
    }
  }

  #syncOrder():readonly Area2D[]{
    const colliders=this.tree[treeColliders]()
    if(this.#collidersRef!==colliders){
      this.#collidersRef=colliders
      const ordered:Area2D[]=[]
      this.#areaOrder.clear()
      for(let i=0;i<colliders.length;i++){
        const n=colliders[i]
        if(n instanceof Area2D&&this.#nodes.has(n)){
          this.#areaOrder.set(n,ordered.length)
          ordered.push(n)
        }
      }
      this.#orderedAreas=ordered
    }
    return this.#orderedAreas
  }

  step(){
    const index=this.#ensureIndex()
    const areas=this.#syncOrder()
    const query=(this.tree.services.motion as BodyQueries|undefined)?.bodyQuery?.(this.tree)
    const hasSplit=!!(query&&query.staticVersion!==undefined&&query.dynamicVersion!==undefined&&query.queryStatic&&query.queryDynamic)
    const queryToggled=!!query!==this.#hadQuery
    const staticChanged=queryToggled||!hasSplit||query!.staticVersion!==this.#lastStaticVer
    const dynamicChanged=queryToggled||!hasSplit||query!.dynamicVersion!==this.#lastDynamicVer

    const movedAreas=new Set<Area2D>()
    const propDirtyAreas=new Set<Area2D>()
    const changedProxies=new Set<AreaProxy>()
    const affectedAreas=this.#affectedAreas
    const tmpShapes:ShapeOwner[]=[]
    const tmpBoxes:Boundary2D[]=[]

    for(let ai=0;ai<areas.length;ai++){
      const node=areas[ai]
      tmpShapes.length=0;tmpBoxes.length=0
      visitShapes(node,(shape,box)=>{tmpShapes.push(shape);tmpBoxes.push(box)})
      let rec=this.#records.get(node)
      let geomChanged=!rec
      if(!rec){
        rec={monitoring:node.monitoring,monitorable:node.monitorable,
             layer:node.collision_layer,mask:node.collision_mask,proxies:[]}
        this.#records.set(node,rec)
      }
      const proxies=rec.proxies
      let displaced:Map<ShapeKey,AreaProxy>|undefined
      for(let k=0;k<tmpBoxes.length;k++){
        const owner=tmpShapes[k],box=tmpBoxes[k]
        const current=proxies[k]
        if(current&&current.box===box&&current.owner===owner&&!current.shape.detached)continue
        const shape=this.#shapeKey(owner,k?proxies[k-1]:undefined)
        // Disabling a shape compacts the active list. Match only the displaced
        // suffix by owner so existing pairs keep their monitorable flags.
        if(current&&current.shape!==shape){
          displaced=new Map()
          for(let j=k;j<proxies.length;j++)displaced.set(proxies[j].shape,proxies[j])
          proxies.length=k
          geomChanged=true
        }
        let p=proxies[k]??displaced?.get(shape)
        displaced?.delete(shape)
        if(!p){
          p={uid:this.#nextUid++,treeId:0,node,owner,shape,box}
          p.treeId=index.insert(p)
          changedProxies.add(p)
          geomChanged=true
        }else if(p.box!==box){
          const prevBox=p.box
          p.box=box
          index.update(p.treeId,p,prevBox)
          changedProxies.add(p)
          geomChanged=true
        }
        proxies[k]=p
      }
      if(displaced)for(const p of displaced.values())this.#detachProxy(p,index)
      if(proxies.length>tmpBoxes.length){
        for(let k=tmpBoxes.length;k<proxies.length;k++)this.#detachProxy(proxies[k],index)
        proxies.length=tmpBoxes.length
        geomChanged=true
      }
      if(geomChanged){
        movedAreas.add(node)
        if(node.monitoring)affectedAreas.add(node)
      }
      if(rec.monitoring!==node.monitoring||rec.monitorable!==node.monitorable||
         rec.layer!==node.collision_layer||rec.mask!==node.collision_mask){
        propDirtyAreas.add(node)
        if(node.monitoring)affectedAreas.add(node)
        for(let k=0;k<proxies.length;k++)changedProxies.add(proxies[k])
      }
    }

    const anyAreaChanged=this.#areasDirty||movedAreas.size>0||propDirtyAreas.size>0||changedProxies.size>0
    if(!anyAreaChanged&&!staticChanged&&!dynamicChanged)return
    this.#areasDirty=false
    this.#hadQuery=!!query
    if(hasSplit){
      this.#lastStaticVer=query!.staticVersion!
      this.#lastDynamicVer=query!.dynamicVersion!
    }

    // 1. Update Area-vs-Body contacts with zero Set allocation for empty sensors
    if(query){
      const dynScratch=new Set<Node2D>()
      for(let ai=0;ai<areas.length;ai++){
        const node=areas[ai]
        const rec=this.#records.get(node)!
        if(!node.monitoring){
          rec.monitoring=false;rec.monitorable=node.monitorable
          rec.layer=node.collision_layer;rec.mask=node.collision_mask
          continue
        }
        const areaMoved=movedAreas.has(node)
        const maskChanged=rec.mask!==node.collision_mask||!rec.monitoring
        const proxies=rec.proxies
        if(hasSplit){
          const needStatic=staticChanged||areaMoved||maskChanged||!rec.staticBodies
          if(needStatic){
            if(!node.collision_mask||!proxies.length){
              rec.staticBodies=[]
            }else{
              dynScratch.clear()
              for(let k=0;k<proxies.length;k++)query.queryStatic!(proxies[k].box,node.collision_mask,dynScratch)
              rec.staticBodies=dynScratch.size?[...dynScratch]:[]
            }
          }
          const needDynamic=needStatic||dynamicChanged||propDirtyAreas.has(node)
          if(needDynamic){
            const sBodies=rec.staticBodies!
            dynScratch.clear()
            if(node.collision_mask&&proxies.length){
              for(let k=0;k<proxies.length;k++)query.queryDynamic!(proxies[k].box,node.collision_mask,dynScratch)
            }
            if(!sBodies.length&&!dynScratch.size){
              if(node[currentBodyCount]()>0||this.#bodyPairs.has(node))this.#bodyPairs.set(node,emptySet)
            }else{
              const bodies=new Set<Node2D>(sBodies)
              for(const b of dynScratch)bodies.add(b)
              this.#bodyPairs.set(node,bodies)
            }
          }
        }else{
          const bodies=new Set<Node2D>()
          for(let k=0;k<proxies.length;k++)for(const body of query(proxies[k].box,node.collision_mask))bodies.add(body)
          this.#bodyPairs.set(node,bodies)
        }
      }
    }

    // Update saved record flags after maskChanged checks
    for(const node of propDirtyAreas){
      const rec=this.#records.get(node)
      if(rec){
        rec.monitoring=node.monitoring;rec.monitorable=node.monitorable
        rec.layer=node.collision_layer;rec.mask=node.collision_mask
      }
    }

    // 2. Incremental Area-vs-Area broad-phase + narrow-phase update
    if(!changedProxies.size&&!affectedAreas.size)return
    const savedAB=new Map<AreaProxy,Map<AreaProxy,boolean>>()
    const savedBA=new Map<AreaProxy,Map<AreaProxy,boolean>>()
    for(const p of changedProxies){
      const peers=this.#pairs.get(p)
      if(!peers)continue
      const mAB=new Map<AreaProxy,boolean>(),mBA=new Map<AreaProxy,boolean>()
      for(const [other,st] of peers){
        mAB.set(other,st.enabled)
        const rev=this.#pairs.get(other)
        if(rev){
          const revSt=rev.get(p)
          if(revSt)mBA.set(other,revSt.enabled)
          rev.delete(p)
        }
        if(other.node.monitoring)affectedAreas.add(other.node)
      }
      savedAB.set(p,mAB)
      savedBA.set(p,mBA)
      peers.clear()
    }

    const candidates:AreaProxy[]=[]
    for(const a of changedProxies){
      if(a.node.monitoring)affectedAreas.add(a.node)
      candidates.length=0
      index.query(a.box,b=>{
        if(b.node!==a.node&&(!changedProxies.has(b)||a.uid<b.uid))candidates.push(b)
      })
      const oldAB=savedAB.get(a),oldBA=savedBA.get(a)
      for(let i=0;i<candidates.length;i++){
        const b=candidates[i]
        const touching=overlap(a.box,b.box)
        // Two changed proxies can be saved in scene order but queried in UID order.
        const enAB=oldAB?.get(b)??savedBA.get(b)?.get(a)??b.node.monitorable
        const enBA=oldBA?.get(b)??savedAB.get(b)?.get(a)??a.node.monitorable
        let peersA=this.#pairs.get(a)
        if(!peersA)this.#pairs.set(a,peersA=new Map())
        peersA.set(b,{peer:b.node,enabled:enAB,touching})
        let peersB=this.#pairs.get(b)
        if(!peersB)this.#pairs.set(b,peersB=new Map())
        peersB.set(a,{peer:a.node,enabled:enBA,touching})
        if(b.node.monitoring)affectedAreas.add(b.node)
      }
    }

    for(let ai=0;ai<areas.length;ai++){
      const area=areas[ai]
      if(!affectedAreas.has(area)||!area.monitoring)continue
      const rec=this.#records.get(area)
      if(!rec)continue
      const mask=area.collision_mask
      let hits:Set<Area2D>|undefined,reentered:Set<Area2D>|undefined
      for(let k=0;k<rec.proxies.length;k++){
        const proxy=rec.proxies[k],previous=proxy.contacts
        proxy.contacts=undefined
        const peers=mask&&this.#pairs.get(proxy)
        if(!peers)continue
        for(const [other,st] of peers){
          if(!st.enabled||!st.touching||!(mask&st.peer.collision_layer))continue
          hits??=new Set()
          // A single surviving shape pair keeps the area contact continuous.
          if(previous===other.shape||previous instanceof Set&&previous.has(other.shape)){
            reentered?.delete(st.peer)
          }else if(rec.hadContacts&&!hits.has(st.peer)&&area.overlaps_area(st.peer)){
            (reentered??=new Set()).add(st.peer)
          }
          hits.add(st.peer)
          if(!proxy.contacts)proxy.contacts=other.shape
          else if(proxy.contacts instanceof Set)proxy.contacts.add(other.shape)
          else proxy.contacts=new Set([proxy.contacts,other.shape])
        }
      }
      rec.hadContacts=!!hits
      if(!hits){
        if(area[currentAreaCount]()>0||this.#pending.has(area))this.#pending.set(area,{hits:new Set()})
      }else{
        if(hits.size>1)hits=new Set([...hits].sort((x,y)=>(this.#areaOrder.get(x)??0)-(this.#areaOrder.get(y)??0)))
        this.#pending.set(area,{hits,reentered})
      }
    }
    affectedAreas.clear()
  }
}

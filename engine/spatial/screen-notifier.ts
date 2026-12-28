import {entered,leaving,type SceneTree} from '../tree.js'
import {Signal} from '../object.js'
import {Vector3} from '../value.js'
import {transformBox} from '../space-ops.js'
import {AABB,minus,plus,times,type CameraProjection} from './math.js'
import {Visual3D,type Camera3D} from './nodes.js'

const change=/* @__PURE__ */Symbol('screenChange')
const generation=/* @__PURE__ */Symbol('screenGeneration')
export const applyScreenMode=/* @__PURE__ */Symbol('applyScreenMode')
type Hits=Map<VisibleOnScreenNotifier3D,number>
type State={nodes:Set<VisibleOnScreenNotifier3D>,visible:Hits}
const scenes=/* @__PURE__ */new WeakMap<SceneTree,State>()

export interface VisibleOnScreenNotifier3D extends Visual3D {
  readonly screen_entered:Signal
  readonly screen_exited:Signal
  readonly [generation]:number
  aabb:AABB
  get_aabb():AABB
  set_aabb(value:AABB):void
  is_on_screen():boolean
  [applyScreenMode](enabled:boolean):void
  [change](enabled:boolean):void
}
// Isolate the symbol-keyed lifecycle methods so unused spatial builds can
// discard the entire notifier, including its event list and private fields.
export const VisibleOnScreenNotifier3D:new(...args:ConstructorParameters<typeof Visual3D>)=>VisibleOnScreenNotifier3D=
/* @__PURE__ */(()=>class VisibleOnScreenNotifier3D extends Visual3D {
  readonly screen_entered=new Signal(this)
  readonly screen_exited=new Signal(this)
  aabb=new AABB(new Vector3(-1,-1,-1),new Vector3(2,2,2))
  #on=false
  #revision=0
  get [generation](){return this.#revision}
  get_aabb(){return this.aabb}
  set_aabb(value:AABB){this.aabb=value}
  is_on_screen(){return this.#on}
  [applyScreenMode](_enabled:boolean):void{}
  [change](enabled:boolean){
    this.#on=enabled
    const signal=enabled?this.screen_entered:this.screen_exited
    signal.emit()
    // A listener can change the target or mode. Apply the new binding.
    this[applyScreenMode](enabled)
  }
  override [entered](){
    super[entered]()
    const tree=this.get_tree()
    let state=scenes.get(tree)
    if(!state)scenes.set(tree,state={nodes:new Set(),visible:new Map()})
    state.nodes.add(this)
    this.#on=false
  }
  override [leaving](){
    const tree=this.get_tree(),state=scenes.get(tree)
    state?.nodes.delete(this)
    state?.visible.delete(this)
    if(!state?.nodes.size)scenes.delete(tree)
    this.#revision++
    this.#on=false
    super[leaving]()
  }
})()

type Face=readonly [normal:Vector3,offset:number]
// In camera coordinates, x at depth d ranges from (shift.x - half.x)*d
// to (shift.x + half.x)*d. The orthographic slice is independent of d.
function faces(f:CameraProjection){
  const {x,y,z}=f.eye.basis
  const planes:Face[]=[[times(z,-1),-f.near],[z,f.far]]
  const side=(axis:Vector3,extent:number)=>{
    planes.push(f.ortho?[axis,extent]:[minus(axis,times(z,extent)),0])
  }
  side(x,f.half.x-f.shift.x)
  side(times(x,-1),f.half.x+f.shift.x)
  side(y,f.half.y-f.shift.y)
  side(times(y,-1),f.half.y+f.shift.y)
  return {origin:f.eye.origin,planes}
}

// Godot tests the world AABB, not the center or eight projected corners.
// Reject a plane if even the most inward corner is on or outside it.
function intersects(view:ReturnType<typeof faces>,box:AABB){
  const low=minus(box.position,view.origin),high=plus(low,box.size)
  for(const [n,d] of view.planes){
    const x=n.x<0?low.x:high.x,y=n.y<0?low.y:high.y,z=n.z<0?low.z:high.z
    if(n.x*x+n.y*y+n.z*z+d<=0)return false
  }
  return true
}

export function finishSpatialVisibility(tree:SceneTree){
  const state=scenes.get(tree)
  if(!state)return
  const views=new Map<Camera3D,ReturnType<typeof faces>>(),hits:Hits=new Map()
  for(const node of state.nodes){
    if(!node.is_visible_in_tree())continue
    const view=node.get_viewport(),camera=view?.$camera
    if(!camera||view.disable_3d||!(camera.cull_mask&node.layers))continue
    const {x,y,z}=node.aabb.size
    if(x<=0&&y<=0&&z<=0)continue
    let frustum=views.get(camera)
    if(!frustum)views.set(camera,frustum=faces(camera.frustum()))
    if(intersects(frustum,transformBox(node.global_transform,node.aabb)))hits.set(node,node[generation])
  }
  // The rendering server prepends new hits to a persistent list. Snapshot
  // transitions so freeing or reparenting a sibling cannot send stale events.
  const changes:[VisibleOnScreenNotifier3D,number,boolean][]=[]
  for(const [node,id] of state.visible)if(!hits.has(node)){
    state.visible.delete(node)
    changes.push([node,id,false])
  }
  for(const [node,id] of hits)if(!state.visible.has(node)){
    state.visible.set(node,id)
    changes.push([node,id,true])
  }
  for(let i=changes.length-1;i>=0;i--){
    const [node,id,enabled]=changes[i]
    if(node[generation]===id)node[change](enabled)
  }
}

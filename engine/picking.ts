import {Node,canvasViewport,childrenOf,nodeViewport,treeColliders,treeViewportOwner} from './tree.js'
import {InputEventMouse,InputEventMouseMotion,type Affine,type PointerEvent2D} from './ports.js'
import {Vector2} from './value.js'
import type {Viewport2D} from './viewport.js'
import {inverse,transformPoint} from './affine.js'
import {CanvasItem,layerOf,topLevel} from './canvas.js'
import {CollisionObject2D} from './collision.js'
import {visitShapes} from './area.js'
import {containsPoint} from './overlap.js'

type Pick={object:CollisionObject2D;shape:number;z:number;order:number}
type Hover=Map<CollisionObject2D,Set<number>>
type InputPass={queue:PointerEvent2D[];hover:Hover;cursor?:InputEventMouse}
type ViewNode=Node&{[canvasViewport]?:Viewport2D}
function zIndex(node:CanvasItem):number{
  const parent=node.get_parent()
  return node.z_index+(!topLevel(node)&&node.z_as_relative&&parent instanceof CanvasItem?zIndex(parent):0)
}
function exit(old:Hover,next:Hover){
  for(const [object] of old)if(!next.has(object)&&object.is_inside_tree()){
    object._mouse_exit();object.mouse_exited.emit()
  }
  for(const [object,indices] of old)for(const i of indices)
    if(!next.get(object)?.has(i)&&object.is_inside_tree()){
      object._mouse_shape_exit(i);object.mouse_shape_exited.emit(i)
    }
}
function enclosingLayer(node:Node):Node|null{
  for(let p=node.get_parent();p;p=p.get_parent())if(layerOf(p))return p
  return null
}
function collect(root:Node,viewport:Viewport2D,position:Vector2){
  const layers=new Map<Node|null,Pick[]>()
  if(!root.is_inside_tree())return {owner:undefined,layers}
  const tree=root.get_tree()
  let owner=tree[treeViewportOwner](viewport)
  if(!owner&&(root as ViewNode)[canvasViewport]===viewport)owner=root
  if(!owner){
    const findOwner=(n:ViewNode)=>{
      if(n[canvasViewport]===viewport){owner=n;return}
      for(const child of childrenOf(n)){findOwner(child as ViewNode);if(owner)return}
    }
    findOwner(root as ViewNode)
  }
  if(!owner)return {owner,layers}
  const colliders=tree[treeColliders]()
  let order=0,lastCm:Affine|undefined,lastPoint=position
  for(let i=0;i<colliders.length;i++){
    const n=colliders[i] as CollisionObject2D
    if(!n.input_pickable||!n.collision_layer||nodeViewport(n)!==viewport||!n.can_process()||!n.is_visible_in_tree())continue
    const layer=enclosingLayer(n)
    let hits=layers.get(layer)
    if(!hits)layers.set(layer,hits=[])
    // Resolve the live canvas at the physics query boundary, without using
    // rounded pixels or interpolated item positions for gameplay geometry.
    const cm=n.canvasMatrix()
    if(!lastCm||cm[0]!==lastCm[0]||cm[1]!==lastCm[1]||cm[2]!==lastCm[2]||cm[3]!==lastCm[3]||cm[4]!==lastCm[4]||cm[5]!==lastCm[5]){
      lastCm=cm;lastPoint=transformPoint(inverse(cm),position)
    }
    const p=lastPoint,z=zIndex(n),serial=order++
    visitShapes(n,(_owner,shape,index)=>{
      if(hits!.length>=64||p.x<shape.minX||p.x>shape.maxX||p.y<shape.minY||p.y>shape.maxY)return
      if(containsPoint(shape,p))hits!.push({object:n,shape:index,z,order:serial})
    })
  }
  return {owner,layers}
}

// SceneTree sends picking events after physics_frame and before the first
// _physics_process. The optional service keeps input-only builds free of SAT.
export class ShapePicking2D {
  #states=new Map<Viewport2D,InputPass>()
  push(viewport:Viewport2D,event:PointerEvent2D,handled:boolean){
    if(!viewport.physics_object_picking)return
    let state=this.#states.get(viewport)
    if(!state)this.#states.set(viewport,state={queue:[],hover:new Map()})
    if(event instanceof InputEventMouse)state.cursor=handled?undefined:event
    if(!handled)state.queue.push(event)
  }
  step(root:unknown){
    if(!(root instanceof Node)){this.#states.clear();return}
    for(const [view,pass] of this.#states){
      if(!view.physics_object_picking){
        this.#states.delete(view);exit(pass.hover,new Map());continue
      }
      const queue=pass.queue.splice(0)
      const cursor=pass.cursor
      if(cursor&&!queue.some(e=>e instanceof InputEventMouse)){
        // A stationary mouse can enter a moving collider. Do not repeat its
        // input_event each tick when the same object remains underneath it.
        queue.push(new InputEventMouseMotion(cursor.position,new Vector2(),cursor.button_mask))
      }
      const passive=queue[queue.length-1]
      const synthetic=cursor&&passive instanceof InputEventMouseMotion&&passive!==cursor
      if(!cursor&&!queue.some(e=>e instanceof InputEventMouse)){
        exit(pass.hover,new Map());pass.hover.clear()
      }
      for(const event of queue){
        view.beginInput()
        const mouse=event instanceof InputEventMouse,next:Hover=new Map()
        const {owner,layers}=collect(root,view,event.position)
        if(!owner){
          // A pending event cannot keep a removed SubViewport alive.
          this.#states.delete(view)
          exit(pass.hover,next)
          break
        }
        for(const hits of layers.values()){
          if(view.physics_object_picking_sort)hits.sort((a,b)=>b.z-a.z||b.order-a.order)
          for(const {object,shape} of hits){
            if(view.is_input_handled())break
            if(!object.is_inside_tree()||!object.can_process())continue
            const before=pass.hover.get(object)
            if(mouse){
              let indices=next.get(object)
              if(!indices){
                next.set(object,indices=new Set())
                if(!before){object._mouse_enter();object.mouse_entered.emit()}
              }
              indices.add(shape)
              if(!before?.has(shape)){object._mouse_shape_enter(shape);object.mouse_shape_entered.emit(shape)}
            }
            if(!(synthetic&&event===passive&&before)){
              object._input_event(owner,event,shape)
              object.input_event.emit(owner,event,shape)
            }
            if(view.physics_object_picking_first_only)break
          }
        }
        if(mouse){exit(pass.hover,next);pass.hover=next}
      }
      if(!pass.cursor&&!pass.queue.length&&!pass.hover.size)this.#states.delete(view)
    }
  }
}

import {Node2D} from './canvas.js'
import {leaving,type SceneTree} from './tree.js'
import {Rect2,Vector2} from './value.js'
import {Signal} from './object.js'
import {compose,determinant,inverse,type Bounds} from './affine.js'
import type {Affine,DrawCommand,FrameCommands} from './ports.js'

declare const GDMINI_CUSTOM_DRAW:boolean
const transition=/* @__PURE__ */Symbol('screenTransition')
const generation=/* @__PURE__ */Symbol('screenGeneration')
export const applyScreenMode=/* @__PURE__ */Symbol('applyScreenMode')
type Hits=Map<VisibleOnScreenNotifier2D,number>
const active=/* @__PURE__ */new WeakMap<SceneTree,Hits>()

export class VisibleOnScreenNotifier2D extends Node2D {
  readonly screen_entered=new Signal(this)
  readonly screen_exited=new Signal(this)
  #rect=new Rect2(new Vector2(-10,-10),new Vector2(20,20))
  #show=true
  #on=false;
  [generation]=0
  get rect(){return this.#rect}
  set rect(value:Rect2){this.#rect=value;this.queue_redraw?.()}
  set_rect(value:Rect2){this.rect=value}
  get_rect(){return this.rect}
  get show_rect(){return this.#show}
  set show_rect(value:boolean){
    if(this.#show===value)return
    this.#show=value
    this.queue_redraw?.()
  }
  set_show_rect(value:boolean){this.show_rect=value}
  is_showing_rect(){return this.show_rect}
  is_on_screen(){return this.#on}
  [applyScreenMode](_enabled:boolean):void{}
  [transition](enabled:boolean){
    this.#on=enabled
    const signal=enabled?this.screen_entered:this.screen_exited
    signal.emit()
    // Listeners can detach the enabler or change its target before this update.
    this[applyScreenMode](enabled)
  }
  override [leaving](){
    active.get(this.get_tree())?.delete(this)
    this[generation]++
    this.#on=false
    super[leaving]()
  }
}

// Reconstruct the local command bounds before merging the notifier area.
// Only a scripted notifier with drawing commands needs the inverse transform.
function drawingBounds(transform:Affine,commands:DrawCommand[]):Bounds{
  const local=inverse(transform)
  let l=Infinity,t=Infinity,r=-Infinity,bottom=-Infinity
  for(const command of commands){
    const [a,b,c,d,x,y]=compose(local,command.transform)
    if(command.kind==='polygon'){
      for(const p of command.points){
        const u=x+a*p.x+c*p.y,v=y+b*p.x+d*p.y
        l=Math.min(l,u);t=Math.min(t,v);r=Math.max(r,u);bottom=Math.max(bottom,v)
      }
    }else{
      const origin=command.kind==='image'?command.offset:undefined
      const size=command.kind==='image'?command.size??command.texture:command.size
      const w='width' in size?size.width:size.x,h='height' in size?size.height:size.y
      const u=x+a*(origin?.x??0)+c*(origin?.y??0),v=y+b*(origin?.x??0)+d*(origin?.y??0)
      l=Math.min(l,u+Math.min(0,a*w)+Math.min(0,c*h))
      t=Math.min(t,v+Math.min(0,b*w)+Math.min(0,d*h))
      r=Math.max(r,u+Math.max(0,a*w)+Math.max(0,c*h))
      bottom=Math.max(bottom,v+Math.max(0,b*w)+Math.max(0,d*h))
    }
  }
  return l===Infinity?[0,0,0,0]:[l,t,r-l,bottom-t]
}

export function screenBounds(rect:Rect2,m:Affine,commands:DrawCommand[]):Bounds{
  // RendererCanvasCull starts with Rect2() for an empty item, including its origin.
  const [x,y,w,h]=(typeof GDMINI_CUSTOM_DRAW==='undefined'||GDMINI_CUSTOM_DRAW)&&commands.length&&determinant(m)?
    drawingBounds(m,commands):[0,0,0,0]
  const use=rect.size.x||rect.size.y
  const l=use?Math.min(x,rect.position.x):x,r=use?Math.max(x+w,rect.position.x+rect.size.x):x+w
  const t=use?Math.min(y,rect.position.y):y,bottom=use?Math.max(y+h,rect.position.y+rect.size.y):y+h
  const [a,b,c,d,u,v]=m
  return [u+Math.min(a*l,a*r)+Math.min(c*t,c*bottom),v+Math.min(b*l,b*r)+Math.min(d*t,d*bottom),
    Math.abs(a*(r-l))+Math.abs(c*(bottom-t)),Math.abs(b*(r-l))+Math.abs(d*(bottom-t))]
}

export class ScreenPass {
  readonly hits:Hits=new Map()
  emptyClip([x,y,w,h]:Bounds,size:Vector2){
    return Math.min(x+w,size.x)-Math.max(0,x)<.5||Math.min(y+h,size.y)-Math.max(0,y)<.5
  }
  visit(node:VisibleOnScreenNotifier2D,[x,y,w,h]:Bounds,size:Vector2){
    if(x+w>=0&&y+h>=0&&x<=size.x&&y<=size.y)this.hits.set(node,node[generation])
  }
}

// Only rendered SubViewport passes contribute. Build an event queue before
// dispatch so a callback cannot invalidate the canvas traversal or its siblings.
export class ScreenFrame {
  readonly #passes=new Map<readonly DrawCommand[],Hits>()
  bind(commands:FrameCommands,pass:ScreenPass){this.#passes.set(commands,pass.hits)}
  finish(tree:SceneTree,commands:FrameCommands){
    const visible=active.get(tree)??new Map<VisibleOnScreenNotifier2D,number>()
    const current:Hits=new Map()
    const merge=(items:readonly DrawCommand[])=>{
      this.#passes.get(items)?.forEach((id,node)=>{
        if(node[generation]===id&&node.is_inside_tree()&&node.get_tree()===tree)current.set(node,id)
      })
    }
    commands.passes?.forEach(pass=>merge(pass.items))
    merge(commands)
    active.set(tree,visible)
    const changes:[VisibleOnScreenNotifier2D,number,boolean][]=[]
    for(const [node,id] of visible)if(!current.has(node)){
      visible.delete(node)
      changes.push([node,id,false])
    }
    for(const [node,id] of current)if(!visible.has(node)){
      visible.set(node,id)
      changes.push([node,id,true])
    }
    // Godot adds each new hit to the front of its persistent visibility list.
    for(let i=changes.length-1;i>=0;i--){
      const [node,id,enabled]=changes[i]
      if(node[generation]===id)node[transition](enabled)
    }
  }
}

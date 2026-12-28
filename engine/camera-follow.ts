import {Node2D} from './canvas.js'
import {Vector2} from './value.js'

const f=Math.fround
export const dragChanged=/* @__PURE__ */Symbol('dragChanged')
export const followTarget=/* @__PURE__ */Symbol('followTarget')
export const alignedTarget=/* @__PURE__ */Symbol('alignedTarget')

function aligned(position:number,half:number,offset:number,near:number,far:number){
  // Explicit offsets are fractions of the unzoomed half-screen. The sign
  // selects which margin to use even when dragging is disabled on this axis.
  return f(position+f(f(half*(offset<0?far:near))*offset))
}
function follow(last:number,position:number,extent:number,near:number,far:number){
  const max=f(position+f(extent*near)),min=f(position-f(extent*far))
  return Math.max(min,Math.min(last,max))
}

export class CameraFollow extends Node2D {
  drag_horizontal_enabled=false
  drag_vertical_enabled=false
  #x=0
  #y=0
  #alignX=false
  #alignY=false
  readonly #margins=new Float32Array([.2,.2,.2,.2])
  declare [dragChanged]?:()=>void
  get drag_left_margin(){return this.#margins[0]}
  set drag_left_margin(v:number){this.#margins[0]=v}
  get drag_top_margin(){return this.#margins[1]}
  set drag_top_margin(v:number){this.#margins[1]=v}
  get drag_right_margin(){return this.#margins[2]}
  set drag_right_margin(v:number){this.#margins[2]=v}
  get drag_bottom_margin(){return this.#margins[3]}
  set drag_bottom_margin(v:number){this.#margins[3]=v}
  get drag_horizontal_offset(){return this.#x}
  set drag_horizontal_offset(value:number){
    const x=f(value)
    if(x===this.#x)return
    this.#x=x
    this.#alignX=true
    this[dragChanged]?.()
  }
  get drag_vertical_offset(){return this.#y}
  set drag_vertical_offset(value:number){
    const y=f(value)
    if(y===this.#y)return
    this.#y=y
    this.#alignY=true
    this[dragChanged]?.()
  }
  set_drag_margin(side:number,value:number){
    if(!Number.isInteger(side)||side<0||side>3)throw RangeError('Invalid camera drag side')
    this.#margins[side]=value
  }
  get_drag_margin(side:number){
    const v=this.#margins[side]
    if(v===undefined)throw RangeError('Invalid camera drag side')
    return v
  }
  set_drag_horizontal_enabled(enabled:boolean){this.drag_horizontal_enabled=enabled}
  is_drag_horizontal_enabled(){return this.drag_horizontal_enabled}
  set_drag_vertical_enabled(enabled:boolean){this.drag_vertical_enabled=enabled}
  is_drag_vertical_enabled(){return this.drag_vertical_enabled}
  set_drag_horizontal_offset(v:number){this.drag_horizontal_offset=v}
  get_drag_horizontal_offset(){return this.drag_horizontal_offset}
  set_drag_vertical_offset(v:number){this.drag_vertical_offset=v}
  get_drag_vertical_offset(){return this.drag_vertical_offset}
  [alignedTarget](position:Vector2,size:Vector2){
    const m=this.#margins
    // In 4.8 align() seeds Y with the opposite vertical margin from the
    // regular offset setter, then lets the normal drag limits clamp it.
    return new Vector2(aligned(position.x,size.x*.5,this.#x,m[0],m[2]),
      aligned(position.y,size.y*.5,this.#y,m[3],m[1]))
  }
  [followTarget](last:Vector2,position:Vector2,size:Vector2,scale:Vector2){
    const m=this.#margins,w=size.x*.5,h=size.y*.5
    const x=this.drag_horizontal_enabled&&!this.#alignX?
      follow(last.x,position.x,f(w*scale.x),m[0],m[2]):aligned(position.x,w,this.#x,m[0],m[2])
    const y=this.drag_vertical_enabled&&!this.#alignY?
      follow(last.y,position.y,f(h*scale.y),m[1],m[3]):aligned(position.y,h,this.#y,m[1],m[3])
    this.#alignX=this.#alignY=false
    return new Vector2(x,y)
  }
}

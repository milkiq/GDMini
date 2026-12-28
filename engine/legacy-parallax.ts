import {Transform2D} from './affine.js'
import {Node2D} from './canvas.js'
import {CanvasLayer} from './layer.js'
import {parallaxSource} from './parallax-repeat.js'
import {trackParallax} from './parallax-scroll.js'
import type {Affine} from './ports.js'
import {childrenOf,entered,leaving,nodeViewport} from './tree.js'
import {Vector2} from './value.js'

const f=Math.fround
const apply=/* @__PURE__ */Symbol('parallaxApply')
const refresh=/* @__PURE__ */Symbol('parallaxRefresh')

function product(a:Vector2,b:Vector2){return new Vector2(a.x*b.x,a.y*b.y)}
function limit(value:number,size:number,begin:number,end:number){
  if(begin<end){
    if(-value<begin)return -begin
    if(f(size-value)>end)return size-end
  }
  return value
}
function wrap(value:number,mirror:number,zoom:number){
  if(!mirror)return value
  const period=f(mirror*zoom)
  return value-f(period*Math.ceil(f(value/period)))
}

export class ParallaxBackground extends CanvasLayer {
  #offset=new Vector2()
  #base=new Vector2()
  #factor=new Vector2(1,1)
  #begin=new Vector2()
  #end=new Vector2()
  #pivot=new Vector2()
  #zoom=1
  #final=new Vector2()
  scroll_ignore_camera_zoom=false
  constructor(){super();this.layer=-100}
  readonly #camera=(_screen:Vector2,matrix?:Affine,centered?:boolean)=>{
    const view=nodeViewport(this)
    if(!view||!matrix)return
    const scale=Transform2D.fromAffine(matrix).get_scale()
    this.#pivot=centered?view.size.times(.5):new Vector2()
    this.#zoom=f(.5*(scale.x+scale.y))
    this.scroll_offset=new Vector2(matrix[4],matrix[5])
  }
  override [entered](){
    super[entered]()
    const view=nodeViewport(this)
    if(view)trackParallax(view,this.#camera,true)
  }
  override [leaving](){
    const view=nodeViewport(this)
    if(view)trackParallax(view,this.#camera,false)
    super[leaving]()
  }
  #update(){
    if(!this.is_inside_tree())return
    const view=nodeViewport(this)
    if(!view)return
    const raw=this.#base.plus(product(this.#offset,this.#factor))
    const {size}=view,a=this.#begin,b=this.#end
    this.#final=new Vector2(limit(raw.x,size.x,a.x,b.x),limit(raw.y,size.y,a.y,b.y))
    let offset=this.#final,zoom=this.#zoom
    if(this.scroll_ignore_camera_zoom){
      const shifted=offset.plus(this.#pivot.times(zoom-1))
      offset=new Vector2(shifted.x/zoom,shifted.y/zoom)
      zoom=1
    }
    for(const child of childrenOf(this))if(child instanceof ParallaxLayer)child[apply](offset,zoom)
  }
  // Layer setters read the stored scroll and zoom directly, even when the
  // background ignores zoom during its own camera notifications.
  [refresh](child:ParallaxLayer){child[apply](this.#final,this.#zoom)}
  get scroll_offset(){return this.#offset}
  set scroll_offset(v:Vector2){this.#offset=v;this.#update()}
  get scroll_base_offset(){return this.#base}
  set scroll_base_offset(v:Vector2){this.#base=v;this.#update()}
  get scroll_base_scale(){return this.#factor}
  set scroll_base_scale(v:Vector2){this.#factor=v;this.#update()}
  get scroll_limit_begin(){return this.#begin}
  set scroll_limit_begin(v:Vector2){this.#begin=v;this.#update()}
  get scroll_limit_end(){return this.#end}
  set scroll_limit_end(v:Vector2){this.#end=v;this.#update()}
  get_scroll_offset(){return this.#offset}
  set_scroll_offset(v:Vector2){this.scroll_offset=v}
  get_scroll_base_offset(){return this.#base}
  set_scroll_base_offset(v:Vector2){this.scroll_base_offset=v}
  get_scroll_base_scale(){return this.#factor}
  set_scroll_base_scale(v:Vector2){this.scroll_base_scale=v}
  get_limit_begin(){return this.#begin}
  set_limit_begin(v:Vector2){this.scroll_limit_begin=v}
  get_limit_end(){return this.#end}
  set_limit_end(v:Vector2){this.scroll_limit_end=v}
  is_ignore_camera_zoom(){return this.scroll_ignore_camera_zoom}
  set_ignore_camera_zoom(v:boolean){this.scroll_ignore_camera_zoom=v}
}

export class ParallaxLayer extends Node2D {
  #origin=new Vector2()
  #scale=new Vector2(1,1)
  #motion=new Vector2(1,1)
  #offset=new Vector2()
  #mirror=new Vector2()
  override [entered](){
    super[entered]()
    this.#origin=this.position
    this.#scale=this.scale
  }
  override [leaving](){
    this.position=this.#origin
    this.scale=this.#scale
    super[leaving]()
  }
  get [parallaxSource](){
    // The native mirror interval includes the scale saved on entry. The
    // renderer then applies the current source basis to each copy.
    const size=this.get_parent() instanceof ParallaxBackground?product(this.#mirror,this.#scale):new Vector2()
    return {repeat_size:size,repeat_times:1}
  }
  [apply](offset:Vector2,zoom:number){
    if(!this.is_inside_tree())return
    const next=product(offset,this.#motion).plus(this.#offset.times(zoom)).plus(this.#origin.times(zoom))
    this.position=new Vector2(wrap(next.x,this.#mirror.x,zoom),wrap(next.y,this.#mirror.y,zoom))
    this.scale=this.#scale.times(zoom)
  }
  #update(){
    const parent=this.get_parent()
    if(parent instanceof ParallaxBackground)parent[refresh](this)
  }
  get motion_scale(){return this.#motion}
  set motion_scale(v:Vector2){this.#motion=v;this.#update()}
  get motion_offset(){return this.#offset}
  set motion_offset(v:Vector2){this.#offset=v;this.#update()}
  get motion_mirroring(){return this.#mirror}
  set motion_mirroring(v:Vector2){this.#mirror=new Vector2(Math.max(0,v.x),Math.max(0,v.y))}
  get_motion_scale(){return this.#motion}
  set_motion_scale(v:Vector2){this.motion_scale=v}
  get_motion_offset(){return this.#offset}
  set_motion_offset(v:Vector2){this.motion_offset=v}
  get_mirroring(){return this.#mirror}
  set_mirroring(v:Vector2){this.motion_mirroring=v}
}

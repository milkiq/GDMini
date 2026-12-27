import {Node2D} from './canvas.js'
import type {Curve2D} from './curve.js'
import {childrenOf,entered,leaving} from './tree.js'
import {Vector2} from './value.js'

const refresh=Symbol('refreshPath')
const f=Math.fround

export class Path2D extends Node2D {
  #curve:Curve2D|null=null
  #update=()=>{
    for(const child of childrenOf(this)){
      if(refresh in child)(child as PathFollow2D)[refresh]()
    }
  }
  override [entered](){
    super[entered]()
    this.#curve?.changed.connect(this.#update)
  }
  override [leaving](){
    this.#curve?.changed.disconnect(this.#update)
    super[leaving]()
  }
  get curve(){return this.#curve}
  set curve(value:Curve2D|null){
    if(this.#curve===value)return
    const mounted=this.is_inside_tree()
    if(mounted)this.#curve?.changed.disconnect(this.#update)
    this.#curve=value
    if(mounted){
      value?.changed.connect(this.#update)
      this.#update()
    }
  }
  get_curve(){return this.curve}
  set_curve(curve:Curve2D|null){this.curve=curve}
}

export class PathFollow2D extends Node2D {
  #path?:Path2D
  #progress=0
  #h=0
  #v=0
  #rotates=true
  cubic_interp=true
  loop=true
  override [entered](){
    super[entered]()
    const parent=this.get_parent()
    if(parent instanceof Path2D){this.#path=parent;this[refresh]()}
  }
  override [leaving](){this.#path=undefined;super[leaving]()}
  [refresh](){
    const curve=this.#path?.curve
    if(!curve?.get_baked_length())return
    const offset=new Vector2(this.#h,this.#v)
    if(this.#rotates){
      const frame=curve.sample_baked_with_rotation(this.#progress,this.cubic_interp)
      this.rotation=frame.get_rotation()
      this.position=frame.times(offset)
    }else this.position=curve.sample_baked(this.#progress,this.cubic_interp).plus(offset)
  }
  get progress(){return this.#progress}
  set progress(value:number){
    if(!Number.isFinite(value))throw RangeError('Expected finite PathFollow2D progress')
    let distance=f(value)
    const length=this.#path?.curve?.get_baked_length()
    if(length!==undefined){
      if(length&&this.loop){
        const rest=distance%length
        distance=rest<0?f(rest+length):rest
        if(Math.abs(distance)<1e-5&&Math.abs(value)>1e-5)distance=length
      }else distance=Math.max(0,Math.min(distance,length))
    }
    this.#progress=distance
    this[refresh]()
  }
  get progress_ratio(){
    const length=this.#path?.curve?.get_baked_length()
    return length?f(this.#progress/length):0
  }
  set progress_ratio(value:number){
    const curve=this.#path?.curve
    if(curve)this.progress=f(value)*curve.get_baked_length()
  }
  get h_offset(){return this.#h}
  set h_offset(v:number){this.#h=f(v);this[refresh]()}
  get v_offset(){return this.#v}
  set v_offset(v:number){this.#v=f(v);this[refresh]()}
  get rotates(){return this.#rotates}
  set rotates(v:boolean){this.#rotates=v;this[refresh]()}
  set_progress(v:number){this.progress=v}
  get_progress(){return this.progress}
  set_progress_ratio(v:number){this.progress_ratio=v}
  get_progress_ratio(){return this.progress_ratio}
  set_h_offset(v:number){this.h_offset=v}
  get_h_offset(){return this.h_offset}
  set_v_offset(v:number){this.v_offset=v}
  get_v_offset(){return this.v_offset}
  set_rotates(v:boolean){this.rotates=v}
  is_rotating(){return this.rotates}
  set_cubic_interpolation(v:boolean){this.cubic_interp=v}
  get_cubic_interpolation(){return this.cubic_interp}
  set_loop(v:boolean){this.loop=v}
  has_loop(){return this.loop}
}

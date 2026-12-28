import {Node2D} from './canvas.js'
import {entered,internalActive,internalStep,leaving,nodeViewport} from './tree.js'
import {Vector2} from './value.js'
import {trackParallax} from './parallax-scroll.js'
import {parallaxSource} from './parallax-repeat.js'

const f=Math.fround
function wrap(v:number,period:number){
  if(!period)return v
  const m=f(v%period)
  return m===0?0:(m<0)!==(period<0)?f(m+period):m
}
function origin(screen:number,size:number,begin:number,end:number,scale:number,offset:number,
                repeat:number,zoom:number,follow:boolean){
  const max=f(end-size)
  const limited=begin<=max?Math.min(max,Math.max(begin,screen)):screen
  const scroll=f(limited*scale)
  const x=repeat?f(screen-wrap(f(scroll-offset),f(repeat*zoom))):f(f(screen+offset)-scroll)
  return follow?x:f(x-screen)
}

export class Parallax2D extends Node2D {
  scroll_scale=new Vector2(1,1)
  limit_begin=new Vector2(-10000000,-10000000)
  limit_end=new Vector2(10000000,10000000)
  follow_viewport=true
  ignore_camera_scroll=false
  #screen=new Vector2()
  #scroll=new Vector2()
  #repeat=new Vector2()
  #auto=new Vector2()
  #times=1
  readonly #camera=(screen:Vector2)=>{if(!this.ignore_camera_scroll)this.screen_offset=screen}
  constructor(){super();this.physics_interpolation_mode=2}
  get [parallaxSource](){return this}
  override [entered](){
    super[entered]()
    const view=nodeViewport(this)
    if(view)trackParallax(view,this.#camera,true)
    this.#update()
  }
  override [leaving](){
    const view=nodeViewport(this)
    if(view)trackParallax(view,this.#camera,false)
    super[leaving]()
  }
  override [internalActive](physics:boolean){
    return !physics&&!!(this.#repeat.x||this.#repeat.y)&&!!(this.#auto.x||this.#auto.y)
  }
  override [internalStep](_physics:boolean,delta:number){
    const offset=this.#scroll.plus(this.#auto.times(delta))
    this.#scroll=new Vector2(wrap(offset.x,this.#repeat.x),wrap(offset.y,this.#repeat.y))
    this.#update()
  }
  #update(){
    if(!this.is_inside_tree())return
    const view=nodeViewport(this)
    if(!view)return
    const {x:w,y:h}=view.size,l=this.limit_begin,r=this.limit_end,k=this.scroll_scale,s=this.scale
    this.position=new Vector2(
      origin(this.#screen.x,w,l.x,r.x,k.x,this.#scroll.x,this.#repeat.x,s.x,this.follow_viewport),
      origin(this.#screen.y,h,l.y,r.y,k.y,this.#scroll.y,this.#repeat.y,s.y,this.follow_viewport))
  }
  get repeat_size(){return this.#repeat}
  set repeat_size(v:Vector2){
    if(v.equals(this.#repeat))return
    this.#repeat=new Vector2(Math.max(0,v.x),Math.max(0,v.y))
    this.#update()
  }
  get repeat_times(){return this.#times}
  set repeat_times(v:number){this.#times=Math.max(1,v|0)}
  get scroll_offset(){return this.#scroll}
  set scroll_offset(v:Vector2){if(!v.equals(this.#scroll)){this.#scroll=v;this.#update()}}
  get screen_offset(){return this.#screen}
  set screen_offset(v:Vector2){if(!v.equals(this.#screen)){this.#screen=v;this.#update()}}
  get autoscroll(){return this.#auto}
  set autoscroll(v:Vector2){if(!v.equals(this.#auto)){this.#auto=v;this.#update()}}
  set_scroll_scale(v:Vector2){this.scroll_scale=v}
  get_scroll_scale(){return this.scroll_scale}
  set_scroll_offset(v:Vector2){this.scroll_offset=v}
  get_scroll_offset(){return this.scroll_offset}
  set_screen_offset(v:Vector2){this.screen_offset=v}
  get_screen_offset(){return this.screen_offset}
  set_repeat_size(v:Vector2){this.repeat_size=v}
  get_repeat_size(){return this.repeat_size}
  set_repeat_times(v:number){this.repeat_times=v}
  get_repeat_times(){return this.repeat_times}
  set_limit_begin(v:Vector2){this.limit_begin=v}
  get_limit_begin(){return this.limit_begin}
  set_limit_end(v:Vector2){this.limit_end=v}
  get_limit_end(){return this.limit_end}
  set_follow_viewport(v:boolean){this.follow_viewport=v}
  get_follow_viewport(){return this.follow_viewport}
  set_ignore_camera_scroll(v:boolean){this.ignore_camera_scroll=v}
  is_ignore_camera_scroll(){return this.ignore_camera_scroll}
  set_autoscroll(v:Vector2){this.autoscroll=v}
  get_autoscroll(){return this.autoscroll}
}

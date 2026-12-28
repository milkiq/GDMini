import {Resource} from './resource.js'
import {Color,Vector2,type Rect2} from './value.js'
import type {Texture} from './ports.js'
import type {NinePatch} from './ui-nine-patch.js'

export type Quad=readonly [number,number,number,number]
export type FlatBox={
  margins:Quad
  patch?:NinePatch&{texture:Texture}
  line?:{vertical:boolean;thickness:number;begin:number;end:number}
  color?:Quad
  radius?:number
  smooth?:boolean
  detail?:number
  border?:number
  widths?:Quad
  corners?:Quad
  expand?:Quad
  edge?:Quad
}
export type Values=[number,number,number,number]
export const all=(n:number):Values=>[n,n,n,n]
export const rgba=(v:Color):Quad=>[v.r,v.g,v.b,v.a]
export const side=(i:number)=>{if(!Number.isInteger(i)||i<0||i>3)throw RangeError('Expected a side or corner from 0 to 3');return i}
export const content=/* @__PURE__ */Symbol('style content')
export const margin=/* @__PURE__ */Symbol('default margin')
export const paint=/* @__PURE__ */Symbol('style paint')

export abstract class StyleBox extends Resource {
  readonly [content]:Values
  constructor(path='',spec:{content?:Quad}={}){
    super(path)
    this[content]=[...spec.content??all(-1)]
  }
  get content_margin_left(){return this[content][0]}
  set content_margin_left(v:number){this.set_content_margin(0,v)}
  get content_margin_top(){return this[content][1]}
  set content_margin_top(v:number){this.set_content_margin(1,v)}
  get content_margin_right(){return this[content][2]}
  set content_margin_right(v:number){this.set_content_margin(2,v)}
  get content_margin_bottom(){return this[content][3]}
  set content_margin_bottom(v:number){this.set_content_margin(3,v)}
  set_content_margin(i:number,v:number){this[content][side(i)]=Math.fround(v);this.emit_changed()}
  get_content_margin(i:number){return this[content][side(i)]}
  set_content_margin_all(v:number){this[content].fill(Math.fround(v));this.emit_changed()}
  [margin](_i:number){return 0}
  get_margin(i:number){const m=this.get_content_margin(i);return m<0?this[margin](i):m}
  get_minimum_size(){return new Vector2(Math.max(0,this.get_margin(0)+this.get_margin(2)),Math.max(0,this.get_margin(1)+this.get_margin(3)))}
  get_offset(){return new Vector2(this.get_margin(0),this.get_margin(1))}
  test_mask(_point:Vector2,_rect:Rect2){return true}
  [paint]():FlatBox{return {margins:[this.get_margin(0),this.get_margin(1),this.get_margin(2),this.get_margin(3)]}}
}

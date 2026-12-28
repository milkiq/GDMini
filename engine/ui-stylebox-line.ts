import {StyleBox,content,margin,paint,rgba,type FlatBox,type Quad} from './ui-stylebox-base.js'
import {Color} from './value.js'

type LineSpec={content?:Quad;color?:Quad;vertical?:boolean;thickness?:number;begin?:number;end?:number}
export class StyleBoxLine extends StyleBox {
  #color:Color
  #vertical:boolean
  #thickness:number
  #begin:number
  #end:number
  constructor(path='',spec:LineSpec={}){
    super(path,spec)
    this.#color=new Color(...spec.color??[0,0,0,1])
    this.#vertical=spec.vertical??false
    this.#thickness=spec.thickness??1
    this.#begin=Math.fround(spec.begin??1)
    this.#end=Math.fround(spec.end??1)
  }
  get color(){return this.#color}
  set color(v:Color){this.#color=v;this.emit_changed()}
  get vertical(){return this.#vertical}
  set vertical(v:boolean){this.#vertical=v;this.emit_changed()}
  get thickness(){return this.#thickness}
  set thickness(v:number){this.#thickness=v|0;this.emit_changed()}
  get grow_begin(){return this.#begin}
  set grow_begin(v:number){this.#begin=Math.fround(v);this.emit_changed()}
  get grow_end(){return this.#end}
  set grow_end(v:number){this.#end=Math.fround(v);this.emit_changed()}
  set_color(v:Color){this.color=v}
  get_color(){return this.color}
  set_vertical(v:boolean){this.vertical=v}
  is_vertical(){return this.vertical}
  set_thickness(v:number){this.thickness=v}
  get_thickness(){return this.thickness}
  set_grow_begin(v:number){this.grow_begin=v}
  get_grow_begin(){return this.grow_begin}
  set_grow_end(v:number){this.grow_end=v}
  get_grow_end(){return this.grow_end}
  override [margin](i:number){return i%2===(this.#vertical?0:1)?this.#thickness/2:0}
  #line(){return {vertical:this.#vertical,thickness:this.#thickness,begin:this.#begin,end:this.#end}}
  override [paint]():FlatBox{return {...super[paint](),color:rgba(this.#color),line:this.#line()}}
  override duplicate(_deep=false){
    return new StyleBoxLine('',{content:this[content],color:rgba(this.#color),...this.#line()})
  }
}

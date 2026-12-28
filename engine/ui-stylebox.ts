import {Resource} from './resource.js'
import {watchDispose,type GDObject} from './object.js'
import {Color,Vector2,type Rect2} from './value.js'
import type {ThemeHost} from './ui-theme.js'

type Quad=readonly [number,number,number,number]
export type FlatBox={
  margins:Quad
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
type Values=[number,number,number,number]
type StyleSpec={
  content?:Quad;fill?:Quad;edge?:Quad;widths?:Quad;corners?:Quad;expand?:Quad
  center?:boolean;detail?:number;smooth?:boolean
}
const all=(n:number):Values=>[n,n,n,n]
const rgba=(v:Color):Quad=>[v.r,v.g,v.b,v.a]
const uniform=(v:Quad)=>v.every(n=>n===v[0])
const side=(i:number)=>{if(!Number.isInteger(i)||i<0||i>3)throw RangeError('Expected a side or corner from 0 to 3');return i}
const content=/* @__PURE__ */Symbol('style content')
const margin=/* @__PURE__ */Symbol('default margin')
export const paint=/* @__PURE__ */Symbol('style paint')

export abstract class StyleBox extends Resource {
  readonly [content]:Values
  constructor(path='',spec:StyleSpec={}){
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
  get_minimum_size(){return new Vector2(this.get_margin(0)+this.get_margin(2),this.get_margin(1)+this.get_margin(3))}
  get_offset(){return new Vector2(this.get_margin(0),this.get_margin(1))}
  test_mask(_point:Vector2,_rect:Rect2){return true}
  [paint]():FlatBox{return {margins:[this.get_margin(0),this.get_margin(1),this.get_margin(2),this.get_margin(3)]}}
}

export class StyleBoxEmpty extends StyleBox {
  override duplicate(_deep=false){return new StyleBoxEmpty('',{content:this[content]})}
}

export class StyleBoxFlat extends StyleBox {
  #bg:Color
  #border:Color
  #widths:Values
  #corners:Values
  #expand:Values
  #center:boolean
  #smooth:boolean
  #detail:number
  constructor(path='',spec:StyleSpec={}){
    super(path,spec)
    this.#bg=new Color(...spec.fill??[.6,.6,.6,1])
    this.#border=new Color(...spec.edge??[.8,.8,.8,1])
    this.#widths=[...spec.widths??all(0)]
    this.#corners=[...spec.corners??all(0)]
    this.#expand=[...spec.expand??all(0)]
    this.#center=spec.center??true
    this.#smooth=spec.smooth??true
    this.#detail=spec.detail??8
  }
  override duplicate(_deep=false){
    return new StyleBoxFlat('',{content:this[content],fill:rgba(this.#bg),edge:rgba(this.#border),
      center:this.#center,smooth:this.#smooth,detail:this.#detail,widths:this.#widths,corners:this.#corners,expand:this.#expand})
  }
  override [margin](i:number){return this.#widths[i]}
  override [paint]():FlatBox{
    const shape=super[paint]()
    if(this.#center)shape.color=rgba(this.#bg)
    if(this.#widths.some(n=>n>0)){
      shape.edge=rgba(this.#border)
      if(uniform(this.#widths))shape.border=Math.max(0,this.#widths[0])
      else shape.widths=[...this.#widths]
    }
    if(uniform(this.#corners))shape.radius=Math.max(0,this.#corners[0])
    else shape.corners=[...this.#corners]
    if(this.#expand.some(n=>n!==0))shape.expand=[...this.#expand]
    shape.detail=this.#detail
    shape.smooth=this.#smooth
    return shape
  }
  get bg_color(){return this.#bg}
  set bg_color(c:Color){this.#bg=c;this.emit_changed()}
  set_bg_color(c:Color){this.bg_color=c}
  get_bg_color(){return this.bg_color}
  get border_color(){return this.#border}
  set border_color(c:Color){this.#border=c;this.emit_changed()}
  set_border_color(c:Color){this.border_color=c}
  get_border_color(){return this.border_color}
  get draw_center(){return this.#center}
  set draw_center(v:boolean){this.#center=v;this.emit_changed()}
  set_draw_center(v:boolean){this.draw_center=v}
  is_draw_center_enabled(){return this.draw_center}
  get anti_aliasing(){return this.#smooth}
  set anti_aliasing(v:boolean){this.#smooth=v;this.emit_changed()}
  set_anti_aliased(v:boolean){this.anti_aliasing=v}
  is_anti_aliased(){return this.anti_aliasing}
  get corner_detail(){return this.#detail}
  set corner_detail(v:number){this.#detail=Math.max(1,Math.min(20,Math.trunc(v)));this.emit_changed()}
  set_corner_detail(v:number){this.corner_detail=v}
  get_corner_detail(){return this.corner_detail}
  get border_width_left(){return this.#widths[0]}
  set border_width_left(v:number){this.set_border_width(0,v)}
  get border_width_top(){return this.#widths[1]}
  set border_width_top(v:number){this.set_border_width(1,v)}
  get border_width_right(){return this.#widths[2]}
  set border_width_right(v:number){this.set_border_width(2,v)}
  get border_width_bottom(){return this.#widths[3]}
  set border_width_bottom(v:number){this.set_border_width(3,v)}
  set_border_width(i:number,v:number){this.#widths[side(i)]=Math.trunc(v);this.emit_changed()}
  get_border_width(i:number){return this.#widths[side(i)]}
  set_border_width_all(v:number){this.#widths.fill(Math.trunc(v));this.emit_changed()}
  get_border_width_min(){return Math.min(...this.#widths)}
  get corner_radius_top_left(){return this.#corners[0]}
  set corner_radius_top_left(v:number){this.set_corner_radius(0,v)}
  get corner_radius_top_right(){return this.#corners[1]}
  set corner_radius_top_right(v:number){this.set_corner_radius(1,v)}
  get corner_radius_bottom_right(){return this.#corners[2]}
  set corner_radius_bottom_right(v:number){this.set_corner_radius(2,v)}
  get corner_radius_bottom_left(){return this.#corners[3]}
  set corner_radius_bottom_left(v:number){this.set_corner_radius(3,v)}
  set_corner_radius(i:number,v:number){this.#corners[side(i)]=Math.trunc(v);this.emit_changed()}
  get_corner_radius(i:number){return this.#corners[side(i)]}
  set_corner_radius_all(v:number){this.#corners.fill(Math.trunc(v));this.emit_changed()}
  get expand_margin_left(){return this.#expand[0]}
  set expand_margin_left(v:number){this.set_expand_margin(0,v)}
  get expand_margin_top(){return this.#expand[1]}
  set expand_margin_top(v:number){this.set_expand_margin(1,v)}
  get expand_margin_right(){return this.#expand[2]}
  set expand_margin_right(v:number){this.set_expand_margin(2,v)}
  get expand_margin_bottom(){return this.#expand[3]}
  set expand_margin_bottom(v:number){this.set_expand_margin(3,v)}
  set_expand_margin(i:number,v:number){this.#expand[side(i)]=Math.fround(v);this.emit_changed()}
  get_expand_margin(i:number){return this.#expand[side(i)]}
  set_expand_margin_all(v:number){this.#expand.fill(Math.fround(v));this.emit_changed()}
}

type Binding=[name:string,local:StyleBox|null,inherited:StyleBox|null]
type Slot={local:StyleBox|null;inherited:StyleBox|null;fallback?:StyleBox}

// Only allocate a default resource when a script actually asks for it.
function builtin(kind:string,name:string):StyleBox|undefined{
  const gray=(v:number,a:number):Quad=>[v,v,v,a]
  const flat=(fill:Quad,content:Quad=all(4),radius=3,detail=5,extra:StyleSpec={})=>
    new StyleBoxFlat('',{fill,content,corners:all(radius),detail,...extra})
  const focus=name==='focus'&&['Button','ColorPickerButton','CheckBox','CheckButton','OptionButton','MenuButton','Tree','LineEdit','TextEdit','Label',
    'RichTextLabel','ItemList','ScrollContainer'].includes(kind)
    ||name==='scroll_focus'&&(kind==='HScrollBar'||kind==='VScrollBar')
    ||(kind==='ItemList'||kind==='Tree')&&(name==='cursor'||name==='cursor_unfocused')
  if(focus){
    const scroll=kind==='ScrollContainer'
    return flat(gray(1,.75),all(4),3,5,{center:false,widths:all(2),expand:all(scroll?4:2),edge:scroll?gray(1,.75):undefined})
  }
  if(name==='panel'){
    if(kind==='Panel'||kind==='PanelContainer'||kind==='TabContainer')return flat(gray(.1,.6),all(0))
    if(kind==='ScrollContainer')return new StyleBoxEmpty()
    if(kind==='ItemList')return flat(gray(.1,.6))
    if(kind==='Tree')return flat(gray(.1,.6),[4,4,4,5])
  }
  if(name==='normal'&&(kind==='Label'||kind==='RichTextLabel'))
    return new StyleBoxEmpty('',{content:all(kind==='Label'?-1:0)})
  if(['normal','disabled','hover','pressed','hover_pressed'].includes(name)){
    if(kind==='CheckBox'||kind==='CheckButton')
      return new StyleBoxEmpty('',{content:kind==='CheckBox'?all(4):[6,4,6,4]})
    if(name!=='hover_pressed'&&(kind==='Button'||kind==='ColorPickerButton'||kind==='OptionButton'||kind==='MenuButton')){
      const shade=name==='hover'?.225:name==='pressed'?0:.1
      return flat(gray(shade,name==='disabled'?.3:.6),kind==='OptionButton'?[8,4,8,4]:all(4))
    }
  }
  if((kind==='LineEdit'||kind==='TextEdit')&&(name==='normal'||name==='read_only')){
    const alpha=name==='normal'?.6:.3
    return flat(gray(.1,alpha),all(4),3,5,{edge:gray(0,alpha),widths:[0,0,0,2]})
  }
  if(kind==='ProgressBar'&&(name==='fill'||name==='background'))
    return flat(name==='fill'?gray(1,.4):gray(.1,.3),all(2),6,6)
  if((kind==='TabBar'||kind==='TabContainer')&&['tab_selected','tab_unselected','tab_disabled','tab_hovered'].includes(name)){
    const fill=name==='tab_selected'?gray(.1,.6):name==='tab_unselected'?gray(0,.6):gray(.1,.3)
    return flat(fill,[10,4,10,4],0,1,name==='tab_selected'?
      {edge:gray(1,.75),widths:[0,2,0,0]}:{edge:gray(.175,1),widths:[1,0,1,0]})
  }
  if(kind==='ItemList'){
    if(name==='selected'||name==='selected_focus')return flat(gray(1,.3))
    if(name==='hovered_selected'||name==='hovered_selected_focus')return flat(gray(1,.4))
    if(name==='hovered'||name==='disabled_hovered')return flat(gray(.225,.6))
    if(name==='disabled')return flat(gray(.1,.3))
  }
  if(kind==='HSlider'||kind==='VSlider'){
    if(name==='slider')return flat(gray(.1,.6),all(4),4,6)
    if(name==='grabber_area'||name==='grabber_area_highlight')return flat(gray(1,name==='grabber_area'?.4:.75),all(4),4,6)
  }
  if(kind==='HScrollBar'||kind==='VScrollBar'){
    if(name==='scroll')return flat(gray(.1,.6),kind==='HScrollBar'?[0,4,0,4]:[4,0,4,0],10,6)
    if(['grabber','grabber_highlight','grabber_pressed'].includes(name))
      return flat(gray(name==='grabber_pressed'?.75:1,name==='grabber'?.4:.75),all(4),10,6)
  }
}

export class ThemeBoxes {
  readonly #slots=new Map<string,Slot>()
  readonly #watching=new Map<StyleBox,()=>void>()
  readonly #other=new Map<string,StyleBox>()
  #missing?:StyleBoxFlat
  #themed?:Map<string,StyleBox>
  #lookup?:(kind:string)=>Map<string,StyleBox>
  constructor(private readonly owner:ThemeHost&GDObject,private readonly notify:()=>void){
    watchDispose(owner,()=>this.#disconnect())
  }
  get #kind(){return this.owner.gdmini_ui?.themeType??this.owner.constructor.name}
  get bindings():Binding[]{
    const rows:Binding[]=[]
    for(const [name,{local,inherited}] of this.#slots)if(local||inherited)rows.push([name,local,inherited])
    return rows
  }
  set bindings(rows:Binding[]){
    for(const [name,local,inherited] of rows)this.#slots.set(name,{local,inherited})
    this.#apply()
  }
  inherit(boxes:Map<string,StyleBox>,lookup:(kind:string)=>Map<string,StyleBox>){
    const update=boxes.size||this.#themed?.size
    this.#lookup=lookup
    this.#themed=boxes
    if(!update)return
    for(const name of boxes.keys())if(!this.#slots.has(name))this.#slots.set(name,{local:null,inherited:null})
    this.#apply(true)
  }
  #disconnect(){
    for(const [box,fn] of this.#watching)box.changed.disconnect(fn)
    this.#watching.clear()
  }
  #watch(box:StyleBox){
    if(this.#watching.has(box))return
    const onChange=()=>this.#apply()
    box.changed.connect(onChange)
    this.#watching.set(box,onChange)
  }
  #apply(silent=false){
    const style={...this.owner.gdmini_ui}
    const active=new Set<StyleBox>()
    for(const [name,slot] of this.#slots){
      const inherited=this.#themed?.get(name)
      const box=slot.local??inherited??slot.inherited??slot.fallback
      // Theme owns its own changed connection and notifies all descendants
      // through the deferred theme refresh.
      if(box&&(slot.local||!inherited)){active.add(box);this.#watch(box)}
      // A script can store its own named style without altering a font,
      // scalar or other internal style field with a coincident name.
      if(!/^(panel|normal|hover|pressed|hover_pressed|focus|disabled|read_only|background|fill|separator|slider|grabber(_area)?(_highlight|_pressed)?|scroll(_focus)?|tab_(selected|unselected|disabled|hovered)|cursor(_unfocused)?|selected(_focus)?|hovered(_selected(_focus)?)?|disabled_hovered)$/.test(name))continue
      if(box)style[name]=box[paint]()
      else Reflect.deleteProperty(style,name)
    }
    for(const [box,fn] of this.#watching)if(!active.has(box)){
      box.changed.disconnect(fn)
      this.#watching.delete(box)
    }
    this.owner.gdmini_ui=style
    if(!silent)this.notify()
  }
  hasLocal(name:string){return !!this.#slots.get(name)?.local}
  #placeholder(){
    return this.#missing??=new StyleBoxFlat('',{content:all(4),widths:all(2),fill:[1,.365,.365,1],center:false,detail:1})
  }
  has(name:string,kind=''){
    if((kind&&kind!==this.#kind?this.#lookup?.(kind):this.#themed)?.has(name))return true
    if((!kind||kind===this.#kind)&&this.#slots.has(name)){
      const slot=this.#slots.get(name)!
      if(slot.local||slot.inherited||slot.fallback)return true
    }
    return !!builtin(kind||this.#kind,name)
  }
  read(name:string,kind=''):StyleBox{
    if(kind&&kind!==this.#kind){
      const themed=this.#lookup?.(kind).get(name)
      if(themed)return themed
      const id=kind+':'+name
      if(!this.#other.has(id))this.#other.set(id,builtin(kind,name)??this.#placeholder())
      return this.#other.get(id)!
    }
    const slot=this.#slots.get(name)??{local:null,inherited:null}
    const box=slot.local??this.#themed?.get(name)??slot.inherited??slot.fallback
    if(box)return box
    const value=builtin(this.#kind,name)
    if(!value)return this.#placeholder()
    this.#slots.set(name,{...slot,fallback:value})
    this.#watch(value)
    return value
  }
  write(name:string,local:StyleBox|null){
    if(local!==null&&!(local instanceof StyleBox))throw TypeError('Expected a StyleBox')
    const slot=this.#slots.get(name)
    if(!local&&!slot?.local)return
    this.#slots.set(name,{...slot,inherited:slot?.inherited??null,local})
    this.#apply()
  }
}

import {Control,Signal,displayText,guiFocusLost,guiHovered,guiKey,invalidateMinSize,
  leaving,offsetChanged,translationChanged} from './control.js'
import {drawBox,type FlatBox} from './ui.js'
import {HScrollBar,VScrollBar} from './ui-scroll.js'
import {Color,Rect2,Vector2,Vector2i,markPacked} from './value.js'
import {bounds,compose} from './affine.js'
import {fontLineHeight,hostFont,paintRun,shape,type FontRun,type RGBA,type TextStyle} from './font.js'
import {cropSprite} from './sprite-region.js'
import type {Affine,DrawCommand,InputEventKey,PointerEvent2D,Texture} from './ports.js'

type ListStyle=TextStyle&{
  panel?:FlatBox;focus?:FlatBox;selected?:FlatBox;selected_focus?:FlatBox;hovered?:FlatBox
  hovered_selected?:FlatBox;hovered_selected_focus?:FlatBox;cursor?:FlatBox;cursor_unfocused?:FlatBox
  disabled?:FlatBox;disabled_hovered?:FlatBox;font_disabled_color?:RGBA;font_disabled_hovered_color?:RGBA
  font_selected_color?:RGBA;font_hovered_color?:RGBA;font_hovered_selected_color?:RGBA;guide_color?:RGBA
  h_separation?:number;v_separation?:number;icon_margin?:number;line_separation?:number
  scrollbar_h_separation?:number
}
type Field=[index:number,key:string,value:unknown]
type Item={
  text:string;icon:Texture|null;selectable:boolean;disabled:boolean;selected:boolean;metadata:unknown
  tooltip:string;tooltipEnabled:boolean;bg:Color;fg:Color;tint:Color;region:Rect2;transposed:boolean
}
type Cell={text:string;run:FontRun;image:Texture|null;icon:Vector2;natural:Vector2;rect:Rect2}
type Layout={cells:Cell[];columns:number;width:number;height:number;view:Vector2}
const panel:FlatBox={margins:[4,4,4,4],color:[.1,.1,.1,.6],radius:3,smooth:true}
const normal:RGBA=[.65,.65,.65,1],white:RGBA=[1,1,1,1],hot:RGBA=[.95,.95,.95,1]
const margins=[0,0,0,0] as const
const selected:FlatBox={margins,color:[1,1,1,.3],radius:3,smooth:true}
const hovered:FlatBox={margins,color:[.225,.225,.225,.6],radius:3,smooth:true}
const hoveredSelected:FlatBox={...selected,color:[1,1,1,.4]}
const focus:FlatBox={margins,border:2,edge:[1,1,1,.75],radius:3,smooth:true}
const cursor:FlatBox={...focus,border:1}
const zero=new Vector2(),clear=new Color(0,0,0,0)
function makeItem(text='',icon:Texture|null=null,selectable=true):Item{
  return {text,icon,selectable,disabled:false,selected:false,metadata:null,tooltip:'',tooltipEnabled:true,
    bg:clear,fg:new Color(),tint:new Color(1,1,1),region:new Rect2(),transposed:false}
}
function available(item?:Item){return !!item&&item.selectable&&!item.disabled}
function nonnegative(v:number){
  if(!Number.isSafeInteger(v)||v<0)throw RangeError('Invalid ItemList dimension')
  return v
}
function at(m:Affine,x:number,y:number){return compose(m,[1,0,0,1,x,y])}
function dim(c:Color,disabled:boolean){return disabled?new Color(c.r,c.g,c.b,c.a*.5):c}

export class ItemList extends Control {
  readonly item_selected=new Signal<[number]>(this)
  readonly item_activated=new Signal<[number]>(this)
  readonly multi_selected=new Signal<[number,boolean]>(this)
  readonly item_clicked=new Signal<[number,Vector2,number]>(this)
  readonly empty_clicked=new Signal<[Vector2,number]>(this)
  readonly #items:Item[]=[]
  readonly #h=new HScrollBar()
  readonly #v=new VScrollBar()
  #style:ListStyle
  #layout?:Layout
  #current=-1
  #hover=-1
  #pending=-1
  #anchor=-1
  #search=''
  #lastKey=0
  #touch?:{index:number;start:Vector2;scroll:Vector2;moved:boolean}
  #columns=1
  #same=false
  #fixed=0
  #mode=0
  #icons=1
  #scale=1
  #iconSize=new Vector2i()
  #wrap=true
  #autoW=false
  #autoH=false
  allow_reselect=false
  allow_rmb_select=false
  allow_search=true
  constructor(style:ListStyle={font:hostFont}){
    super()
    this.#style=style
    this.focus_mode=2
    this.clip_contents=true
    this.#h.name='_h_scroll'
    this.#v.name='_v_scroll'
    for(const bar of [this.#v,this.#h]){
      bar.focus_mode=0
      bar.visible=false
      this.add_child(bar,false,2)
    }
    this[guiKey]=e=>this.#key(e)
    this[guiFocusLost]=()=>{this.#pending=this.#anchor=-1;this.#search='';this.#touch=undefined}
  }
  override [leaving](){this.#touch=undefined;this.#pending=-1;super[leaving]()}
  override [translationChanged](){this.#dirty()}
  [offsetChanged](){if(this.#autoH||this.#autoW)this[invalidateMinSize]()}
  #dirty(){
    this.#layout=undefined
    if(this.#autoW||this.#autoH)this[invalidateMinSize]()
  }
  get gdmini_ui(){return this.#style}
  set gdmini_ui(s:ListStyle){this.#style=s;this.#dirty()}
  get gdmini_items(){
    const fields:Field[]=[]
    this.#items.forEach((item,i)=>{
      for(const k of ['text','icon','selectable','disabled'] as const)fields.push([i,k,item[k]])
    })
    return fields
  }
  set gdmini_items(fields:Field[]){
    for(const [i,k,v] of fields){
      const item=this.#items[i]
      if(!item)continue
      if(k==='text')item.text=v as string
      if(k==='icon')item.icon=v as Texture|null
      if(k==='selectable')item.selectable=v as boolean
      if(k==='disabled')item.disabled=v as boolean
    }
    this.#dirty()
  }
  get item_count(){return this.#items.length}
  set item_count(v:number){this.set_item_count(v)}
  set_item_count(v:number){
    nonnegative(v)
    if(v===this.item_count)return
    if(v<this.item_count)this.#items.length=v
    while(v>this.item_count)this.#items.push(makeItem())
    if(this.#current>=v)this.#current=-1
    this.#pending=-1
    this.#dirty()
  }
  get_item_count(){return this.item_count}
  add_item(text:string,icon:Texture|null=null,selectable=true){
    const index=this.#items.push(makeItem(text,icon,selectable))-1
    this.#dirty()
    return index
  }
  add_icon_item(icon:Texture|null,selectable=true){return this.add_item('',icon,selectable)}
  clear(){this.#current=this.#hover=this.#pending=-1;this.item_count=0}
  remove_item(i:number){
    if(!this.#items[i])return
    this.#items.splice(i,1)
    if(i===this.#current)this.#current=-1
    this.#pending=-1
    this.#dirty()
  }
  move_item(i:number,to:number){
    if(!this.#items[i]||!this.#items[to])return
    if(this.#items.findIndex(item=>item.selected)===i)this.#current=to
    this.#items.splice(to,0,this.#items.splice(i,1)[0])
    this.#dirty()
  }
  sort_items_by_text(){
    this.#items.sort((a,b)=>a.text<b.text?-1:a.text>b.text?1:0)
    if(!this.#mode)this.#current=this.#items.findIndex(item=>item.selected)
    this.#dirty()
  }
  #edit(i:number){return this.#items[i<0?this.item_count+i:i]}
  set_item_text(i:number,v:string){const item=this.#edit(i);if(item){item.text=v;this.#dirty()}}
  get_item_text(i:number){return this.#items[i]?.text??''}
  set_item_icon(i:number,v:Texture|null){const item=this.#edit(i);if(item){item.icon=v;this.#dirty()}}
  get_item_icon(i:number){return this.#items[i]?.icon??null}
  set_item_icon_region(i:number,v:Rect2){const item=this.#edit(i);if(item){item.region=v;this.#dirty()}}
  get_item_icon_region(i:number){return this.#items[i]?.region??new Rect2()}
  set_item_icon_transposed(i:number,v:boolean){const item=this.#edit(i);if(item){item.transposed=v;this.#dirty()}}
  is_item_icon_transposed(i:number){return this.#items[i]?.transposed??false}
  set_item_icon_modulate(i:number,v:Color){const item=this.#edit(i);if(item)item.tint=v}
  get_item_icon_modulate(i:number){return this.#items[i]?.tint??new Color()}
  set_item_custom_bg_color(i:number,v:Color){const item=this.#edit(i);if(item)item.bg=v}
  get_item_custom_bg_color(i:number){return this.#items[i]?.bg??clear}
  set_item_custom_fg_color(i:number,v:Color){const item=this.#edit(i);if(item)item.fg=v}
  get_item_custom_fg_color(i:number){return this.#items[i]?.fg??new Color()}
  set_item_metadata(i:number,v:unknown){const item=this.#edit(i);if(item)item.metadata=v}
  get_item_metadata(i:number){return this.#items[i]?.metadata??null}
  set_item_selectable(i:number,v:boolean){const item=this.#edit(i);if(item)item.selectable=v}
  is_item_selectable(i:number){return this.#items[i]?.selectable??false}
  set_item_disabled(i:number,v:boolean){const item=this.#edit(i);if(item)item.disabled=v}
  is_item_disabled(i:number){return this.#items[i]?.disabled??false}
  set_item_tooltip_enabled(i:number,v:boolean){const item=this.#edit(i);if(item)item.tooltipEnabled=v}
  is_item_tooltip_enabled(i:number){return this.#items[i]?.tooltipEnabled??false}
  set_item_tooltip(i:number,v:string){const item=this.#edit(i);if(item)item.tooltip=v}
  get_item_tooltip(i:number){return this.#items[i]?.tooltip??''}
  select(i:number,single=true){
    if(!available(this.#items[i]))return
    if(single||!this.#mode){
      for(const item of this.#items)item.selected=false
      this.#current=i
    }
    this.#items[i].selected=true
  }
  deselect(i:number){
    if(!this.#items[i])return
    this.#items[i].selected=false
    if(!this.#mode)this.#current=-1
  }
  deselect_all(){for(const item of this.#items)item.selected=false;this.#current=-1}
  is_selected(i:number){return this.#items[i]?.selected??false}
  is_anything_selected(){return this.#items.some(item=>item.selected)}
  get_selected_items(){
    const items:number[]=[]
    for(let i=0;i<this.item_count;i++)if(this.#items[i].selected){
      items.push(i)
      if(!this.#mode)break
    }
    return markPacked(items,30)
  }
  get select_mode(){return this.#mode}
  set select_mode(v:number){
    if(![0,1,2].includes(v))throw RangeError('Invalid ItemList mode')
    this.#mode=v
  }
  get icon_mode(){return this.#icons}
  set icon_mode(v:number){
    if(v!==0&&v!==1)throw RangeError('Invalid ItemList icon mode')
    this.#icons=v
    this.#dirty()
  }
  get icon_scale(){return this.#scale}
  set icon_scale(v:number){
    if(!(v>0&&Number.isFinite(v)))throw RangeError('Invalid ItemList icon scale')
    this.#scale=v
    this.#dirty()
  }
  get fixed_icon_size(){return this.#iconSize}
  set fixed_icon_size(v:Vector2i){this.#iconSize=v;this.#dirty()}
  get max_columns(){return this.#columns}
  set max_columns(v:number){this.#columns=nonnegative(v);this.#dirty()}
  get same_column_width(){return this.#same}
  set same_column_width(v:boolean){this.#same=v;this.#dirty()}
  get fixed_column_width(){return this.#fixed}
  set fixed_column_width(v:number){this.#fixed=nonnegative(v);this.#dirty()}
  get wraparound_items(){return this.#wrap}
  set wraparound_items(v:boolean){this.#wrap=v;this.#dirty()}
  get auto_width(){return this.#autoW}
  set auto_width(v:boolean){this.#autoW=v;this.#layout=undefined;this[invalidateMinSize]()}
  get auto_height(){return this.#autoH}
  set auto_height(v:boolean){this.#autoH=v;this.#layout=undefined;this[invalidateMinSize]()}
  set_select_mode(v:number){this.select_mode=v}
  get_select_mode(){return this.select_mode}
  set_icon_mode(v:number){this.icon_mode=v}
  get_icon_mode(){return this.icon_mode}
  set_icon_scale(v:number){this.icon_scale=v}
  get_icon_scale(){return this.icon_scale}
  set_fixed_icon_size(v:Vector2i){this.fixed_icon_size=v}
  get_fixed_icon_size(){return this.fixed_icon_size}
  set_max_columns(v:number){this.max_columns=v}
  get_max_columns(){return this.max_columns}
  set_same_column_width(v:boolean){this.same_column_width=v}
  is_same_column_width(){return this.same_column_width}
  set_fixed_column_width(v:number){this.fixed_column_width=v}
  get_fixed_column_width(){return this.fixed_column_width}
  set_wraparound_items(v:boolean){this.wraparound_items=v}
  has_wraparound_items(){return this.wraparound_items}
  set_auto_width(v:boolean){this.auto_width=v}
  has_auto_width(){return this.auto_width}
  set_auto_height(v:boolean){this.auto_height=v}
  has_auto_height(){return this.auto_height}
  set_allow_rmb_select(v:boolean){this.allow_rmb_select=v}
  get_allow_rmb_select(){return this.allow_rmb_select}
  set_allow_reselect(v:boolean){this.allow_reselect=v}
  get_allow_reselect(){return this.allow_reselect}
  set_allow_search(v:boolean){this.allow_search=v}
  get_allow_search(){return this.allow_search}

  #measure(view:Vector2):Layout{
    const s=this.#style,font=s.font??hostFont,top=!this.#icons
    const [l,,r]=(s.panel??panel).margins
    const gapX=Math.max(0,s.h_separation??4),gapY=Math.max(0,s.v_separation??4)
    const line=fontLineHeight(font,s.font_size)
    let max=0
    const cells=this.#items.map(item=>{
      const text=displayText(this,item.text),run=shape(font,text,s.font_size)
      let image=item.icon,icon=zero,natural=zero
      if(image){
        const {position:p,size:d}=item.region
        if(d.x&&d.y)image=cropSprite(image,p.x,p.y,d.x,d.y,true)
        natural=item.transposed?new Vector2(image.height,image.width):new Vector2(image.width,image.height)
        const box=this.#iconSize
        icon=(box.x>0&&box.y>0?new Vector2(box.x,box.y):natural).times(this.#scale)
      }
      const margin=image&&text?s.icon_margin??4:0
      const w=this.#fixed||(top?Math.max(icon.x,run[0]):icon.x+margin+run[0])
      const h=top?icon.y+margin+(text?line+(s.line_separation??2):0):Math.max(icon.y,text?line:0)
      const rect=new Rect2(zero,new Vector2(w+gapX,h+gapY))
      max=Math.max(max,rect.size.x)
      return {text,run,icon,image,natural,rect}
    })
    // Each row must use the same column count. Reflow on the first overflow,
    // then normalize every cell height against the tallest item in its row.
    let columns=this.#columns||0x7fffffff,space=Math.trunc(view.x-l-r)
    if(this.#wrap&&!this.#autoW){
      let x=0
      for(let i=0;i<cells.length&&columns>1;i++){
        const col=i%columns
        if(!col)x=0
        x+=this.#same?max:cells[i].rect.size.x
        if(x>space){
          columns=Math.max(1,col)
          space-=this.#v.get_minimum_size().x
          i=-1
        }
      }
    }
    let width=0,height=0
    for(let start=0;start<cells.length;start+=columns){
      const end=Math.min(start+columns,cells.length)
      let h=0,x=0
      for(let i=start;i<end;i++)h=Math.max(h,cells[i].rect.size.y)
      for(let i=start;i<end;i++){
        const cell=cells[i],w=this.#same?max:cell.rect.size.x
        cell.rect=new Rect2(new Vector2(x,height),new Vector2(w,h))
        x+=w
      }
      width=Math.max(width,x)
      height+=h
    }
    return {view,cells,columns,width,height}
  }
  get_minimum_size(){
    if(!this.#autoH&&!this.#autoW)return zero
    const view=new Vector2(Math.max(this.custom_minimum_size.x,this.offset_right-this.offset_left),
      Math.max(this.custom_minimum_size.y,this.offset_bottom-this.offset_top))
    const [l,t,r,b]=(this.#style.panel??panel).margins
    const {width,height}=this.#measure(view)
    const extraW=height+t+b>view.y&&!this.#autoH?this.#v.get_minimum_size().x:0
    const extraH=!this.#wrap&&width+l+r>view.x&&!this.#autoW?this.#h.get_minimum_size().y:0
    return new Vector2(this.#autoW?width+l+r+extraW:0,this.#autoH?height+t+b+extraH:0)
  }
  #arrange():Layout{
    const view=this.size
    if(this.#layout?.view.equals(view))return this.#layout
    const layout=this.#layout=this.#measure(view)
    const [l,t,r,b]=(this.#style.panel??panel).margins
    const w=Math.max(0,view.x-l-r),h=Math.max(0,view.y-t-b)
    const v=this.#v,horiz=this.#h
    v.max_value=Math.max(h,layout.height)
    v.page=h
    v.visible=v.max_value>v.page
    horiz.max_value=this.#wrap?0:Math.max(w,layout.width)
    horiz.page=w
    horiz.visible=horiz.max_value>horiz.page
    const sw=v.visible?v.get_minimum_size().x:0,sh=horiz.visible?horiz.get_minimum_size().y:0
    v.position=new Vector2(view.x-r-sw,t)
    v.size=new Vector2(sw,Math.max(0,h-sh))
    horiz.position=new Vector2(l,view.y-b-sh)
    horiz.size=new Vector2(Math.max(0,w-sw),sh)
    return layout
  }
  force_update_list_size(){this.#arrange()}
  get_h_scroll_bar(){this.#arrange();return this.#h}
  get_v_scroll_bar(){this.#arrange();return this.#v}
  #available(){
    const [l,,r]=(this.#style.panel??panel).margins
    return Math.trunc(this.size.x-l-r-(this.#v.visible?this.#v.size.x+(this.#style.scrollbar_h_separation??4):0))
  }
  get_item_rect(i:number,expand=true){
    const {cells,columns}=this.#arrange()
    if(!cells[i])return new Rect2()
    const {position:p,size}=cells[i].rect,[l,t]=(this.#style.panel??panel).margins
    const width=expand&&i%columns===columns-1?this.#available()-p.x:size.x
    return new Rect2(new Vector2(l+p.x,t+p.y),new Vector2(width,size.y))
  }
  get_item_at_position(p:Vector2,exact=false){
    const {cells,columns,view}=this.#arrange(),[l,t]=(this.#style.panel??panel).margins
    const x=p.x-l+this.#h.value,y=p.y-t+this.#v.value
    let closest=-1,best=Infinity
    for(let i=exact?this.#first(cells,y):0;i<cells.length;i++){
      const rect=cells[i].rect,left=rect.position.x,top=rect.position.y
      if(exact&&top>y)break
      const right=i%columns===columns-1?view.x+this.#h.value:left+rect.size.x,bottom=top+rect.size.y
      if(right<left)continue
      if(x>=left&&x<right&&y>=top&&y<bottom)return i
      if(!exact){
        // Rect2.distance_to uses the nearest outside edge. The running
        // distance in Godot's ItemList is truncated to an integer.
        const dx=x<left?left-x:x>=right?x-right:Infinity
        const dy=y<top?top-y:y>=bottom?y-bottom:Infinity
        const dist=Math.min(dx,dy)
        if(dist<best){closest=i;best=Math.trunc(dist)}
      }
    }
    return closest
  }
  #first(cells:Cell[],y:number){
    let lo=0,hi=cells.length
    while(lo<hi){
      const mid=(lo+hi)>>1,{position,size}=cells[mid].rect
      if(position.y+size.y<=y)lo=mid+1
      else hi=mid
    }
    return lo
  }
  ensure_current_is_visible(){
    const cell=this.#arrange().cells[this.#current]
    if(!cell)return
    const {position:p,end}=cell.rect,v=this.#v,h=this.#h
    if(p.y<v.value)v.value=p.y
    else if(end.y>v.value+v.page)v.value=end.y-v.page
    if(p.x<h.value)h.value=p.x
    else if(end.x>h.value+h.page)h.value=end.x-h.page
  }
  center_on_current(vertical=true,horizontal=true){
    const cell=this.#arrange().cells[this.#current]
    if(!cell)return
    const {position:p,size}=cell.rect,v=this.#v,h=this.#h
    if(vertical)v.value+=Math.trunc(p.y+size.y/2)-Math.trunc(v.value+v.page/2)
    if(horizontal)h.value+=Math.trunc(p.x+size.x/2)-Math.trunc(h.value+h.page/2)
  }

  #multi(i:number,selected:boolean){
    if(this.is_selected(i)===selected||!this.#items[i])return
    if(selected&&!available(this.#items[i]))return
    this.#items[i].selected=selected
    this.multi_selected.emit(i,selected)
  }
  #click(p:Vector2,button:number,command=false,shift=false,double=false){
    this.#search=''
    this.#anchor=-1
    const i=this.get_item_at_position(p,true),item=this.#items[i]
    if(!item){this.empty_clicked.emit(p,button);return}
    if(item.disabled)return
    if(button!==1&&!(button===2&&this.allow_rmb_select)){
      this.item_clicked.emit(i,p,button)
      return
    }
    if(this.#mode===1&&item.selected&&command)this.#multi(i,false)
    else if(this.#mode===1&&shift&&this.#current>=0&&this.#current!==i){
      const end=Math.max(this.#current,i)
      for(let j=Math.min(this.#current,i);j<=end;j++)this.#multi(j,true)
    }else{
      if(this.#mode===1&&item.selected&&item.selectable&&!command&&!double&&button===1){
        this.#pending=i
        return
      }
      if(this.#mode===2&&item.selectable){
        this.#current=i
        this.#multi(i,!item.selected)
      }else if(item.selectable&&(!item.selected||this.allow_reselect)){
        this.select(i,!this.#mode||!command)
        if(this.#mode)this.multi_selected.emit(i,true)
        else this.item_selected.emit(i)
      }
      this.item_clicked.emit(i,p,button)
      if(button===1&&double)this.item_activated.emit(i)
      return
    }
    this.item_clicked.emit(i,p,button)
  }
  #release(canceled:boolean){
    const i=this.#pending
    this.#pending=-1
    if(i>=0&&!canceled&&available(this.#items[i])){
      this.select(i)
      this.multi_selected.emit(i,true)
    }
  }
  override nativeGuiInput(e:PointerEvent2D){
    if('emulated' in e?e.emulated:e.emulatesMouse)return
    this.#arrange()
    if(!('emulated' in e)){
      const drag=this.#touch
      if('relative' in e){
        if(drag?.index!==e.index)return
        const d=drag.start.minus(e.position)
        if(Math.max(Math.abs(d.x),Math.abs(d.y))>6)drag.moved=true
        if(drag.moved){this.#h.value=drag.scroll.x+d.x;this.#v.value=drag.scroll.y+d.y}
      }else if(e.pressed){
        if(!drag)this.#touch={index:e.index,start:e.position,scroll:new Vector2(this.#h.value,this.#v.value),moved:false}
      }else if(drag?.index===e.index){
        this.#touch=undefined
        if(!drag.moved&&!e.canceled){this.#click(e.position,1);this.#release(false)}
      }
      this.accept_event()
      return
    }
    if('relative' in e){
      this.#hover=this.get_item_at_position(e.position,true)
      if(this.#pending>=0)this.#pending=-1
      return
    }
    const button=e.button_index
    if(!e.pressed){if(button===1)this.#release(e.canceled);return}
    this.#click(e.position,button,e.is_command_or_control_pressed(),e.shift_pressed,e.double_click)
    if(button>=4&&button<=7){
      const vertical=button<=5
      const first=vertical?this.#v:this.#h,second=vertical?this.#h:this.#v
      const bar=e.shift_pressed||!first.visible?second:first,old=bar.value
      bar.value+=(button%2?1:-1)*bar.page/8*e.factor
      if(old!==bar.value)this.accept_event()
    }
  }
  #move(next:number,range:boolean){
    if(!available(this.#items[next]))return
    if(!this.#mode)this.select(next)
    else{
      if(range&&this.#mode===1){
        if(this.#anchor<0)this.#anchor=this.#current<0?next:this.#current
        const from=Math.min(next,this.#anchor),to=Math.max(next,this.#anchor),count=this.item_count
        for(let i=0;i<count;i++)this.#multi(i,i>=from&&i<=to)
      }else this.#anchor=-1
      this.#current=next
    }
    this.ensure_current_is_visible()
    if(!this.#mode)this.item_selected.emit(next)
  }
  #key(e:InputEventKey){
    if(!e.pressed||!this.item_count)return
    const {columns}=this.#arrange(),key=e.keycode,current=this.#current
    if(!e.shift_pressed)this.#anchor=-1
    if(key===4194309||key===4194310||key===32){
      this.#search=''
      if(current<0||this.#items[current]?.disabled)return
      if(this.#mode&&key===32)this.#multi(current,!this.is_selected(current))
      else this.item_activated.emit(current)
    }else if(key>=4194319&&key<=4194324){
      this.#search=''
      if(key>=4194323){
        const sign=key===4194323?-1:1
        for(let n=4;n>0;n--){
          const next=current+columns*sign*n
          if(available(this.#items[next])){this.#move(next,false);break}
        }
      }else{
        const horizontal=key===4194319||key===4194321
        const step=(key<4194321?-1:1)*(horizontal?1:columns)
        let next=current+step
        const valid=()=>next>=0&&next<this.item_count&&(!horizontal||current<0||
          Math.floor(next/columns)===Math.floor(current/columns))
        if(!valid())return
        while(valid()&&!available(this.#items[next]))next+=step
        if(valid())this.#move(next,e.shift_pressed)
      }
    }else if(key===4194305){this.#search='';return}
    else if(this.allow_search&&e.unicode>=32&&!e.alt_pressed&&!e.is_command_or_control_pressed()){
      const tree=this.get_tree(),now=tree.ticks*tree.dt
      const ch=String.fromCodePoint(e.unicode).toLowerCase()
      if(now-this.#lastKey>2)this.#search=''
      if(ch!==this.#search)this.#search+=ch
      this.#lastKey=now
      for(let step=1;step<=this.item_count;step++){
        const i=(current+step)%this.item_count
        if(i!==current&&available(this.#items[i])&&this.#items[i].text.toLowerCase().startsWith(this.#search)){
          this.#move(i,false)
          break
        }
      }
    }else return
    this.accept_event()
  }

  #drawIcon(out:DrawCommand[],m:Affine,item:Item,cell:Cell,x:number,y:number){
    const {image,natural,icon}=cell
    if(!image||!natural.x||!natural.y||!icon.x||!icon.y)return
    const size=natural.times(Math.min(icon.x/natural.x,icon.y/natural.y))
    const left=x+(icon.x-size.x)/2,top=y+(icon.y-size.y)/2
    const transposed=item.transposed
    out.push({kind:'image',texture:image,tint:dim(item.tint,item.disabled),offset:zero,
      transform:transposed?compose(m,[0,1,1,0,left,top]):at(m,left,top),
      size:transposed?new Vector2(size.y,size.x):size})
  }
  #ink(item:Item,hover:boolean):RGBA{
    const s=this.#style,c=item.fg
    if(c.r||c.g||c.b||c.a!==1)return [c.r,c.g,c.b,c.a]
    if(item.disabled)return (hover?s.font_disabled_hovered_color:s.font_disabled_color)??[.875,.875,.875,.5]
    if(item.selected)return (hover?s.font_hovered_selected_color:s.font_selected_color)??white
    return hover?s.font_hovered_color??hot:s.font_color??normal
  }
  #box(item:Item,hover:boolean,active:boolean){
    const s=this.#style
    if(item.disabled)return hover?s.disabled_hovered:s.disabled
    if(hover&&item.selected)return (active?s.hovered_selected_focus:s.hovered_selected)??hoveredSelected
    if(hover)return s.hovered??hovered
    if(item.selected)return (active?s.selected_focus:s.selected)??selected
    return undefined
  }
  #drawText(out:DrawCommand[],m:Affine,run:FontRun,x:number,y:number,width:number,ink:RGBA){
    if(width<=0||!run[2].length)return
    const s=this.#style,font=s.font??hostFont,outline=s.outline_size??font.outlineSize??0
    const paint=(data:FontRun,at:number)=>{
      if(outline)paintRun(out,m,font,data,at,y,s.font_outline_color??[0,0,0,1],true,Infinity,s.font_size,outline)
      paintRun(out,m,font,data,at,y,ink,false,Infinity,s.font_size)
    }
    if(run[1]<=width){paint(run,x+(!this.#icons?(width-run[1])/2:0));return}
    // Trim at a shaped glyph boundary. This also works with a strict atlas
    // that only contains the full string and the pre-baked ellipsis.
    const dots=shape(font,'…',s.font_size),glyphs=run[2]
    let count=0
    while(count<glyphs.length&&glyphs[count][1]+dots[1]<=width)count++
    const advance=count?glyphs[count-1][1]:0
    if(count>1)paint([advance,advance,glyphs.slice(0,count-1)],x)
    if(dots[1]<=width)paint(dots,x+advance)
  }
  drawCommands(m:Affine,out:DrawCommand[]){
    const {view,cells,columns}=this.#arrange(),s=this.#style,background=s.panel??panel
    const [l,t,r,b]=background.margins,active=this.has_focus(true),top=!this.#icons
    drawBox(out,m,view,background)
    const x0=l-Math.trunc(this.#h.value),y0=t-Math.trunc(this.#v.value)
    const gapX=Math.max(0,s.h_separation??4)/2,gapY=Math.max(0,s.v_separation??4)/2
    const w=this.#available(),line=fontLineHeight(s.font??hostFont,s.font_size)
    const start=out.length
    for(let i=this.#first(cells,-y0);i<cells.length;i++){
      const cell=cells[i],{rect,icon,run}=cell,item=this.#items[i]
      const x=x0+rect.position.x,y=y0+rect.position.y
      if(y>=view.y)break
      const width=columns===1?w:rect.size.x,h=rect.size.y
      if(x+width<=0||x>=view.x||width<=0)continue
      const hover=this[guiHovered]&&this.#hover===i
      const box=this.#box(item,hover,active),matrix=at(m,x,y),size=new Vector2(width,h)
      if(item.bg.a>.001)out.push({kind:'rect',transform:matrix,size,color:item.bg})
      if(box)drawBox(out,matrix,size,box)
      if(!top&&i%columns===0&&i>0){
        out.push({kind:'rect',transform:matrix,size:new Vector2(w,1),color:new Color(...(s.guide_color??[.7,.7,.7,.25]))})
      }
      this.#drawIcon(out,m,item,cell,x+(top?Math.floor((rect.size.x-icon.x)/2):gapX),
        y+(top?gapY:Math.floor((h-icon.y)/2)))
      const margin=cell.image?s.icon_margin??4:0
      const dx=gapX+(top?0:icon.x+margin),dy=top?gapY+icon.y+margin:(h-line)/2
      const max=Math.min(rect.size.x,this.#wrap?w:Infinity)-dx-(top?gapX:0)
      this.#drawText(out,m,run,x+dx,y+dy,max,this.#ink(item,hover))
      if(this.#mode&&this.#current===i)drawBox(out,matrix,size,(active?s.cursor:s.cursor_unfocused)??cursor)
    }
    const clip=bounds(at(m,l,t),new Vector2(Math.max(0,view.x-l-r-(this.#v.visible?this.#v.size.x:0)),
      Math.max(0,view.y-t-b-(this.#h.visible?this.#h.size.y:0))))
    for(let i=start;i<out.length;i++)out[i].clip=clip
    if(active)drawBox(out,m,view,s.focus??focus)
  }
}

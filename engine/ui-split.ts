import {Control,Signal,childOrderChanged,fitChildRect,guiHovered,guiKey,invalidateMinSize,leaving} from './control.js'
import {Container,TextureRect,drawBox,fitControl,sortContainerChildren,type FlatBox} from './ui.js'
import {splitOrigins,splitPositions,reflowSplits,type Pane} from './ui-split-layout.js'
import {typedArray} from './collection-tags.js'
import {Vector2,markPacked} from './value.js'
import {compose} from './affine.js'
import type {Affine,DrawCommand,PointerEvent2D} from './ports.js'

declare const GDMINI_UI_SPLIT_TOUCH:boolean
declare const GDMINI_UI_SPLIT_NESTED:boolean
type Tint=readonly [number,number,number,number]
type SplitStyle={
  separation?:number;minimum_grab_thickness?:number;autohide?:number;split_bar_background?:FlatBox
  touch_dragger_color?:Tint;touch_dragger_hover_color?:Tint;touch_dragger_pressed_color?:Tint
}
type Drag={id:number;from:number;start:number;paired?:SplitContainerDragger}
const gapOf=/* @__PURE__ */Symbol('splitGap')
const change=/* @__PURE__ */Symbol('moveDivider')
const intersection=/* @__PURE__ */Symbol('nestedDivider')
function axis(v:Vector2,vertical:boolean){return vertical?v.y:v.x}
function vector(main:number,cross:number,vertical:boolean){return vertical?new Vector2(cross,main):new Vector2(main,cross)}

class SplitContainerDragger extends Control {
  #drag?:Drag
  #touch?:TextureRect
  #pairedHover=false
  constructor(readonly split:SplitContainer,readonly index:number){
    super()
    this.focus_mode=3
    this.hidden.connect(()=>this.stop())
    this.mouse_exited.connect(()=>{this.#pairedHover=false})
    this[guiKey]=e=>{
      if(!e.pressed||!this.#enabled())return
      const v=split.vertical
      const sign=e.is_action(v?'ui_up':'ui_left')?-1:e.is_action(v?'ui_down':'ui_right')?1:0
      if(!sign)return
      split[change](index,Math.trunc(split.split_offsets[this.index]+sign*.1*axis(split.size,v)))
      this.accept_event()
    }
  }
  override get_class(){return 'SplitContainerDragger'}
  #enabled(){return this.visible&&this.split.dragging_enabled&&!this.split.collapsed&&this.split.is_visible_in_tree()}
  override get_cursor_shape(){
    if(this.split.collapsed||!this.split.dragging_enabled)return super.get_cursor_shape()
    return this.#pairedHover||this.#drag?.paired?6:this.split.vertical?14:15
  }
  updateTouch(){
    if(typeof GDMINI_UI_SPLIT_TOUCH!=='undefined'&&!GDMINI_UI_SPLIT_TOUCH)return
    const sc=this.split
    if(!sc.touch_dragger_enabled){
      this.#touch?.queue_free()
      this.#touch=undefined
      return
    }
    if(!this.#touch){
      this.#touch=new TextureRect()
      this.#touch.mouse_filter=1
      this.add_child(this.#touch,false,1)
    }
    const grip=this.#touch
    grip.mouse_default_cursor_shape=sc.vertical?14:15
    grip.visible=sc.dragging_enabled
    grip.size=vector(30,60,sc.vertical)
    grip.position=this.size.minus(grip.size).times(.5)
  }
  stop(){
    const drag=this.#drag
    if(!drag)return
    this.#drag=undefined
    this.#pairedHover=false
    drag.paired?.stop()
    this.split.drag_ended.emit()
  }
  override [leaving](){this.stop();super[leaving]()}
  #start(id:number,coord:number,paired?:SplitContainerDragger){
    if(this.#drag||!this.#enabled())return
    this.split.clamp_split_offset()
    this.#drag={id,from:Math.trunc(coord),start:this.split.split_offsets[this.index],paired}
    this.split.drag_started.emit()
  }
  #move(id:number,coord:number){
    const drag=this.#drag
    if(!drag||drag.id!==id||!this.#enabled())return
    this.split[change](this.index,drag.start+Math.trunc(coord)-drag.from)
    this.split.dragged.emit(this.split.split_offsets[this.index])
  }
  override nativeGuiInput(e:PointerEvent2D){
    if(!this.#enabled()||('emulated' in e?e.emulated:e.emulatesMouse))return
    const sc=this.split,p=this.position.plus(e.position),coord=axis(p,sc.vertical),cross=axis(p,!sc.vertical)
    if('relative' in e){
      if(this.#drag){
        if(this.#drag.paired)this.#drag.paired.#move(e.index,cross)
        this.#move(e.index,coord)
      }else if((typeof GDMINI_UI_SPLIT_NESTED==='undefined'||GDMINI_UI_SPLIT_NESTED)&&sc.drag_nested_intersections){
        this.#pairedHover=!!sc[intersection](this.index,cross)
        this.refreshCursor()
      }
      return
    }
    if('button_index' in e&&e.button_index!==1)return
    if(e.pressed&&!this.#drag){
      const paired=(typeof GDMINI_UI_SPLIT_NESTED==='undefined'||GDMINI_UI_SPLIT_NESTED)&&sc.drag_nested_intersections?
        sc[intersection](this.index,cross):undefined
      if(paired)paired.#start(e.index,cross)
      this.#start(e.index,coord,paired)
    }else if(!e.pressed&&this.#drag?.id===e.index)this.stop()
    this.accept_event()
  }
  drawCommands(m:Affine,out:DrawCommand[]){
    const sc=this.split,s=sc.gdmini_ui,v=sc.vertical,gap=sc[gapOf]()
    const size=axis(this.size,v),across=axis(this.size,!v)
    const draw=(x:number,y:number,w:number,h:number,box:FlatBox)=>{
      const p=vector(x,y,v)
      drawBox(out,compose(m,[1,0,0,1,p.x,p.y]),vector(w,h,v),box)
    }
    const left=Math.trunc((size-gap)/2)-sc.drag_area_offset
    if(s.split_bar_background&&gap>0)draw(left,0,gap,across,s.split_bar_background)
    if((typeof GDMINI_UI_SPLIT_TOUCH==='undefined'||GDMINI_UI_SPLIT_TOUCH)&&this.#touch?.visible){
      const color=this.#drag?s.touch_dragger_pressed_color??[1,1,1,1] as Tint:
        this.#touch[guiHovered]?s.touch_dragger_hover_color??[1,1,1,.6] as Tint:s.touch_dragger_color??[1,1,1,.3] as Tint
      draw(size/2-15,across/2-30,30,60,{margins:[0,0,0,0],color,radius:8})
      for(const x of [-3,3])draw(size/2+x-1,across/2-12,2,24,{margins:[0,0,0,0],color:[0,0,0,.6]})
    }else if(!sc.touch_dragger_enabled&&!sc.dragger_visibility&&across>48&&
        (this.#drag||this[guiHovered]||s.autohide===0)){
      for(let i=-2;i<=2;i++)draw(left+gap/2-2,across/2+i*8-2,4,4,{margins:[0,0,0,0],radius:2,color:[1,1,1,.62]})
    }
  }
}

export class SplitContainer extends Container {
  static readonly DRAGGER_VISIBLE=0
  static readonly DRAGGER_HIDDEN=1
  static readonly DRAGGER_HIDDEN_COLLAPSED=2
  readonly drag_started=new Signal(this)
  readonly drag_ended=new Signal(this)
  readonly dragged=new Signal<[number]>(this)
  #style:SplitStyle={}
  #areas:SplitContainerDragger[]=[]
  #vertical=false
  #enabled=true
  #collapsed=false
  #visibility=0
  #begin=0
  #end=0
  #shift=0
  #touch=false
  #offsets=[0]
  #pending=false
  #restoring=false
  #children:Control[]=[]
  #origins:number[]=[]
  drag_nested_intersections=false
  constructor(vertical=false,private readonly fixed=false){
    super()
    this.#vertical=vertical
    this.#addArea()
    this.visibility_changed.connect(()=>{if(this.is_visible_in_tree())this.queue_sort()})
  }
  #addArea(){
    const area=new SplitContainerDragger(this,this.#areas.length)
    this.#areas.push(area)
    this.add_child(area,false,2)
  }
  #changed(){
    this[invalidateMinSize]()
    this.queue_sort()
  }
  get gdmini_ui(){return this.#style}
  set gdmini_ui(value:SplitStyle){this.#style=value;this.#changed()}
  get split_offset(){return this.split_offsets[0]??0}
  set split_offset(value:number){
    this.#sync()
    if(this.#offsets.length){this.#offsets[0]=value|0;this.queue_sort()}
  }
  get split_offsets(){this.#sync();return markPacked(this.#offsets.slice(),30)}
  set split_offsets(value:number[]){
    this.#sync()
    this.#offsets=Array.from(value,n=>n|0)
    this.#pending=value.length>1&&value.length!==this.#children.length-1
    this.queue_sort()
  }
  get collapsed(){return this.#collapsed}
  set collapsed(value:boolean){if(value!==this.#collapsed){this.#collapsed=value;this.queue_sort()}}
  get dragging_enabled(){return this.#enabled}
  set dragging_enabled(value:boolean){
    if(this.#enabled===value)return
    this.#enabled=value
    if(!value)for(const a of this.#areas)a.stop()
    if(this.is_visible_in_tree())this[sortContainerChildren]()
  }
  get dragger_visibility(){return this.#visibility}
  set dragger_visibility(value:number){
    if(value!==this.#visibility){this.#visibility=value;this.#changed()}
  }
  get vertical(){return this.#vertical}
  set vertical(value:boolean){
    if(this.fixed||value===this.#vertical)return
    this.#vertical=value
    this[invalidateMinSize]()
    if(this.is_visible_in_tree())this[sortContainerChildren]()
  }
  get touch_dragger_enabled(){return this.#touch}
  set touch_dragger_enabled(value:boolean){
    if(value===this.#touch)return
    this.#touch=value
    if(typeof GDMINI_UI_SPLIT_TOUCH==='undefined'||GDMINI_UI_SPLIT_TOUCH)
      for(const a of this.#areas)a.updateTouch()
  }
  get drag_area_margin_begin(){return this.#begin}
  set drag_area_margin_begin(v:number){this.#begin=v|0;this.queue_sort()}
  get drag_area_margin_end(){return this.#end}
  set drag_area_margin_end(v:number){this.#end=v|0;this.queue_sort()}
  get drag_area_offset(){return this.#shift}
  set drag_area_offset(v:number){this.#shift=v|0;this.queue_sort()}
  set_split_offset(value:number){this.split_offset=value}
  get_split_offset(){return this.split_offset}
  set_split_offsets(value:number[]){this.split_offsets=value}
  get_split_offsets(){return this.split_offsets}
  set_collapsed(value:boolean){this.collapsed=value}
  is_collapsed(){return this.collapsed}
  set_dragger_visibility(value:number){this.dragger_visibility=value}
  get_dragger_visibility(){return this.dragger_visibility}
  set_vertical(value:boolean){this.vertical=value}
  is_vertical(){return this.vertical}
  set_dragging_enabled(value:boolean){this.dragging_enabled=value}
  is_dragging_enabled(){return this.dragging_enabled}
  set_drag_area_margin_begin(value:number){this.drag_area_margin_begin=value}
  get_drag_area_margin_begin(){return this.drag_area_margin_begin}
  set_drag_area_margin_end(value:number){this.drag_area_margin_end=value}
  get_drag_area_margin_end(){return this.drag_area_margin_end}
  set_drag_area_offset(value:number){this.drag_area_offset=value}
  get_drag_area_offset(){return this.drag_area_offset}
  set_touch_dragger_enabled(value:boolean){this.touch_dragger_enabled=value}
  is_touch_dragger_enabled(){return this.touch_dragger_enabled}
  set_drag_nested_intersections(value:boolean){this.drag_nested_intersections=value}
  is_dragging_nested_intersections(){return this.drag_nested_intersections}
  get_drag_area_control():Control{return this.#areas[0]}
  get_drag_area_controls(){return typedArray<Control>(this.#areas.slice(),'Control')}
  [gapOf](){return this.#visibility===2?0:Math.max(this.#style.separation??12,this.#touch?0:8)}
  #content(){
    if(!this.is_inside_tree()&&!this.#children.length)return []
    return this.get_children().filter((n):n is Control=>n instanceof Control&&n.visible&&!n.top_level)
  }
  get_minimum_size(){
    const v=this.#vertical,nodes=this.#content()
    let main=Math.max(0,nodes.length-1)*this[gapOf](),cross=0
    for(const n of nodes){
      const min=n.get_bound_minimum_size()
      main+=axis(min,v)
      cross=Math.max(cross,axis(min,!v))
    }
    return vector(main,cross,v)
  }
  #geometry(){
    const v=this.#vertical,length=Math.trunc(axis(this.size,v)),gap=this[gapOf]()
    const panes:Pane[]=this.#children.map(c=>({
      min:Math.trunc(axis(c.get_bound_minimum_size(),v)),
      max:Math.trunc(axis(c.get_combined_maximum_size(),v)),
      weight:(v?c.size_flags_vertical:c.size_flags_horizontal)&2?Math.max(0,Math.fround(c.size_flags_stretch_ratio)):0
    }))
    return {length,gap,panes}
  }
  #sync(){
    if(!this.is_inside_tree())return
    const before=this.#children,next=this.#content()
    if(before.length===next.length&&before.every((n,i)=>n===next[i]))return
    this.#children=next
    const added=next.length>before.length,removed=next.length<before.length
    const retain=!this.#pending&&before.length>=2&&this.#offsets.length===before.length-1&&
      this.#origins.length===before.length-1&&(added?this.#restoring:before.length>2)
    if(removed)this.#restoring=true
    if(next.length<2){this.#origins=[];return}
    const {length,gap,panes}=this.#geometry()
    const origins=splitOrigins(panes,length,gap)
    if(retain){
      const widths=new Map<Control,number>()
      let start=0
      for(let i=0;i<before.length;i++){
        const end=i===before.length-1?length:this.#origins[i]+this.#offsets[i]
        widths.set(before[i],end-start)
        start=end+gap
      }
      const desired=next.map(n=>widths.get(n)??Math.trunc(axis(n.size,this.#vertical)))
      const priority=added?next.findIndex(n=>!widths.has(n)):-1
      this.#offsets=reflowSplits(panes,desired,origins,length,gap,priority)
    }
    if(this.#offsets.length===next.length-1)this.#pending=false
    this.#origins=origins
  }
  override [childOrderChanged](){
    super[childOrderChanged]()
    if(this.is_inside_tree())this.#sync()
  }
  #positions(priority=-1){
    const {length,gap,panes}=this.#geometry()
    this.#origins=splitOrigins(panes,length,gap)
    while(this.#offsets.length<this.#origins.length)this.#offsets.push(0)
    return splitPositions(panes,this.#origins,this.#offsets,length,gap,this.#collapsed,priority)
  }
  clamp_split_offset(priority=0){
    this.#sync()
    if(priority<0||priority>=this.#children.length-1||priority>=this.#offsets.length)return
    this.#positions(priority)
    this.queue_sort()
  }
  [change](index:number,offset:number){
    if(index>=this.#offsets.length)return
    this.#offsets[index]=offset|0
    this.clamp_split_offset(index)
  }
  [sortContainerChildren](){
    if(!this.is_visible_in_tree())return
    this.#sync()
    const nodes=this.#children,needed=Math.max(1,nodes.length-1)
    while(this.#areas.length>needed){
      const a=this.#areas.pop()!
      a.stop()
      a.free()
    }
    while(this.#areas.length<needed)this.#addArea()
    const v=this.#vertical,size=this.size
    if(nodes.length<2){
      if(nodes[0])fitControl(nodes[0],0,0,size.x,size.y)
      this.#areas[0].hide()
      return
    }
    const dividers=this.#positions(),gap=this[gapOf]()
    const length=Math.trunc(axis(size,v)),cross=Math.trunc(axis(size,!v))
    const thickness=Math.max(gap,this.#style.minimum_grab_thickness??6)
    let start=0
    for(let i=0;i<nodes.length;i++){
      const end=dividers[i]??length
      if(v)fitControl(nodes[i],0,start,cross,end-start)
      else fitControl(nodes[i],start,0,end-start,cross)
      start=end+gap
    }
    this.#areas.forEach((area,i)=>{
      const a=dividers[i]+this.#shift-(thickness-gap)/2
      const b=Math.max(0,cross-this.#begin-this.#end)
      area.visible=!this.#collapsed
      area.mouse_filter=this.#enabled?0:2
      if(v)area[fitChildRect](this.#begin,a,b,thickness)
      else area[fitChildRect](a,this.#begin,thickness,b)
      if((typeof GDMINI_UI_SPLIT_TOUCH==='undefined'||GDMINI_UI_SPLIT_TOUCH)&&this.#touch)area.updateTouch()
    })
  }
  [intersection](index:number,cross:number){
    if(typeof GDMINI_UI_SPLIT_NESTED!=='undefined'&&!GDMINI_UI_SPLIT_NESTED)return
    // Resolve the two neighbouring subtrees on demand. Intersections are
    // hit-tested in the outer grab strip, without live references to
    // descendants that may be moved or freed between layout passes.
    const v=this.#vertical,margin=this.#style.minimum_grab_thickness??6
    const point=cross+axis(this.global_position,!v)
    const thickness=axis(this.#areas[index].size,v)
    const visit=(node:Control,edge:number,atEnd:boolean):SplitContainerDragger|undefined=>{
      if(!node.is_visible_in_tree()||node.top_level)return
      if(node instanceof SplitContainer&&node.#vertical!==v&&node.drag_nested_intersections&&
          node.#enabled&&!node.#collapsed){
        const border=axis(node.global_position,v)+(atEnd?axis(node.size,v):0)
        if(Math.abs(edge-border)<=margin)for(const area of node.#areas){
          const start=axis(area.global_position,!v)
          if(area.visible&&point>=start&&point<start+thickness)return area
        }
      }
      for(const child of node.get_children())if(child instanceof Control){
        const result=visit(child,edge,atEnd)
        if(result)return result
      }
    }
    for(let i=index+1;i>=index;i--){
      const child=this.#children[i]
      if(!child)continue
      const edge=axis(child.global_position,v)+(i===index?axis(child.size,v):0)
      const target=visit(child,edge,i===index)
      if(target)return target
    }
  }
}
export class HSplitContainer extends SplitContainer {constructor(){super(false,true)}}
export class VSplitContainer extends SplitContainer {constructor(){super(true,true)}}

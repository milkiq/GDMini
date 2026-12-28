import {Control,Signal,childOrderChanged,displayText,guiHit,guiKey,invalidateMinSize,translationChanged} from './control.js'
import {Container,drawBox,fitControl,sortContainerChildren,type FlatBox} from './ui.js'
import {watchDispose} from './object.js'
import {Vector2} from './value.js'
import {compose} from './affine.js'
import {fontLineHeight,hostFont,paintRun,shape,type RGBA,type TextStyle} from './font.js'
import {trimLabel,type LabelRow} from './ui-label-flow.js'
import type {FoldableGroup} from './ui-foldable-group.js'
import type {Affine,DrawCommand,PointerEvent2D} from './ports.js'

type FoldStyle=TextStyle&{
  h_separation?:number;icon_max_width?:number;hover_font_color?:RGBA;collapsed_font_color?:RGBA
  title_panel?:FlatBox;title_hover_panel?:FlatBox;title_collapsed_panel?:FlatBox
  title_collapsed_hover_panel?:FlatBox;panel?:FlatBox;focus?:FlatBox
}
const normal:FlatBox={margins:[4,4,4,4],color:[0,0,0,.6],radius:3}
const hovered:FlatBox={margins:[4,4,4,4],color:[.225,.225,.225,.6],radius:3}
const panel:FlatBox={margins:[4,4,4,4],color:[.1,.1,.1,.6],radius:3}
const focusBox:FlatBox={margins:[4,4,4,4],edge:[1,1,1,.75],radius:3,border:2}
const white:RGBA=[1,1,1,1]

export class FoldableContainer extends Container {
  static readonly POSITION_TOP=0
  static readonly POSITION_BOTTOM=1
  readonly folding_changed=new Signal<[boolean]>(this)
  #style:FoldStyle
  #folded=false
  #group:FoldableGroup|null=null
  #observed=false
  #title=''
  #language=''
  #alignment=0
  #direction=0
  #position=0
  #overrun=0
  #hover=false
  #line?:LabelRow
  #controls:Control[]=[]
  constructor(style:FoldStyle={font:hostFont}){
    super()
    this.#style=style
    this.focus_mode=2
    this.mouse_filter=0
    this.mouse_exited.connect(()=>{this.#hover=false})
    this[guiKey]=event=>{
      if(event.pressed&&!event.echo&&event.is_action('ui_accept',true))this.#toggle()
    }
  }
  get gdmini_ui(){return this.#style}
  set gdmini_ui(value:FoldStyle){this.#style=value;this.#invalidate()}
  #invalidate(){
    this.#line=undefined
    this[invalidateMinSize]()
    this.queue_sort()
  }
  override [translationChanged](){this.#invalidate()}
  get folded(){return this.#folded}
  set folded(next:boolean){
    if(this.#folded===next)return
    const group=this.#group
    if(group){
      if(next){
        if(!group.allow_folding_all&&group.get_expanded_container()===this)return
      }else{
        for(const member of group.get_containers())if(member!==this)member.#set(true)
        // The group signal precedes the new member's flag change.
        group.expanded.emit(this)
      }
    }
    this.#set(next)
  }
  #set(value:boolean){
    if(value===this.#folded)return
    this.#folded=value
    this[invalidateMinSize]()
    this.queue_sort()
  }
  get foldable_group(){return this.#group}
  set foldable_group(group:FoldableGroup|null){
    this.#group?.$leave(this)
    this.#group=group
    if(!group)return
    if(group.get_expanded_container())this.#set(true)
    else if(!group.allow_folding_all)this.#set(false)
    group.$join(this)
    if(!this.#observed){
      this.#observed=true
      watchDispose(this,()=>{this.foldable_group=null})
    }
  }
  // Explicit actions emit even when the target state was already reached,
  // or the group disallows closing its last expanded member.
  fold(){this.folded=true;this.folding_changed.emit(this.folded)}
  expand(){this.folded=false;this.folding_changed.emit(this.folded)}
  set_folded(value:boolean){this.folded=value}
  is_folded(){return this.folded}
  set_foldable_group(value:FoldableGroup|null){this.foldable_group=value}
  get_foldable_group(){return this.foldable_group}
  get title(){return this.#title}
  set title(value:string){if(value!==this.#title){this.#title=value;this.#invalidate()}}
  get language(){return this.#language}
  set language(value:string){if(value!==this.#language){this.#language=value;this.#invalidate()}}
  get title_alignment(){return this.#alignment}
  set title_alignment(value:number){if(value>=0&&value<=2)this.#alignment=value}
  get title_position(){return this.#position}
  set title_position(value:number){if(value===0||value===1){this.#position=value;this.queue_sort()}}
  get title_text_direction(){return this.#direction}
  set title_text_direction(value:number){if(value>=0&&value<=3)this.#direction=value}
  get title_text_overrun_behavior(){return this.#overrun}
  set title_text_overrun_behavior(value:number){if(value!==this.#overrun){this.#overrun=value;this.#invalidate()}}
  set_title(value:string){this.title=value}
  get_title(){return this.title}
  set_language(value:string){this.language=value}
  get_language(){return this.language}
  set_title_alignment(value:number){this.title_alignment=value}
  get_title_alignment(){return this.title_alignment}
  set_title_position(value:number){this.title_position=value}
  get_title_position(){return this.title_position}
  set_title_text_direction(value:number){this.title_text_direction=value}
  get_title_text_direction(){return this.title_text_direction}
  set_title_text_overrun_behavior(value:number){this.title_text_overrun_behavior=value}
  get_title_text_overrun_behavior(){return this.title_text_overrun_behavior}
  add_title_bar_control(control:Control){
    if(control===this)return
    const parent=control.get_parent()
    if(parent instanceof FoldableContainer&&parent.#controls.includes(control))parent.remove_title_bar_control(control)
    else parent?.remove_child(control)
    this.add_child(control,false,1)
    this.#controls.push(control)
    this.#invalidate()
  }
  remove_title_bar_control(control:Control){
    const index=this.#controls.indexOf(control)
    if(index<0)return
    this.#controls.splice(index,1)
    if(control.get_parent()===this)this.remove_child(control)
    this.#invalidate()
  }
  get_title_bar_control(index:number):Control|null{return this.#controls[index]??null}
  get_title_bar_control_count(){return this.#controls.length}
  override [childOrderChanged](){
    this.#controls=this.#controls.filter(control=>control.get_parent()===this)
    super[childOrderChanged]()
  }
  #bar(hover=false){
    const s=this.#style
    return hover?(this.#folded?s.title_collapsed_hover_panel:s.title_hover_panel)??hovered:
      (this.#folded?s.title_collapsed_panel:s.title_panel)??normal
  }
  #metrics(){
    const s=this.#style
    const [l,t,r,b]=this.#bar().margins,gap=Math.max(0,s.h_separation??2)
    const icon=s.icon_max_width&&s.icon_max_width>0?Math.min(16,s.icon_max_width):16
    let width=l+r+icon,content=icon,controls=0
    if(this.#title){
      if(!this.#line){
        const text=displayText(this,this.#title).replace(/[\r\n\t]/g,' ')
        const run=shape(s.font??hostFont,text,s.font_size)
        this.#line={run,chars:Array.from(text),start:0,paragraph:0}
      }
      width+=gap+(this.#overrun?0:this.#line.run[0])
      content=Math.max(content,fontLineHeight(s.font,s.font_size))
    }
    for(const control of this.#controls){
      if(!control.visible||control.get_parent()!==this)continue
      const min=control.get_bound_minimum_size()
      controls+=min.x+gap
      content=Math.max(content,min.y)
    }
    return {width:width+controls,height:t+b+content,controls,gap,icon}
  }
  get_minimum_size(){
    const bar=this.#metrics()
    if(this.#folded)return new Vector2(bar.width,bar.height)
    const [l,t,r,b]=(this.#style.panel??panel).margins
    let w=0,h=0
    for(const c of this.get_children())if(c instanceof Control&&c.visible&&!c.top_level){
      const size=c.get_bound_minimum_size()
      w=Math.max(w,size.x);h=Math.max(h,size.y)
    }
    return new Vector2(Math.max(w+l+r,bar.width),bar.height+h+t+b)
  }
  [sortContainerChildren](){
    const {x:w,y:h}=this.size,{height,controls,gap}=this.#metrics()
    const [,top,right,bottom]=this.#bar(this.#hover).margins
    const center=(height+top-bottom)/2
    let left=w-right-controls+gap
    for(const c of this.#controls)if(c.visible&&c.get_parent()===this){
      const {x,y}=c.get_bound_minimum_size()
      fitControl(c,left,(this.#position?h-center:center)-y/2,x,y)
      left+=x+gap
    }
    const [l,t,r,b]=(this.#style.panel??panel).margins
    for(const c of this.get_children())if(c instanceof Control&&!c.top_level){
      c.visible=!this.#folded
      if(!this.#folded)fitControl(c,l,this.#position?t:t+height,w-l-r,h-height-t-b)
    }
  }
  #insideTitle(p:Vector2){
    const {height}=this.#metrics(),{x:w,y:h}=this.size
    const y=this.#position?h-height:0
    return p.x>=0&&p.x<w&&p.y>=y&&p.y<y+height
  }
  override [guiHit](point:Vector2){return this.#folded?this.#insideTitle(point):super[guiHit](point)}
  #toggle(){
    this.folded=!this.folded
    this.folding_changed.emit(this.folded)
    this.accept_event()
  }
  override nativeGuiInput(e:PointerEvent2D){
    if('emulated' in e?e.emulated:e.emulatesMouse)return
    if('relative' in e){this.#hover=this.#insideTitle(e.position);return}
    if(e.pressed&&(!('button_index' in e)||e.button_index===1)&&this.#insideTitle(e.position))this.#toggle()
  }
  drawCommands(m:Affine,out:DrawCommand[]){
    const s=this.#style,{x:w,y:h}=this.size,{height,controls,icon,gap}=this.#metrics()
    const bar=this.#bar(this.#hover),y=this.#position?h-height:0
    const box=(top:number,size:number,style:FlatBox)=>{
      if(size>0)drawBox(out,compose(m,this.#position?[1,0,0,-1,0,top+size]:[1,0,0,1,0,top]),new Vector2(w,size),style)
    }
    box(y,height,bar)
    const [l,t,r,b]=bar.margins,mid=y+(this.#position?b:t)+(height-t-b)/2
    const color:RGBA=this.#hover?s.hover_font_color??[.95,.95,.95,1]:
      this.#folded?s.collapsed_font_color??white:s.font_color??[.875,.875,.875,1]
    const length=Math.max(1,Math.ceil(icon/4)),x=l+icon/2
    for(let i=0;i<length;i++){
      const span=2*i+1,step=(length-1)/2-i
      const dx=this.#folded?x+step:x-span/2,dy=this.#folded?mid-span/2:mid+(this.#position?-step:step)
      drawBox(out,compose(m,[1,0,0,1,Math.floor(dx),Math.floor(dy)]),this.#folded?new Vector2(1,span):
        new Vector2(span,1),{margins:[0,0,0,0],color:white})
    }
    const room=w-l-r-icon-gap-controls
    if(this.#line&&room>0){
      const run=trimLabel(this.#line,s,room,this.#overrun,'…',false)
      const font=s.font??hostFont,textX=l+icon+gap+(room-run[1])*this.#alignment/2
      const textY=mid-fontLineHeight(font,s.font_size)/2
      const outline=s.outline_size??font.outlineSize??0
      if(outline>0)paintRun(out,m,font,run,textX,textY,s.font_outline_color??white,true,Infinity,s.font_size,outline)
      paintRun(out,m,font,run,textX,textY,color,false,Infinity,s.font_size)
    }
    if(!this.#folded)box(this.#position?0:height,h-height,s.panel??panel)
    if(this.has_focus(true))box(this.#folded?y:0,this.#folded?height:h,s.focus??focusBox)
  }
}

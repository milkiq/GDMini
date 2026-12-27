import {Signal,guiFocusLost,guiHovered,guiKey,invalidateMinSize,leaving} from './control.js'
import {internalActive,internalStep} from './tree.js'
import {compose} from './affine.js'
import {Vector2} from './value.js'
import {drawBox,Range,startRangeDrag,type FlatBox} from './ui.js'
import {fontLineHeight,hostFont,paintRun,shape,type RGBA,type TextStyle} from './font.js'
import type {Affine,DrawCommand,InputEventKey,PointerEvent2D} from './ports.js'

function block(color:RGBA,radius:number,pad=0):FlatBox{
  return {color,radius,margins:[pad,pad,pad,pad],smooth:true}
}
function width(box:FlatBox){return box.margins[0]+box.margins[2]}
function height(box:FlatBox){return box.margins[1]+box.margins[3]}
function box(out:DrawCommand[],m:Affine,style:FlatBox,x:number,y:number,w:number,h:number){
  if(w>0&&h>0)drawBox(out,compose(m,[1,0,0,1,x,y]),new Vector2(w,h),style)
}

type ProgressStyle=TextStyle&{background?:FlatBox;fill?:FlatBox}
const background=/* @__PURE__ */block([.1,.1,.1,.6],3,2)
const fill=/* @__PURE__ */block([.875,.875,.875,1],3,2)

export class ProgressBar extends Range {
  #style:ProgressStyle
  #mode=0
  #show=true
  #moving=false
  #travel=0
  editor_preview_indeterminate=false
  constructor(style:ProgressStyle={font:hostFont}){
    super()
    this.#style=style
    this.step=.01
    this.size_flags_vertical=0
  }
  get gdmini_ui(){return this.#style}
  set gdmini_ui(style:ProgressStyle){this.#style=style;this[invalidateMinSize]()}
  get fill_mode(){return this.#mode}
  set fill_mode(v:number){
    if(!Number.isInteger(v)||v<0||v>3)throw RangeError('Invalid ProgressBar fill mode')
    this.#mode=v
    this.#travel=0
  }
  get show_percentage(){return this.#show}
  set show_percentage(v:boolean){this.#show=v;this[invalidateMinSize]()}
  get indeterminate(){return this.#moving}
  set indeterminate(v:boolean){this.#moving=v;this.#travel=0}
  set_fill_mode(v:number){this.fill_mode=v}
  get_fill_mode(){return this.fill_mode}
  set_show_percentage(v:boolean){this.show_percentage=v}
  is_percentage_shown(){return this.show_percentage}
  set_indeterminate(v:boolean){this.indeterminate=v}
  is_indeterminate(){return this.indeterminate}
  set_editor_preview_indeterminate(v:boolean){this.editor_preview_indeterminate=v}
  is_editor_preview_indeterminate_enabled(){return this.editor_preview_indeterminate}
  get_minimum_size(){
    const style=this.#style,bg=style.background??background,fg=style.fill??fill
    const label=this.#show?fontLineHeight(style.font,style.font_size):0
    return new Vector2(Math.max(width(bg),width(fg),this.#show?0:1),
      Math.max(height(bg)+label,height(fg),this.#show?0:1))
  }
  [internalActive](physics:boolean){return !physics&&this.#moving&&this.is_visible_in_tree()}
  [internalStep](_physics:boolean,delta:number){
    const {x,y}=this.size
    this.#travel+=delta*Math.max(200,Math.max(x,y)/2)
  }
  #percentage(){
    const {min_value:min,max_value:max,value}=this
    if(max===min)return 100
    let ratio=(value-min)/(max-min)
    if(this.exp_edit&&min>=0&&value>=0){
      const low=min?Math.log2(min):0
      ratio=((value?Math.log2(value):0)-low)/(Math.log2(max)-low)
    }
    if(!this.allow_lesser)ratio=Math.max(0,ratio)
    if(!this.allow_greater)ratio=Math.min(1,ratio)
    return Number.isFinite(ratio)?Math.sign(ratio)*Math.round(Math.abs(ratio)*100):0
  }
  drawCommands(m:Affine,out:DrawCommand[]){
    const style=this.#style,fg=style.fill??fill,{x:w,y:h}=this.size
    const vertical=this.#mode>=2,reverse=this.#mode%2===1
    const length=vertical?h:w
    drawBox(out,m,this.size,style.background??background)
    const draw=(offset:number,extent:number)=>{
      if(vertical)box(out,m,fg,0,offset,w,extent)
      else box(out,m,fg,offset,0,extent,h)
    }
    if(this.#moving){
      const lengthOfFill=Math.min(w,h)*2
      if(this.#travel>length+lengthOfFill)this.#travel=reverse?-lengthOfFill:0
      const begin=reverse?length-this.#travel:this.#travel-lengthOfFill
      draw(Math.max(0,begin),Math.min(length,begin+lengthOfFill)-Math.max(0,begin))
      return
    }
    const ratio=Math.fround(this.ratio),margin=vertical?height(fg):width(fg)
    const span=length-Math.trunc(margin),pixels=Math.round(Math.fround(ratio*span))
    if(pixels>0)draw(reverse?Math.round((1-ratio)*span):0,pixels+margin)
    if(!this.#show||!style.font)return
    const run=shape(style.font,this.#percentage()+'%',style.font_size)
    const x=Math.round((w-run[1])/2),y=Math.round((h-fontLineHeight(style.font,style.font_size))/2)
    const outline=style.outline_size??style.font.outlineSize??0
    if(outline)paintRun(out,m,style.font,run,x,y,style.font_outline_color??[0,0,0,1],true,Infinity,style.font_size,outline)
    paintRun(out,m,style.font,run,x,y,style.font_color??[.95,.95,.95,1],false,Infinity,style.font_size)
  }
}

type SliderStyle={
  slider?:FlatBox
  grabber_area?:FlatBox
  grabber_area_highlight?:FlatBox
  grabber_offset?:number
  center_grabber?:number
  tick_offset?:number
}
const track=/* @__PURE__ */block([.1,.1,.1,.6],3,4)
const active=/* @__PURE__ */block([.74,.74,.74,.8],3,4)
const highlight=/* @__PURE__ */block([.95,.95,.95,.9],3,4)
const tick=/* @__PURE__ */block([1,1,1,.6],0)
const thumb=/* @__PURE__ */block([.875,.875,.875,1],8)
const hotThumb=/* @__PURE__ */block([1,1,1,1],8)
const disabledThumb=/* @__PURE__ */block([.6,.6,.6,1],8)

export abstract class Slider extends Range {
  readonly drag_started=new Signal(this)
  readonly drag_ended=new Signal<[boolean]>(this)
  #style:SliderStyle={}
  #vertical:boolean
  #editable=true
  #ticks=0
  #tickPosition=0
  #grab?:{id:number;position:number;ratio:number;before:number}
  scrollable=true
  ticks_on_borders=false
  constructor(vertical=false){
    super()
    this.#vertical=vertical
    if(vertical)this.size_flags_horizontal=0
    else this.size_flags_vertical=0
    this.focus_mode=2
    this[guiKey]=event=>this.#key(event)
    this[guiFocusLost]=()=>{this.#grab=undefined}
  }
  get gdmini_ui(){return this.#style}
  set gdmini_ui(style:SliderStyle){this.#style=style;this[invalidateMinSize]()}
  get tick_count(){return this.#ticks}
  set tick_count(v:number){
    if(!Number.isInteger(v)||v<0)throw RangeError('Invalid slider tick count')
    this.#ticks=v
  }
  get ticks_position(){return this.#tickPosition}
  set ticks_position(v:number){
    if(!Number.isInteger(v)||v<0||v>3)throw RangeError('Invalid slider tick position')
    this.#tickPosition=v
  }
  get editable(){return this.#editable}
  set editable(v:boolean){this.#editable=v;if(!v)this.#grab=undefined}
  set_editable(v:boolean){this.editable=v}
  is_editable(){return this.editable}
  set_scrollable(v:boolean){this.scrollable=v}
  is_scrollable(){return this.scrollable}
  set_ticks(v:number){this.tick_count=v}
  get_ticks(){return this.tick_count}
  set_ticks_on_borders(v:boolean){this.ticks_on_borders=v}
  get_ticks_on_borders(){return this.ticks_on_borders}
  set_ticks_position(v:number){this.ticks_position=v}
  get_ticks_position(){return this.ticks_position}
  get_minimum_size(){
    const style=this.#style.slider??track
    return this.#vertical?new Vector2(Math.max(width(style),16),height(style)):
      new Vector2(width(style),Math.max(height(style),16))
  }
  #key(event:InputEventKey){
    if(!this.editable||!event.pressed)return
    const match=(name:string,code:number)=>event.actionMap?event.is_action(name):event.keycode===code
    if(this.#vertical?match('ui_up',4194320):match('ui_right',4194321))this.value+=this.step
    else if(this.#vertical?match('ui_down',4194322):match('ui_left',4194319))this.value-=this.step
    else if(event.keycode===4194317)this.value=this.min_value
    else if(event.keycode===4194318)this.value=this.max_value
    else return
    this.accept_event()
  }
  [leaving](){this.#grab=undefined;super[leaving]()}
  override nativeGuiInput(event:PointerEvent2D){
    if(!this.editable||('emulated' in event?event.emulated:event.emulatesMouse))return
    if('button_index' in event&&event.button_index!==1){
      if(this.scrollable&&event.pressed&&(event.button_index===4||event.button_index===5)){
        this.grab_focus()
        this.value+=this.step*(event.button_index===4?1:-1)
        this.accept_event()
      }
      return
    }
    const {index:id,position}=event,grab=this.#grab
    const p=this.#vertical?position.y:position.x,size=this.#vertical?this.size.y:this.size.x
    const pad=this.#style.center_grabber?0:8,span=size-2*pad
    if('relative' in event){
      if(grab?.id===id&&span>0)this.ratio=grab.ratio+(this.#vertical?-1:1)*(p-grab.position)/span
    }else if(event.pressed){
      if(grab)return
      this.grab_focus(true)
      const before=this.ratio
      this.drag_started.emit()
      if(!this.is_visible_in_tree()||!this.editable)return
      const ratio=span>0?(p-pad)/span:Number(p>=size/2)
      this.#grab={id,position:p,before,ratio:before}
      this[startRangeDrag](this.#vertical?1-ratio:ratio)
      if(this.#grab)this.#grab.ratio=this.ratio
    }else if(grab?.id===id){
      this.#grab=undefined
      this.drag_ended.emit(Math.abs(this.ratio-grab.before)>=1e-5)
    }
  }
  drawCommands(m:Affine,out:DrawCommand[]){
    const style=this.#style,bar=style.slider??track
    const vertical=this.#vertical,hot=this.editable&&(this[guiHovered]||this.has_focus(true))
    const area=(hot?style.grabber_area_highlight:style.grabber_area)??(hot?highlight:active)
    const length=Math.trunc(vertical?this.size.y:this.size.x)
    const cross=Math.trunc(vertical?this.size.x:this.size.y)
    const thickness=vertical?width(bar):height(bar),offset=Math.trunc((cross-thickness)/2)
    const pad=style.center_grabber?0:8,span=Math.max(0,length-2*pad)
    const extent=span*(this.ratio||0)+pad,pos=Math.trunc(vertical?length-extent:extent)
    const rect=(paint:FlatBox,x:number,y:number,w:number,h:number)=>{
      if(vertical)box(out,m,paint,y,x,h,w)
      else box(out,m,paint,x,y,w,h)
    }
    rect(bar,0,offset,length,thickness)
    rect(area,vertical?pos:0,offset,vertical?length-pos:pos,thickness)
    // Denser tick marks collapse to the same raster columns.
    const count=Math.min(this.#ticks,Math.ceil(span)+1)
    if(count>1){
      const shift=style.tick_offset??0
      for(let i=0;i<count;i++){
        if(!this.ticks_on_borders&&(i===0||i===count-1))continue
        const x=Math.trunc(pad+i*span/(count-1))-1
        if(this.#tickPosition===0||this.#tickPosition===2)rect(tick,x,offset+thickness+shift,2,4)
        if(this.#tickPosition===1||this.#tickPosition===2)rect(tick,x,offset-4-shift,2,4)
        if(this.#tickPosition===3)rect(tick,x,Math.trunc(cross/2)-2+shift,2,4)
      }
    }
    rect(this.editable?(hot?hotThumb:thumb):disabledThumb,pos-8,Math.trunc(cross/2)-8+(style.grabber_offset??0),16,16)
  }
}
export class HSlider extends Slider {constructor(){super(false)}}
export class VSlider extends Slider {constructor(){super(true)}}

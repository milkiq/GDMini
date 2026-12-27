import {Control,Signal,fitChildRect,guiDescendantFocused,guiHovered,guiKey,guiScrollTouch,
  invalidateMinSize,leaving} from './control.js'
import {internalActive,internalStep} from './tree.js'
import {Vector2} from './value.js'
import {bounds,compose,inverse} from './affine.js'
import {Container,drawBox,fitControl,Range,sortContainerChildren,type FlatBox} from './ui.js'
import type {Affine,DrawCommand,InputEventKey,PointerEvent2D} from './ports.js'

type BarStyle={scroll?:FlatBox;scroll_focus?:FlatBox;grabber?:FlatBox;grabber_highlight?:FlatBox;grabber_pressed?:FlatBox}
type ScrollStyle={panel?:FlatBox;focus?:FlatBox;scrollbar_h_separation?:number;scrollbar_v_separation?:number}
const rail:FlatBox={margins:[0,0,0,0],color:[.08,.08,.08,.5],radius:3,smooth:true}
const grip:FlatBox={margins:[4,4,4,4],color:[.65,.65,.65,.8],radius:3,smooth:true}
const hot:FlatBox={margins:[4,4,4,4],color:[.92,.92,.92,.95],radius:3,smooth:true}
const focus:FlatBox={margins:[0,0,0,0],edge:[.9,.9,.9,.65],border:1}
const move=/* @__PURE__ */Symbol('move')
const width=(s:FlatBox)=>s.margins[0]+s.margins[2]
const height=(s:FlatBox)=>s.margins[1]+s.margins[3]

export abstract class ScrollBar extends Range {
  readonly scrolling=new Signal(this)
  #vertical:boolean
  #style:BarStyle={}
  #drag?:{index:number;at:number;ratio:number}
  custom_step=-1
  constructor(vertical:boolean){
    super()
    this.#vertical=vertical
    this.step=0
    this.focus_mode=3
    if(vertical)this.size_flags_horizontal=0
    else this.size_flags_vertical=0
    this[guiKey]=event=>this.#key(event)
  }
  get gdmini_ui(){return this.#style}
  set gdmini_ui(style:BarStyle){this.#style=style;this[invalidateMinSize]()}
  get_custom_step(){return this.custom_step}
  set_custom_step(v:number){this.custom_step=v}
  get_minimum_size(){
    const bg=this.#style.scroll??rail,fg=this.#style.grabber??grip
    return this.#vertical?new Vector2(Math.max(width(bg),width(fg)),height(bg)+height(fg)):
      new Vector2(width(bg)+width(fg),Math.max(height(bg),height(fg)))
  }
  #geometry(){
    const vertical=this.#vertical,bg=this.#style.scroll??rail,fg=this.#style.grabber??grip
    const range=this.max_value-this.min_value,min=vertical?height(fg):width(fg)
    const track=Math.max(0,(vertical?this.size.y-height(bg):this.size.x-width(bg))-min)
    const start=bg.margins[vertical?1:0]+track*this.ratio
    const length=range>0?min+track*this.page/range:0
    return {track,start,length}
  }
  [move](to:number){
    const before=this.value
    this.value=to
    if(this.value===before)return false
    this.scrolling.emit()
    return true
  }
  #key(e:InputEventKey){
    if(!e.pressed)return
    const step=this.custom_step>=0?this.custom_step:this.step
    if(e.keycode===4194317)this[move](this.min_value)
    else if(e.keycode===4194318)this[move](this.max_value)
    else if(e.keycode===4194323)this[move](this.value-this.page)
    else if(e.keycode===4194324)this[move](this.value+this.page)
    else if(e.keycode===(this.#vertical?4194320:4194319))this[move](this.value-step)
    else if(e.keycode===(this.#vertical?4194322:4194321))this[move](this.value+step)
    else return
    this.accept_event()
  }
  override [leaving](){this.#drag=undefined;super[leaving]()}
  override nativeGuiInput(event:PointerEvent2D){
    if('emulated' in event?event.emulated:event.emulatesMouse)return
    if('button_index' in event&&event.button_index!==1){
      if(event.pressed&&(event.button_index===4||event.button_index===5)){
        const change=(this.page?this.page/8:(this.max_value-this.min_value)/16)*event.factor
        this[move](this.value+(event.button_index===4?-1:1)*Math.max(change,this.step))
        this.accept_event()
      }
      return
    }
    const {start,length,track}=this.#geometry()
    const at=this.#vertical?event.position.y:event.position.x,drag=this.#drag
    if('relative' in event){
      if(drag?.index===event.index&&track>0)
        this[move](this.min_value+(drag.ratio+(at-drag.at)/track)*(this.max_value-this.min_value))
    }else if(event.pressed){
      if(drag)return
      if(at<start)this[move](this.value-this.page)
      else if(at>start+length)this[move](this.value+this.page)
      else this.#drag={index:event.index,at,ratio:this.ratio}
    }else if(drag?.index===event.index)this.#drag=undefined
    this.accept_event()
  }
  drawCommands(m:Affine,out:DrawCommand[]){
    const {start,length}=this.#geometry(),s=this.#style
    drawBox(out,m,this.size,(this.has_focus(true)?s.scroll_focus:undefined)??s.scroll??rail)
    if(length<=0)return
    const fg=(this.#drag?s.grabber_pressed:this[guiHovered]?s.grabber_highlight:undefined)??
      (this.#drag||this[guiHovered]?hot:s.grabber??grip)
    const pos=this.#vertical?new Vector2(0,start):new Vector2(start,0)
    const size=this.#vertical?new Vector2(this.size.x,length):new Vector2(length,this.size.y)
    drawBox(out,compose(m,[1,0,0,1,pos.x,pos.y]),size,fg)
  }
}
export class HScrollBar extends ScrollBar {constructor(){super(false)}}
export class VScrollBar extends ScrollBar {constructor(){super(true)}}

function shown(mode:number,content:number,space:number){
  return mode===2||((mode===1||mode===4||mode===5)&&content>space)
}
const marginDefault=[0,0,0,0] as const
export class ScrollContainer extends Container {
  readonly scroll_started=new Signal(this)
  readonly scroll_ended=new Signal(this)
  readonly #h=new HScrollBar()
  readonly #v=new VScrollBar()
  #style:ScrollStyle={}
  #modeX=1
  #modeY=1
  #page=new Vector2()
  #motion?:{index:number;start:Vector2;at:Vector2;last:Vector2;moving:boolean;released:boolean;speed:Vector2}
  follow_focus=false
  draw_focus_border=false
  scroll_horizontal_by_default=false
  scroll_deadzone=0
  constructor(){
    super()
    this.clip_contents=true
    this.#h.name='_h_scroll'
    this.#v.name='_v_scroll'
    for(const bar of [this.#h,this.#v]){
      bar.focus_mode=0
      bar.visible=false
      bar.value_changed.connect(()=>this.queue_sort())
      this.add_child(bar,false,2)
    }
    this[guiScrollTouch]=(e,target)=>this.#touch(e,target)
    this[guiDescendantFocused]=control=>{if(this.follow_focus)this.ensure_control_visible(control)}
  }
  get gdmini_ui(){return this.#style}
  set gdmini_ui(style:ScrollStyle){this.#style=style;this.#reflow()}
  #reflow(){this[invalidateMinSize]();this.queue_sort()}
  get horizontal_scroll_mode(){return this.#modeX}
  set horizontal_scroll_mode(mode:number){
    if(!Number.isInteger(mode)||mode<0||mode>5)throw RangeError('Invalid horizontal scroll mode')
    this.#modeX=mode
    this.#reflow()
  }
  get vertical_scroll_mode(){return this.#modeY}
  set vertical_scroll_mode(mode:number){
    if(!Number.isInteger(mode)||mode<0||mode>5)throw RangeError('Invalid vertical scroll mode')
    this.#modeY=mode
    this.#reflow()
  }
  get scroll_horizontal(){return Math.trunc(this.#h.value)}
  set scroll_horizontal(value:number){this.#h.value=Math.trunc(value);this.#cancel()}
  get scroll_vertical(){return Math.trunc(this.#v.value)}
  set scroll_vertical(value:number){this.#v.value=Math.trunc(value);this.#cancel()}
  get scroll_horizontal_custom_step(){return this.#h.custom_step}
  set scroll_horizontal_custom_step(v:number){this.#h.custom_step=v}
  get scroll_vertical_custom_step(){return this.#v.custom_step}
  set scroll_vertical_custom_step(v:number){this.#v.custom_step=v}
  set_h_scroll(v:number){this.scroll_horizontal=v}
  get_h_scroll(){return this.scroll_horizontal}
  set_v_scroll(v:number){this.scroll_vertical=v}
  get_v_scroll(){return this.scroll_vertical}
  set_horizontal_scroll_mode(v:number){this.horizontal_scroll_mode=v}
  get_horizontal_scroll_mode(){return this.horizontal_scroll_mode}
  set_vertical_scroll_mode(v:number){this.vertical_scroll_mode=v}
  get_vertical_scroll_mode(){return this.vertical_scroll_mode}
  set_horizontal_custom_step(v:number){this.scroll_horizontal_custom_step=v}
  get_horizontal_custom_step(){return this.scroll_horizontal_custom_step}
  set_vertical_custom_step(v:number){this.scroll_vertical_custom_step=v}
  get_vertical_custom_step(){return this.scroll_vertical_custom_step}
  get_h_scroll_bar(){return this.#h}
  get_v_scroll_bar(){return this.#v}
  set_scroll_horizontal_by_default(v:boolean){this.scroll_horizontal_by_default=v}
  is_scroll_horizontal_by_default(){return this.scroll_horizontal_by_default}
  set_deadzone(v:number){this.scroll_deadzone=v}
  get_deadzone(){return this.scroll_deadzone}
  set_follow_focus(v:boolean){this.follow_focus=v}
  is_following_focus(){return this.follow_focus}
  set_draw_focus_border(v:boolean){this.draw_focus_border=v}
  get_draw_focus_border(){return this.draw_focus_border}
  #content(){
    const children:Control[]=[]
    let x=0,y=0
    for(const c of this.get_children()){
      if(!(c instanceof Control)||c.top_level||!c.visible)continue
      children.push(c)
      const min=c.get_combined_minimum_size()
      x=Math.max(x,min.x)
      y=Math.max(y,min.y)
    }
    return {x,y,children}
  }
  #barSpace(){
    const w=this.#v.get_minimum_size().x+(this.#style.scrollbar_h_separation??0)
    const h=this.#h.get_minimum_size().y+(this.#style.scrollbar_v_separation??0)
    return new Vector2(this.#v.visible||this.#modeY===4?w:0,this.#h.visible||this.#modeX===4?h:0)
  }
  get_minimum_size(){
    const {x,y}=this.#content(),bar=this.#barSpace()
    const [l,t,r,b]=this.#style.panel?.margins??marginDefault
    return new Vector2(l+r+(!this.#modeX||this.#modeX===5?x+bar.x:0),
      t+b+(!this.#modeY||this.#modeY===5?y+bar.y:0))
  }
  [sortContainerChildren](){
    const {x,y,children}=this.#content(),h=this.#h,v=this.#v
    const [l,t,r,b]=this.#style.panel?.margins??marginDefault
    const w=Math.max(0,this.size.x-l-r),height=Math.max(0,this.size.y-t-b)
    h.visible=shown(this.#modeX,x,w)
    v.visible=shown(this.#modeY,y,height)
    const hs=h.get_minimum_size().y,vs=v.get_minimum_size().x
    const space=this.#barSpace()
    this.#page=new Vector2(Math.max(0,w-space.x),Math.max(0,height-space.y))
    h.max_value=x
    h.page=Math.max(0,w-(v.visible?vs:0))
    v.max_value=y
    v.page=Math.max(0,height-(h.visible?hs:0))
    h[fitChildRect](l,t+height-hs,Math.max(0,w-(v.visible?vs:0)),hs)
    v[fitChildRect](l+w-vs,t,vs,Math.max(0,height-(h.visible?hs:0)))
    for(const child of children){
      const min=child.get_combined_minimum_size()
      fitControl(child,Math.floor(l-this.scroll_horizontal),Math.floor(t-this.scroll_vertical),
        child.size_flags_horizontal&2?Math.max(min.x,this.#page.x):min.x,
        child.size_flags_vertical&2?Math.max(min.y,this.#page.y):min.y)
    }
  }
  ensure_control_visible(control:Control){
    let parent=control.get_parent()
    while(parent&&parent!==this)parent=parent.get_parent()
    if(!parent||!this.is_inside_tree()||!control.is_visible_in_tree())return
    const rect=bounds(compose(inverse(this.screenMatrix()),control.screenMatrix()),control.size)
    const [l,t]=this.#style.panel?.margins??marginDefault
    const amount=(origin:number,extent:number,page:number)=>Math.min(origin,Math.max(0,origin+extent-page))
    if(this.#modeX)this.scroll_horizontal+=amount(rect[0]-l,rect[2],this.#page.x)
    if(this.#modeY)this.scroll_vertical+=amount(rect[1]-t,rect[3],this.#page.y)
  }
  override nativeGuiInput(e:PointerEvent2D){
    if(!('button_index' in e)||!e.pressed||e.button_index<4||e.button_index>7)return
    const swap=!!e.modifiers.shift!==this.scroll_horizontal_by_default
    const x=this.#h.visible||this.#modeX===3,y=this.#v.visible||this.#modeY===3
    if(!x&&!y)return
    const horizontal=e.button_index>=6?(this.#modeY===0||!swap)&&x:(this.#modeX!==0&&swap)||!y
    const target=horizontal?this.#h:this.#v
    const amount=target.page/8*e.factor*(e.button_index%2===0?-1:1)
    if(target[move](target.value+amount))this.accept_event()
  }
  #cancel(){
    const moving=this.#motion?.moving
    this.#motion=undefined
    if(moving)this.scroll_ended.emit()
  }
  #touch(e:PointerEvent2D,target:Control){
    if(target===this.#h||target===this.#v)return false
    if(!('relative' in e)&&e.pressed){
      if(this.#motion&&!this.#motion.released)return false
      this.#cancel()
      const at=new Vector2(this.#h.value,this.#v.value)
      this.#motion={index:e.index,at,start:e.position,last:at,moving:false,released:false,speed:new Vector2()}
      return false
    }
    const drag=this.#motion
    if(!drag||drag.index!==e.index)return false
    if('relative' in e){
      const dx=this.#modeX&&this.#h.max_value>this.#h.page?drag.start.x-e.position.x:0
      const dy=this.#modeY&&this.#v.max_value>this.#v.page?drag.start.y-e.position.y:0
      if(!drag.moving){
        if(Math.max(Math.abs(dx),Math.abs(dy))<=Math.max(0,this.scroll_deadzone))return false
        drag.moving=true
        this.scroll_started.emit()
        if(this.#motion!==drag)return true
      }
      this.#h[move](drag.at.x+dx)
      this.#v[move](drag.at.y+dy)
    }else{
      drag.released=true
      if(e.canceled||!drag.speed.length())this.#cancel()
    }
    return drag.moving
  }
  [internalActive](physics:boolean){return !physics&&!!this.#motion?.moving}
  [internalStep](_physics:boolean,delta:number){
    const drag=this.#motion
    if(!drag||delta<=0)return
    if(!drag.released){
      const pos=new Vector2(this.#h.value,this.#v.value)
      drag.speed=pos.minus(drag.last).times(1/delta)
      drag.last=pos
      return
    }
    const coast=(bar:ScrollBar,speed:number)=>{
      if(!speed||!bar[move](bar.value+delta*speed))return 0
      return Math.sign(speed)*Math.max(0,Math.abs(speed)-1000*delta)
    }
    drag.speed=new Vector2(coast(this.#h,drag.speed.x),coast(this.#v,drag.speed.y))
    if(!drag.speed.length())this.#cancel()
  }
  override [leaving](){this.#cancel();super[leaving]()}
  drawCommands(m:Affine,out:DrawCommand[]){
    if(this.#style.panel)drawBox(out,m,this.size,this.#style.panel)
    if(this.draw_focus_border&&this.has_focus(true))drawBox(out,m,this.size,this.#style.focus??focus)
  }
}

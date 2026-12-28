import {Control,displayText,guiFocusLost,guiHit,guiHovered,guiKey,invalidateMinSize,translationChanged} from './control.js'
import {Signal,watchDispose} from './object.js'
import {Resource} from './resource.js'
import {typedArray} from './collection-tags.js'
import type {BitMap} from './bit-map.js'
import {hasMounted,leaving,nativeShortcut,nodeViewport,type SceneTreeTimer} from './tree.js'
import type {Shortcut} from './shortcut.js'
import {Color,Vector2} from './value.js'
import {compose} from './affine.js'
import {alignment, fontLineHeight, hostFont, paintRun, shape, type RGBA, type TextStyle, type FontRun} from './font.js'
import {drawBox, type FlatBox} from './ui.js'
import {cropSprite} from './sprite-region.js'
import type {Affine,DrawCommand,InputEvent,PointerEvent2D,Texture} from './ports.js'

declare const GDMINI_GUI_FOCUS:boolean
declare const GDMINI_NODE_DUPLICATE:boolean
export type ButtonStyle=TextStyle & {
  initialFont?:TextStyle['font']
  normal?:FlatBox; pressed?:FlatBox; disabled?:FlatBox; hover?:FlatBox; hover_pressed?:FlatBox; focus?:FlatBox
  font_pressed_color?:RGBA; font_disabled_color?:RGBA; font_hover_color?:RGBA
  font_focus_color?:RGBA; font_hover_pressed_color?:RGBA
  icon_normal_color?:RGBA;icon_pressed_color?:RGBA;icon_disabled_color?:RGBA
  icon_focus_color?:RGBA;icon_hover_color?:RGBA;icon_hover_pressed_color?:RGBA
  h_separation?:number; check_v_offset?:number; icon_max_width?:number
  checkbox_checked_color?:RGBA; checkbox_unchecked_color?:RGBA
  button_checked_color?:RGBA; button_unchecked_color?:RGBA
}
export const buttonAccessory=/* @__PURE__ */Symbol('buttonAccessory')
type Accessory={width:number;height:number;left:boolean;box:FlatBox;alwaysSpace?:boolean}
const members=/* @__PURE__ */Symbol('members')
const choose=/* @__PURE__ */Symbol('choose')
export class ButtonGroup extends Resource {
  readonly pressed=new Signal<[BaseButton]>(this)
  readonly [members]=new Set<BaseButton>()
  constructor(path='',public allow_unpress=false){super(path)}
  get_pressed_button(){
    for(const button of this[members])if(button.is_pressed())return button
    return null
  }
  get_buttons(){return typedArray(Array.from(this[members]),'BaseButton')}
  set_allow_unpress(v:boolean){this.allow_unpress=v}
  is_allow_unpress(){return this.allow_unpress}
  override duplicate(){return new ButtonGroup('',this.allow_unpress)}
  [choose](button:BaseButton){
    // A toggled listener can free or reassign another member during dispatch.
    for(const other of Array.from(this[members]))
      if(other!==button&&other.button_group===this)other.set_pressed(false)
    if(button.button_group===this)this.pressed.emit(button)
  }
}

declare const GDMINI_BUTTON_SHORTCUT:boolean
const shortcutFlash=/* @__PURE__ */ Symbol('shortcutFlash')
abstract class ShortcutButton extends Control {
  abstract press():void
  [shortcutFlash]:SceneTreeTimer|null=null
  #shortcut:Shortcut|null=null
  shortcut_feedback=true
  get shortcut(){return this.#shortcut}
  set shortcut(value:Shortcut|null){
    if(value===this.#shortcut)return
    this.#shortcut=value
    this.set_process_shortcut_input(value!==null)
  }
  get_shortcut(){return this.shortcut}
  set_shortcut(value:Shortcut|null){this.shortcut=value}
  is_shortcut_feedback(){return this.shortcut_feedback}
  set_shortcut_feedback(value:boolean){this.shortcut_feedback=value}
  [nativeShortcut](event:InputEvent){
    if(!event.is_pressed()||!this.is_visible_in_tree()||event.is_echo()||!this.shortcut?.matches_event(event))return
    const viewport=nodeViewport(this)
    this.press()
    viewport?.set_input_as_handled()
    if(this.shortcut_feedback&&this.is_inside_tree()){
      const timer=this[shortcutFlash]
      if(timer)timer.time_left=0.2
      else{
        const feedback=this[shortcutFlash]=this.get_tree().create_timer(0.2,false,false,true)
        feedback.timeout.connect(()=>{this[shortcutFlash]=null})
      }
    }
  }
}
const ButtonBase=(typeof GDMINI_BUTTON_SHORTCUT==='undefined'||GDMINI_BUTTON_SHORTCUT?ShortcutButton:Control) as typeof ShortcutButton
export abstract class BaseButton extends ButtonBase {
  constructor(){
    super()
    if(typeof GDMINI_GUI_FOCUS==='undefined'||GDMINI_GUI_FOCUS){
      this.focus_mode=2
      this[guiFocusLost]=()=>this.#release()
      this[guiKey]=event=>{
        if(this.disabled||event.echo||!event.is_action('ui_accept',true))return
        this.#act(-2,event.pressed,true)
      }
    }
  }
  readonly pressed=new Signal(this)
  readonly toggled=new Signal<[boolean]>(this)
  readonly button_down=new Signal(this)
  readonly button_up=new Signal(this)
  #disabled=false
  #toggle=false
  #on=false
  #touch:number|null=null
  #inside=false
  #down=false
  #action=1
  #mouse=0
  #group:ButtonGroup|null=null
  #observed=false
  button_mask=1
  keep_pressed_outside=false
  set_button_mask(value:number){this.button_mask=value}
  get_button_mask(){return this.button_mask}
  set_keep_pressed_outside(v:boolean){this.keep_pressed_outside=v}
  is_keep_pressed_outside(){return this.keep_pressed_outside}
  is_hovered(){return this[guiHovered]}
  get button_group(){return this.#group}
  set button_group(group:ButtonGroup|null){
    this.#group?.[members].delete(this)
    this.#group=group
    if(!group)return
    group[members].add(this)
    // Removed nodes remain members. Only disposal or reassignment unlinks.
    if(!this.#observed){
      this.#observed=true
      watchDispose(this,()=>{this.button_group=null})
    }
  }
  set_button_group(v:ButtonGroup|null){this.button_group=v}
  get_button_group(){return this.button_group}
  get disabled(){return this.#disabled}
  set disabled(v:boolean){
    if(v===this.#disabled)return
    this.#disabled=v
    if(v)this.#release()
    this[invalidateMinSize]()
  }
  set_disabled(v:boolean){this.disabled=v}
  is_disabled(){return this.disabled}
  get toggle_mode(){return this.#toggle}
  set toggle_mode(v:boolean){
    if(!v)this.set_pressed(false)
    this.#toggle=v
  }
  set_toggle_mode(v:boolean){this.toggle_mode=v}
  is_toggle_mode(){return this.toggle_mode}
  get button_pressed(){return this.toggle_mode?this.#on:this.#touch!==null}
  set button_pressed(v:boolean){this.set_pressed(v)}
  set_pressed_no_signal(v:boolean){if(this.toggle_mode)this.#on=v}
  set_pressed(v:boolean){
    if(this.toggle_mode&&v!==this.#on){
      this.set_pressed_no_signal(v)
      if(v)this.#group?.[choose](this)
      this.#notifyToggle()
    }
  }
  is_pressed(){return this.button_pressed}
  get action_mode(){return this.#action}
  set action_mode(v:number){
    if(v!==0&&v!==1)throw RangeError('Unsupported button action mode')
    this.#action=v
  }
  set_action_mode(v:number){this.action_mode=v}
  get_action_mode(){return this.action_mode}
  get_draw_mode(){
    if(this.disabled)return 3
    if((typeof GDMINI_BUTTON_SHORTCUT==='undefined'||GDMINI_BUTTON_SHORTCUT)&&this[shortcutFlash])return 4
    if(this.#touch===null&&this[guiHovered])return this.#on?4:2
    return this.#on!==(this.#touch!==null&&(this.#inside||this.keep_pressed_outside))?1:0
  }
  _pressed():void{}
  _toggled(_on:boolean):void{}
  #notifyToggle(){
    if(this.disabled)return
    const on=this.#on
    this._toggled(on)
    this.toggled.emit(on)
  }
  press(){
    if(this.disabled)return
    if(this.toggle_mode){
      this.#on=!this.#on||!!this.#group&&!this.#group.allow_unpress
      this.#group?.[choose](this)
      this.#notifyToggle()
    }
    if(!this.disabled){this._pressed();this.pressed.emit()}
  }
  #release(){
    this.#mouse=0
    this.#touch=null
    this.#inside=false
    if(this.#down){this.#down=false;this.button_up.emit()}
  }
  nativeGuiInput(event:PointerEvent2D){
    // Both events reach gui_input. Activate on the original so a script can
    // still accept the touch after observing its emulated mouse event.
    if(this.disabled||('emulated' in event?event.emulated:event.emulatesMouse))return
    if('button_index' in event){
      if(event.pressed){
        if(!(this.button_mask&(1<<(event.button_index-1)))||this.#mouse)return
        this.#mouse=event.button_index
      }else if(event.button_index!==this.#mouse)return
      else this.#mouse=0
    }
    if(!this.is_visible_in_tree()){this.#touch=null;this.#down=false;this.#inside=false;return}
    if('relative' in event){
      if(this.#touch===event.index)this.#inside=this[guiHit](event.position)
      return
    }
    // A PASS child can extend outside the BaseButton's own rectangle.
    // Godot arms a mouse press on the whole hovered ancestry. Motion updates
    // pressing_inside and release consumes that state without another hit test.
    const inside=event.pressed?(!!this[guiHovered]||!('button_index' in event)&&this[guiHit](event.position)):
      !event.canceled&&this.#inside
    if(event.pressed&&!inside&&!('button_index' in event)&&this.#touch===null){
      // Screen touches retain the attempt even when only the child was
      // hit, but do not emit button_down until the ordinary activation path.
      this.#touch=event.index;this.#inside=false
      return
    }
    this.#act(event.index,event.pressed,inside)
  }
  #act(index:number,pressed:boolean,inside:boolean){
    if(pressed){
      if(this.#touch!==null||!inside)return
      this.#touch=index
      this.#inside=true
      if(!this.#down){this.#down=true;this.button_down.emit()}
      if(this.#touch!==index||this.action_mode!==0)return
      // The stock press-mode toggle finishes on the press itself.
      if(this.toggle_mode)this.#touch=null
      this.press()
    }else if(this.#touch===index){
      if(inside&&this.action_mode===1)this.press()
      this.#release()
    }else if(this.#touch===null&&this.#down&&this.toggle_mode&&this.action_mode===0){
      this.#release()
    }
  }
  [leaving](){
    this.#touch=null;this.#down=false;this.#inside=false;this.#mouse=0
    super[leaving]()
  }
}

export class Button extends BaseButton {
  #style:ButtonStyle
  get gdmini_ui(){return this.#style}
  set gdmini_ui(v:ButtonStyle){
    this.#style=v
    this.#cache=undefined
    this[invalidateMinSize]()
  }
  constructor(style:ButtonStyle={font:hostFont}){super();this.#style=style}
  flat=false
  #text=''
  #alignment=1
  #icon:Texture|null=null
  #iconAlignment=0
  #iconVertical=1
  #expandIcon=false
  #cache?:{style:ButtonStyle;run:FontRun}
  override [translationChanged](){this.#cache=undefined;this[invalidateMinSize]()}
  get text(){return this.#text}
  set text(value:string){
    if(typeof value!=='string'||/[\r\n\t]/.test(value))throw RangeError('Unsupported button text')
    if(value!==this.#text){this.#text=value;this.#cache=undefined;this[invalidateMinSize]()}
  }
  set_text(v:string){this.text=v}
  get_text(){return this.text}
  set_flat(v:boolean){this.flat=v}
  is_flat(){return this.flat}
  get alignment(){return this.#alignment}
  set alignment(v:number){this.#alignment=alignment(v)}
  set_text_alignment(v:number){this.alignment=v}
  get_text_alignment(){return this.alignment}
  get icon(){return this.#icon}
  set icon(v:Texture|null){this.#icon=v;this[invalidateMinSize]()}
  get icon_alignment(){return this.#iconAlignment}
  set icon_alignment(v:number){this.#iconAlignment=alignment(v);this[invalidateMinSize]()}
  get vertical_icon_alignment(){return this.#iconVertical}
  set vertical_icon_alignment(v:number){this.#iconVertical=alignment(v);this[invalidateMinSize]()}
  get expand_icon(){return this.#expandIcon}
  set expand_icon(v:boolean){this.#expandIcon=v;this[invalidateMinSize]()}
  set_button_icon(v:Texture|null){this.icon=v}
  get_button_icon(){return this.icon}
  set_icon_alignment(v:number){this.icon_alignment=v}
  get_icon_alignment(){return this.icon_alignment}
  set_vertical_icon_alignment(v:number){this.vertical_icon_alignment=v}
  get_vertical_icon_alignment(){return this.vertical_icon_alignment}
  set_expand_icon(v:boolean){this.expand_icon=v}
  is_expand_icon(){return this.expand_icon}
  get [buttonAccessory]():Accessory|undefined{return undefined}
  #iconSize(available?:Vector2){
    const icon=this.icon
    if(!icon||!(icon.width>0&&icon.height>0))return new Vector2()
    let ratio=available?Math.max(0,Math.min(available.x/icon.width,available.y/icon.height)):1
    const limit=this.gdmini_ui.icon_max_width
    if(limit&&limit>0)ratio=Math.min(ratio,limit/icon.width)
    return new Vector2(icon.width*ratio,icon.height*ratio)
  }
  #box():FlatBox{
    const mode=this.get_draw_mode()
    const style=this.gdmini_ui
    const custom=mode===3?style.disabled:mode===4?style.hover_pressed??style.pressed:
      mode===1?style.pressed:mode===2?style.hover??style.normal:style.normal
    return custom??this[buttonAccessory]?.box??{margins:[4,4,4,4],color:mode===3?[.1,.1,.1,.3]:
      mode===1||mode===4?[0,0,0,.6]:[.1,.1,.1,.6],radius:3,smooth:true}
  }
  #run(){
    const style=this.gdmini_ui
    if(this.#cache?.style===style)return this.#cache.run
    const run=shape(style.font,displayText(this,this.text),style.font_size)
    this.#cache={style,run}
    return run
  }
  get_minimum_size(){
    if((typeof GDMINI_NODE_DUPLICATE==='undefined'||GDMINI_NODE_DUPLICATE)&&this.gdmini_ui.initialFont&&!hasMounted(this)){
      const font=this.gdmini_ui.initialFont
      return new Vector2(shape(font,displayText(this,this.text))[0]+8,(this.text?font.height:0)+8)
    }
    const [l,t,r,b]=this.#box().margins
    const gap=Math.max(0,this.gdmini_ui.h_separation??4),extra=this[buttonAccessory]
    let w=this.#run()[0],h=this.text?fontLineHeight(this.gdmini_ui.font,this.gdmini_ui.font_size):0
    if(this.icon&&!this.expand_icon){
      const icon=this.#iconSize()
      h=this.vertical_icon_alignment===1?Math.max(h,icon.y):h+icon.y
      w=this.icon_alignment===1?Math.max(w,icon.x):w+icon.x+(this.text?gap:0)
    }
    if(extra){
      w+=extra.width+(w>0||extra.alwaysSpace?gap:0)
      h=Math.max(h,extra.height)
    }
    return new Vector2(l+w+r,t+h+b)
  }
  drawCommands(m:Affine,out:DrawCommand[]){
    const style=this.gdmini_ui,mode=this.get_draw_mode(),box=this.#box()
    const size=this.size
    if(!this.flat)drawBox(out,m,size,box)
    const focused=(typeof GDMINI_GUI_FOCUS==='undefined'||GDMINI_GUI_FOCUS)&&this.has_focus(true)
    if(focused&&style.focus)drawBox(out,m,size,style.focus)
    if(!this.text&&!this.icon)return
    let [l,t,r,b]=box.margins
    const run=this.#run()
    const extra=this[buttonAccessory],gap=style.h_separation??4
    if(extra){
      if(extra.left)l+=extra.width+gap
      else r+=extra.width+gap
    }
    if(this.icon){
      const sep=this.text?gap:0
      const roomW=size.x-l-r-(this.icon_alignment===1?0:run[0]+sep)
      const roomH=size.y-t-b-(this.vertical_icon_alignment===1||!this.text?0:fontLineHeight(style.font,style.font_size))
      const icon=this.#iconSize(this.expand_icon?new Vector2(roomW,roomH):undefined)
      const x=l+Math.floor((size.x-l-r-icon.x)*this.icon_alignment/2)
      const y=t+Math.floor((size.y-t-b-icon.y)*this.vertical_icon_alignment/2)
      const tint:RGBA|undefined=mode===3?style.icon_disabled_color??[1,1,1,.4]:mode===4?style.icon_hover_pressed_color:
        mode===1?style.icon_pressed_color:mode===2?style.icon_hover_color:focused?style.icon_focus_color:style.icon_normal_color
      if(icon.x&&icon.y)out.push({kind:'image',texture:this.icon,transform:m,offset:new Vector2(x,y),size:icon,
        tint:tint?new Color(...tint):undefined})
      if(this.icon_alignment===0)l+=icon.x+sep
      else if(this.icon_alignment===2)r+=icon.x+sep
      if(this.vertical_icon_alignment===0)t+=icon.y
      else if(this.vertical_icon_alignment===2)b+=icon.y
      if(!this.text)return
    }
    const width=size.x-l-r
    const layout=Math.ceil(Math.max(1,width))
    const x=l+(this.alignment===1?(width-layout)/2+Math.floor((layout-run[0])/2):
      this.alignment===2?layout-run[0]:0)
    const y=t+(size.y-t-b-fontLineHeight(style.font,style.font_size))/2
    const color:RGBA=mode===3?style.font_disabled_color??[.875,.875,.875,.5]:
      mode===4?style.font_hover_pressed_color??style.font_pressed_color??[1,1,1,1]:
      mode===1?style.font_pressed_color??[1,1,1,1]:mode===2?style.font_hover_color??[.95,.95,.95,1]:
      focused?style.font_focus_color??style.font_color??[.875,.875,.875,1]:
      style.font_color??[.875,.875,.875,1]
    const outline=style.outline_size??style.font?.outlineSize??0
    if(outline>0)paintRun(out,m,style.font,run,x,y,style.font_outline_color??[0,0,0,1],true,Infinity,style.font_size,outline)
    paintRun(out,m,style.font,run,x,y,color,false,Infinity,style.font_size)
  }
}

const checkBox:Accessory={width:16,height:16,left:true,box:{margins:[4,4,4,4]}}
const checkButton:Accessory={width:32,height:16,left:false,box:{margins:[6,4,6,4]}}
abstract class Check extends Button {
  constructor(style:ButtonStyle={font:hostFont}){
    super(style)
    this.toggle_mode=true
    this.alignment=0
  }
  override drawCommands(m:Affine,out:DrawCommand[]){
    super.drawCommands(m,out)
    const extra=this[buttonAccessory]!,style=this.gdmini_ui
    const [l,,r]=style.normal?.margins??extra.box.margins
    const x=extra.left?l:this.size.x-r-extra.width
    const y=Math.floor((this.size.y-extra.height)/2)+(style.check_v_offset??0)
    const on=this.button_pressed
    const tint=extra.left?(on?style.checkbox_checked_color:style.checkbox_unchecked_color):
      (on?style.button_checked_color:style.button_unchecked_color)
    const [red,green,blue,a]=tint??[.9,.9,.9,1]
    const ink:RGBA=[red,green,blue,this.disabled?a*.4:a]
    const m2=compose(m,[1,0,0,1,x,y])
    drawBox(out,m2,new Vector2(extra.width,extra.height),{margins:[0,0,0,0],radius:extra.left&&!this.button_group?3:8,
      smooth:true,edge:ink,border:2,color:[.12,.12,.12,a*.72]})
    if(extra.left){
      if(on&&this.button_group){
        drawBox(out,compose(m2,[1,0,0,1,4,4]),new Vector2(8,8),
          {margins:[0,0,0,0],radius:4,color:ink,smooth:true})
      }else if(on){
        const mark=compose(m2,[.707,.707,-.707,.707,4,7])
        drawBox(out,mark,new Vector2(6,2),{margins:[0,0,0,0],color:ink})
        drawBox(out,compose(mark,[1,0,0,1,4,-8]),new Vector2(2,8),{margins:[0,0,0,0],color:ink})
      }
    }else drawBox(out,compose(m2,[1,0,0,1,on?19:3,3]),new Vector2(10,10),
      {margins:[0,0,0,0],radius:5,color:ink,smooth:true})
  }
}
export class CheckBox extends Check {override get [buttonAccessory](){return checkBox}}
export class CheckButton extends Check {override get [buttonAccessory](){return checkButton}}

export class TextureButton extends BaseButton {
  #texNormal:Texture|null=null
  #texPressed:Texture|null=null
  #texDisabled:Texture|null=null
  #texHover:Texture|null=null
  #ignoreSize=false
  #mask:BitMap|null=null
  texture_focused:Texture|null=null
  get texture_normal(){return this.#texNormal}
  set texture_normal(t:Texture|null){if(this.#texNormal===t)return;this.#texNormal=t;this[invalidateMinSize]()}
  get texture_pressed(){return this.#texPressed}
  set texture_pressed(t:Texture|null){if(this.#texPressed===t)return;this.#texPressed=t;this[invalidateMinSize]()}
  get texture_disabled(){return this.#texDisabled}
  set texture_disabled(t:Texture|null){this.#texDisabled=t}
  get texture_hover(){return this.#texHover}
  set texture_hover(t:Texture|null){if(this.#texHover===t)return;this.#texHover=t;this[invalidateMinSize]()}
  get ignore_texture_size(){return this.#ignoreSize}
  set ignore_texture_size(v:boolean){if(this.#ignoreSize===v)return;this.#ignoreSize=v;this[invalidateMinSize]()}
  flip_h=false
  flip_v=false
  get texture_click_mask(){return this.#mask}
  set texture_click_mask(v:BitMap|null){
    if(this.#mask===v)return;this.#mask=v;this[invalidateMinSize]()
  }
  #stretch=2
  get stretch_mode(){return this.#stretch}
  set stretch_mode(mode:number){
    if(!Number.isInteger(mode)||mode<0||mode>6)throw RangeError('Invalid TextureButton stretch mode')
    this.#stretch=mode
  }
  set_stretch_mode(mode:number){this.stretch_mode=mode}
  get_stretch_mode(){return this.stretch_mode}
  set_texture_normal(t:Texture|null){this.texture_normal=t}
  set_texture_pressed(t:Texture|null){this.texture_pressed=t}
  set_texture_hover(t:Texture|null){this.texture_hover=t}
  set_texture_disabled(t:Texture|null){this.texture_disabled=t}
  set_texture_focused(t:Texture|null){this.texture_focused=t}
  set_click_mask(mask:BitMap|null){this.texture_click_mask=mask}
  get_texture_normal(){return this.texture_normal}
  get_texture_pressed(){return this.texture_pressed}
  get_texture_hover(){return this.texture_hover}
  get_texture_disabled(){return this.texture_disabled}
  get_texture_focused(){return this.texture_focused}
  get_click_mask(){return this.texture_click_mask}
  set_ignore_texture_size(v:boolean){this.ignore_texture_size=v}
  get_ignore_texture_size(){return this.ignore_texture_size}
  set_flip_h(v:boolean){this.flip_h=v}
  set_flip_v(v:boolean){this.flip_v=v}
  is_flipped_h(){return this.flip_h}
  is_flipped_v(){return this.flip_v}
  get_minimum_size(){
    if(this.ignore_texture_size)return new Vector2()
    const t=this.texture_normal??this.texture_pressed??this.texture_hover
    const size=this.#mask?.get_size()
    return t?new Vector2(t.width,t.height):new Vector2(size?.x??0,size?.y??0)
  }
  #geometry(overlay?:Texture){
    const mode=this.get_draw_mode()
    const texture=overlay??(mode===1||mode===4?this.texture_pressed??this.texture_hover:
      mode===3?this.texture_disabled:mode===2?this.texture_hover:null)??this.texture_normal
    const mask=this.#mask?.get_size()
    const w=texture?.width??mask?.x??0,h=texture?.height??mask?.y??0
    const box=this.size
    if(w<=0||h<=0||box.x<=0||box.y<=0)return
    let size=box,offset=new Vector2(),x=0,y=0,sw=w,sh=h
    switch(this.stretch_mode){
      case 2:case 3:
        size=new Vector2(w,h)
        if(this.stretch_mode===3)offset=box.minus(size).times(.5)
        break
      case 4:case 5:{
        const s=Math.min(box.x/w,box.y/h)
        size=new Vector2(w*s,h*s)
        if(this.stretch_mode===5)offset=box.minus(size).times(.5)
        break
      }
      case 6:{
        const s=Math.max(box.x/w,box.y/h)
        sw=Math.min(w,box.x/s);sh=Math.min(h,box.y/s)
        x=(w-sw)/2;y=(h-sh)/2
        break
      }
    }
    return {texture,size,offset,x,y,sw,sh}
  }
  override [guiHit](point:Vector2){
    if(!this.#mask)return super[guiHit](point)
    const {x:w,y:h}=this.#mask.get_size()
    const region=this.#geometry()
    if(!region||!w||!h)return false
    const {size,offset,x,y,sw,sh}=region
    const local=point.minus(offset)
    if(local.x<0||local.y<0||local.x>=size.x||local.y>=size.y)return false
    let u=local.x*w/size.x,v=local.y*h/size.y
    if(this.stretch_mode===1){u=local.x%w;v=local.y%h}
    if(this.stretch_mode===6){u=x+local.x*sw/size.x;v=y+local.y*sh/size.y}
    if(u<0||v<0||u>=w||v>=h)return false
    // Godot uses row-major, least-significant-bit-first BitMap data. Visual
    // flip flags do not transform its click mask.
    return this.#mask.get_bit(Math.floor(u),Math.floor(v))
  }
  drawCommands(transform:Affine,out:DrawCommand[]){
    this.#drawTexture(transform,out)
    if((typeof GDMINI_GUI_FOCUS==='undefined'||GDMINI_GUI_FOCUS)&&this.texture_focused&&this.has_focus(true))
      this.#drawTexture(transform,out,this.texture_focused)
  }
  #drawTexture(transform:Affine,out:DrawCommand[],overlay?:Texture){
    const area=this.#geometry(overlay)
    if(!area?.texture)return
    const {texture,size,offset,x,y,sw,sh}=area
    const flipH=this.flip_h,flipV=this.flip_v
    if(this.stretch_mode===1){
      for(let top=0;top<size.y;top+=sh)for(let left=0;left<size.x;left+=sw){
        const w=Math.min(sw,size.x-left),h=Math.min(sh,size.y-top)
        const tile=w===sw&&h===sh?texture:cropSprite(texture,0,0,w,h,false)
        out.push({kind:'image',texture:tile,transform,offset:new Vector2(left,top),size:new Vector2(w,h),flipH,flipV})
      }
    }else{
      const image=this.stretch_mode===6?cropSprite(texture,x,y,sw,sh,false):texture
      out.push({kind:'image',texture:image,transform,size,offset,flipH,flipV})
    }
  }
}

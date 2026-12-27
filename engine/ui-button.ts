import {Control,guiFocusLost,guiHit,guiHovered,guiKey,invalidateMinSize} from './control.js'
import {Signal} from './object.js'
import {hasMounted,leaving} from './tree.js'
import {Vector2} from './value.js'
import {alignment, fontLineHeight, paintRun, shape, type RGBA, type TextStyle, type FontRun} from './font.js'
import {drawBox, type FlatBox} from './ui.js'
import {cropSprite} from './sprite-region.js'
import type {Affine,DrawCommand,PointerEvent2D,Texture} from './ports.js'

declare const GDMINI_GUI_FOCUS:boolean
declare const GDMINI_NODE_DUPLICATE:boolean
type ButtonStyle=TextStyle & {
  initialFont?:TextStyle['font']
  normal?:FlatBox; pressed?:FlatBox; disabled?:FlatBox; hover?:FlatBox; focus?:FlatBox
  font_pressed_color?:RGBA; font_disabled_color?:RGBA; font_hover_color?:RGBA
}

export abstract class BaseButton extends Control {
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
  get_draw_mode(){return this.disabled?3:this.#on!==(this.#touch!==null&&this.#inside)?1:this[guiHovered]?2:0}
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
      this.#on=!this.#on
      this.#notifyToggle()
    }
    if(!this.disabled){this._pressed();this.pressed.emit()}
  }
  #release(){
    this.#touch=null
    this.#inside=false
    if(this.#down){this.#down=false;this.button_up.emit()}
  }
  nativeGuiInput(event:PointerEvent2D){
    // Both events reach gui_input. Activate on the original so a script can
    // still accept the touch after observing its emulated mouse event.
    if(this.disabled||'button_index' in event&&event.button_index!==1||
       ('emulated' in event?event.emulated:event.emulatesMouse))return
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
    this.#touch=null;this.#down=false;this.#inside=false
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
  constructor(style:ButtonStyle={}){super();this.#style=style}
  flat=false
  #text=''
  #alignment=1
  #cache?:{style:ButtonStyle;run:FontRun}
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
  #box():FlatBox{
    const mode=this.get_draw_mode()
    const style=this.gdmini_ui
    const custom=mode===3?style.disabled:mode===1?style.pressed:mode===2?style.hover??style.normal:style.normal
    return custom??{margins:[4,4,4,4],color:mode===3?[.1,.1,.1,.3]:mode===1?[0,0,0,.6]:[.1,.1,.1,.6],radius:3,smooth:true}
  }
  #run(){
    const style=this.gdmini_ui
    if(this.#cache?.style===style)return this.#cache.run
    const run=shape(style.font,this.text,style.font_size)
    this.#cache={style,run}
    return run
  }
  get_minimum_size(){
    if((typeof GDMINI_NODE_DUPLICATE==='undefined'||GDMINI_NODE_DUPLICATE)&&this.gdmini_ui.initialFont&&!hasMounted(this)){
      const font=this.gdmini_ui.initialFont
      return new Vector2(shape(font,this.text)[0]+8,(this.text?font.height:0)+8)
    }
    const [l,t,r,b]=this.#box().margins
    const h=this.text?fontLineHeight(this.gdmini_ui.font,this.gdmini_ui.font_size):0
    return new Vector2(l+this.#run()[0]+r,t+h+b)
  }
  drawCommands(m:Affine,out:DrawCommand[]){
    const style=this.gdmini_ui,mode=this.get_draw_mode(),box=this.#box()
    const size=this.size
    if(!this.flat)drawBox(out,m,size,box)
    if((typeof GDMINI_GUI_FOCUS==='undefined'||GDMINI_GUI_FOCUS)&&style.focus&&this.has_focus(true))drawBox(out,m,size,style.focus)
    if(!this.text)return
    const [l,t,r,b]=box.margins
    const run=this.#run()
    const width=size.x-l-r
    const layout=Math.ceil(Math.max(1,width))
    const x=l+(this.alignment===1?(width-layout)/2+Math.floor((layout-run[0])/2):
      this.alignment===2?layout-run[0]:0)
    const y=t+(size.y-t-b-fontLineHeight(style.font,style.font_size))/2
    const color:RGBA=mode===3?style.font_disabled_color??[.875,.875,.875,.5]:
      mode===1?style.font_pressed_color??[1,1,1,1]:mode===2?style.font_hover_color??[.95,.95,.95,1]:
      style.font_color??[.875,.875,.875,1]
    const outline=style.outline_size??style.font?.outlineSize??0
    if(outline>0)paintRun(out,m,style.font,run,x,y,style.font_outline_color??[0,0,0,1],true,Infinity,style.font_size,outline)
    paintRun(out,m,style.font,run,x,y,color,false,Infinity,style.font_size)
  }
}

export class TextureButton extends BaseButton {
  #texNormal:Texture|null=null
  #texPressed:Texture|null=null
  #texDisabled:Texture|null=null
  #texHover:Texture|null=null
  #ignoreSize=false
  #mask?:readonly [width:number,height:number,bytes:string]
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
  get gdmini_mask(){return this.#mask}
  set gdmini_mask(v:readonly [width:number,height:number,bytes:string]|undefined){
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
  get_texture_normal(){return this.texture_normal}
  get_texture_pressed(){return this.texture_pressed}
  get_texture_hover(){return this.texture_hover}
  get_texture_disabled(){return this.texture_disabled}
  set_ignore_texture_size(v:boolean){this.ignore_texture_size=v}
  get_ignore_texture_size(){return this.ignore_texture_size}
  set_flip_h(v:boolean){this.flip_h=v}
  set_flip_v(v:boolean){this.flip_v=v}
  is_flipped_h(){return this.flip_h}
  is_flipped_v(){return this.flip_v}
  get_minimum_size(){
    if(this.ignore_texture_size)return new Vector2()
    const t=this.texture_normal??this.texture_pressed??this.texture_hover
    return t?new Vector2(t.width,t.height):new Vector2(this.gdmini_mask?.[0]??0,this.gdmini_mask?.[1]??0)
  }
  #geometry(){
    const mode=this.get_draw_mode()
    const texture=(mode===1?this.texture_pressed??this.texture_hover:mode===3?this.texture_disabled:mode===2?this.texture_hover:null)??this.texture_normal
    const w=texture?.width??this.gdmini_mask?.[0]??0,h=texture?.height??this.gdmini_mask?.[1]??0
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
    if(!this.gdmini_mask)return super[guiHit](point)
    const [w,h,bits]=this.gdmini_mask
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
    const index=Math.floor(v)*w+Math.floor(u),byte=Math.floor(index/8)*2
    return !!(Number.parseInt(bits.slice(byte,byte+2),16)&(1<<(index%8)))
  }
  drawCommands(transform:Affine,out:DrawCommand[]){
    const area=this.#geometry()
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

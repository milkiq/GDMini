import {Range,drawBox,snapRange,type FlatBox} from './ui.js'
import {LineEdit} from './ui-line-edit.js'
import {Timer} from './timer.js'
import {entered,leaving,translationChanged,invalidateMinSize} from './control.js'
import {alive,defer} from './object.js'
import {Vector2} from './value.js'
import {compose} from './affine.js'
import {hostFont,type RGBA,type TextStyle} from './font.js'
import {step_decimals} from './game-math.js'
import {formatSingle} from './script-globals.js'
import {stringNum} from './string-parse.js'
import {spinNumber} from './ui-spin-expression.js'
import type {Affine,DrawCommand,PointerEvent2D} from './ports.js'

declare const GDMINI_TRANSLATION:boolean
type ButtonSide='up'|'down'
type SpinStyle=TextStyle & {
  buttons_width?:number;field_and_buttons_separation?:number;buttons_vertical_separation?:number
  set_min_buttons_width_from_icons?:number;field_and_buttons_separator?:FlatBox;up_down_buttons_separator?:FlatBox
} & Partial<Record<`${ButtonSide}_${''|'hover_'|'pressed_'|'disabled_'}icon_modulate`,RGBA>>
  & Partial<Record<`${ButtonSide}_background${''|'_hovered'|'_pressed'|'_disabled'}`,FlatBox>>
type Side=-1|0|1
type Drag={id:number;origin:Vector2;pressed:Side;active:boolean;base:number;dy:number}

export class SpinBox extends Range {
  readonly #edit=new LineEdit()
  readonly #repeat=new Timer()
  #style:SpinStyle
  #format=''
  #plural=''
  #translate=2
  #prefix=''
  #suffix=''
  #last=''
  #accepted=true
  #cancel=false
  #queued=false
  #hover:Side=0
  #drag?:Drag
  update_on_text_changed=false
  custom_arrow_step=0
  custom_arrow_round=false
  constructor(style:SpinStyle={font:hostFont}){
    super()
    this.#style=style
    this.size_flags_vertical=1
    const field=this.#edit,timer=this.#repeat
    field.mouse_filter=1
    field.theme_type_variation='SpinBoxInnerLineEdit'
    this.add_child(field,false,1)
    field.set_anchors_and_offsets_preset(15)
    this.add_child(timer,false,1)
    this.#styleField()
    field.text_submitted.connect(text=>this.#later(()=>this.#submit(text)))
    field.editing_toggled.connect(on=>this.#later(()=>this.#editing(on)))
    field.gui_input.connect(e=>{
      if('keycode' in e&&e.keycode===4194305&&e.pressed)this.#cancel=true
    })
    field.text_changed.connect(text=>{
      if(this.update_on_text_changed)this.#later(()=>{
        const column=field.caret_column
        this.#accepted=false
        this.#submit(text)
        if(!/^[.,]/.test(text))field.caret_column=column
      })
    })
    field.minimum_size_changed.connect(()=>this[invalidateMinSize]())
    this.changed.connect(()=>this.#refreshSoon())
    this.mouse_exited.connect(()=>{this.#hover=0})
    timer.timeout.connect(()=>{
      if(!this.#drag||this.#drag.active||!this.editable||!this.is_visible_in_tree()){this.#stop();return}
      if(this.#hover)this.#arrow(this.#hover)
      if(timer.one_shot){timer.one_shot=false;timer.start(.075)}
    })
  }
  get gdmini_ui(){return this.#style}
  set gdmini_ui(value:SpinStyle){this.#style=value;this.#styleField();this[invalidateMinSize]()}
  get alignment(){return this.#edit.alignment}
  set alignment(v:number){this.#edit.alignment=v}
  get editable(){return this.#edit.editable}
  set editable(v:boolean){this.#edit.editable=v;if(!v)this.#stop()}
  get select_all_on_focus(){return this.#edit.select_all_on_focus}
  set select_all_on_focus(v:boolean){this.#edit.select_all_on_focus=v}
  get format(){return this.#format}
  set format(v:string){if(v!==this.#format){this.#format=v;this.#update()}}
  get plural_format(){return this.#plural}
  set plural_format(v:string){if(v!==this.#plural){this.#plural=v;this.#update()}}
  get format_auto_translate_mode(){return this.#translate}
  set format_auto_translate_mode(v:number){if(this.#translate!==v){this.#translate=v;this.#update()}}
  get prefix(){return this.#prefix}
  set prefix(v:string){if(this.#prefix!==v){this.#prefix=v;this.#update()}}
  get suffix(){return this.#suffix}
  set suffix(v:string){if(this.#suffix!==v){this.#suffix=v;this.#update()}}
  get_line_edit(){return this.#edit}
  set_horizontal_alignment(v:number){this.alignment=v}
  get_horizontal_alignment(){return this.alignment}
  set_editable(v:boolean){this.editable=v}
  is_editable(){return this.editable}
  set_update_on_text_changed(v:boolean){this.update_on_text_changed=v}
  get_update_on_text_changed(){return this.update_on_text_changed}
  set_select_all_on_focus(v:boolean){this.select_all_on_focus=v}
  is_select_all_on_focus(){return this.select_all_on_focus}
  set_custom_arrow_step(v:number){this.custom_arrow_step=v}
  get_custom_arrow_step(){return this.custom_arrow_step}
  set_custom_arrow_round(v:boolean){this.custom_arrow_round=v}
  is_custom_arrow_rounding(){return this.custom_arrow_round}
  set_format(v:string){this.format=v}
  get_format(){return this.format}
  set_plural_format(v:string){this.plural_format=v}
  get_plural_format(){return this.plural_format}
  set_format_auto_translate_mode(v:number){this.format_auto_translate_mode=v}
  get_format_auto_translate_mode(){return this.format_auto_translate_mode}
  set_prefix(v:string){this.prefix=v}
  get_prefix(){return this.prefix}
  set_suffix(v:string){this.suffix=v}
  get_suffix(){return this.suffix}
  apply(){this.#submit(this.#edit.text)}
  #later(callback:()=>void){
    if(this.is_inside_tree())this[defer](()=>{if(this[alive]&&this.is_inside_tree())callback()})
  }
  #refreshSoon(){
    if(this.#queued||!this.is_inside_tree())return
    this.#queued=true
    this.#later(()=>{this.#queued=false;this.#update(true)})
  }
  #translated(){
    if(this.#translate===2)return this.#format
    if(typeof GDMINI_TRANSLATION==='undefined'||GDMINI_TRANSLATION){
      if(this.#translate===0&&!this.can_auto_translate())return this.#format
      return this.#plural?this.tr_n(this.#format,this.#plural,Math.trunc(this.value)):this.tr(this.#format)
    }
    return this.#plural&&Math.trunc(this.value)!==1?this.#plural:this.#format
  }
  #update(check=false){
    const field=this.#edit
    const raw=stringNum(this.value,this.step===0?16:step_decimals(this.step))
    const numericFormat=!!this.#format&&!this.#format.includes('%s')&&!field.is_editing()
    if(check&&raw===this.#last&&!numericFormat)return
    this.#last=raw
    let text=raw
    if(!field.is_editing()){
      if(this.#format){
        try{
          text=formatSingle(this.#translated(),numericFormat?this.value:raw)
          if(!numericFormat&&this.#plural&&!this.#plural.includes('%s'))text='<Invalid>'
        }catch{text='<Invalid>'}
      }else text=(this.#prefix?this.#prefix+' ':'')+raw+(this.#suffix?' '+this.#suffix:'')
    }
    if(!this.#accepted&&this.update_on_text_changed&&!/[.,]/.test(field.text))text=stringNum(this.value,0)
    if(field.text===text)return
    const column=field.caret_column,from=field.get_selection_from_column(),to=field.get_selection_to_column()
    const selected=field.has_selection()
    field.text=text
    field.caret_column=column
    if(selected)field.select(from,to)
  }
  #submit(input:string){
    if(!input)return
    let text=input
    if(this.update_on_text_changed){
      text=text.replace(/,/g,'.')
      if(text.startsWith('.')){this.#edit.text='0.';this.#edit.caret_column=2;return}
      if(input.endsWith('.'))return
    }
    const n=spinNumber(text)??(text===input?undefined:spinNumber(input))
    if(n!==undefined)this.value=n
    this.#update()
  }
  #editing(on:boolean){
    if(on){
      this.#update()
      if(this.select_all_on_focus&&!this.#drag)this.#edit.select_all()
    }else{
      this.#accepted=true
      if(this.#cancel||!this.#edit.text)this.#update()
      else{
        this.#update(true)
        this.#submit(this.#edit.text)
      }
      this.#cancel=false
    }
  }
  override _value_changed(){this.#refreshSoon()}
  override [translationChanged](){if(this.#translate!==2)this.#update()}
  override [entered](){
    super[entered]()
    this.#edit.offset_right=-this.#buttonsWidth()
    this[invalidateMinSize]()
    this.#update()
  }
  override [leaving](){this.#stop();this.#queued=false;super[leaving]()}
  #buttonWidth(){
    const s=this.#style,w=s.buttons_width??16
    return Math.max(w,w<0||s.set_min_buttons_width_from_icons!==0?16:0)
  }
  #buttonsWidth(){return this.#buttonWidth()+(this.#style.field_and_buttons_separation??2)}
  #styleField(){
    const {font,font_size}=this.#style
    this.#edit.gdmini_ui={...this.#edit.gdmini_ui,font:font??hostFont,font_size}
    if(this.is_inside_tree())this.#edit.offset_right=-this.#buttonsWidth()
  }
  get_minimum_size(){
    const size=this.#edit.get_bound_minimum_size()
    return new Vector2(size.x+(this.is_inside_tree()?this.#buttonsWidth():0),size.y)
  }
  #buttons(){
    const {x,y}=this.size,w=this.#buttonWidth()
    const gap=Math.max(0,Math.min(y,this.#style.buttons_vertical_separation??0))
    const top=Math.floor((y-gap)/2)
    return {x:x-w,w,y,top,bottom:top+gap,gap}
  }
  #hit(point:Vector2):Side{
    const b=this.#buttons()
    if(point.x<b.x||point.x>=b.x+b.w||point.y<0||point.y>=b.y)return 0
    return point.y<b.top?1:point.y>=b.bottom?-1:0
  }
  #arrow(side:Side){
    let step=this.custom_arrow_step||this.step
    if(!this.custom_arrow_round){this.value+=side*step;return}
    if(this.step>0)step=snapRange(step,this.step)
    if(!(step>0))return
    const snap=(x:number)=>this.min_value+snapRange(x-this.min_value,step)
    const rounded=snap(this.value)
    this.value=(rounded-this.value)*side>0?rounded:snap(this.value+side*step)
  }
  #stop(){this.#repeat.stop();this.#drag=undefined}
  override nativeGuiInput(e:PointerEvent2D){
    if(!this.editable||('emulated' in e?e.emulated:e.emulatesMouse))return
    const side=this.#hover=this.#hit(e.position)
    const drag=this.#drag
    if('relative' in e){
      if(!drag||drag.id!==e.index)return
      if(!drag.active){
        if(e.position.minus(drag.origin).length()>2){
          this.#repeat.stop()
          drag.active=true
          drag.base=this.value
        }
      }else{
        drag.dy+=e.relative.y
        const delta=-.01*Math.sign(drag.dy)*Math.abs(drag.dy)**1.8
        this.value=Math.max(this.min_value,Math.min(this.max_value,drag.base+delta*this.step))
      }
      return
    }
    const button='button_index' in e?e.button_index:1
    if(!e.pressed){if(button===1&&e.index===drag?.id)this.#stop();return}
    if((button===4||button===5)&&this.#edit.is_editing()){
      this.value+=this.step*(button===4?1:-1)*('factor' in e?e.factor:1)
      this.accept_event()
      return
    }
    if(!side||drag||(button!==1&&button!==2))return
    this.#accepted=true
    this.#edit.grab_focus(true)
    if(button===2){this.value=side>0?this.max_value:this.min_value;return}
    this.#drag={id:e.index,origin:e.position,pressed:side,active:false,base:this.value,dy:0}
    this.#repeat.one_shot=true
    this.#repeat.start(.6)
    this.#arrow(side)
  }
  drawCommands(m:Affine,out:DrawCommand[]){
    const s=this.#style,b=this.#buttons(),drag=this.#drag
    const box=(x:number,y:number,w:number,h:number,style?:FlatBox)=>{
      if(style&&w>0&&h>0)drawBox(out,compose(m,[1,0,0,1,x,y]),new Vector2(w,h),style)
    }
    const spacing=s.field_and_buttons_separation??2
    box(b.x-spacing,0,spacing,b.y,s.field_and_buttons_separator)
    box(b.x,b.top,b.w,b.gap,s.up_down_buttons_separator)
    for(const side of [1,-1] as const){
      const which=side===1?'up':'down'
      const disabled=!this.editable||(side===1?this.value===this.max_value&&!this.allow_greater:
        this.value===this.min_value&&!this.allow_lesser)
      const state=disabled?'disabled':drag?.active?'':drag?.pressed===side?'pressed':this.#hover===side?'hover':''
      const style=s[(which+'_background'+(state==='hover'?'_hovered':state?'_'+state:'')) as keyof SpinStyle] as FlatBox|undefined
      const color=s[(which+'_'+(state?state+'_':'')+'icon_modulate') as keyof SpinStyle] as RGBA|undefined
      const y=side===1?0:b.bottom,h=side===1?b.top:b.y-b.bottom
      box(b.x,y,b.w,h,style)
      const ink:RGBA=color??(disabled?[.875,.875,.875,.5]:state?[.95,.95,.95,1]:[.875,.875,.875,1])
      const rows=Math.min(5,Math.floor((b.w+1)/2),Math.floor(h))
      for(let i=0;i<rows;i++){
        const w=i*2+1
        box(b.x+Math.floor((b.w-w)/2),y+Math.floor((h-rows)/2)+(side===1?i:rows-i-1),w,1,
          {margins:[0,0,0,0],color:ink})
      }
    }
  }
}

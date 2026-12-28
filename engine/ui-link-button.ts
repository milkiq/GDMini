import {BaseButton,type ButtonStyle} from './ui-button.js'
import {displayText,entered,invalidateMinSize,translationChanged} from './control.js'
import {compose} from './affine.js'
import {fontLineHeight,hostFont,paintRun,shape,type RGBA} from './font.js'
import {trimLabel,type LabelRow} from './ui-label-flow.js'
import {drawBox} from './ui.js'
import {Vector2} from './value.js'
import type {Affine,DrawCommand} from './ports.js'

type LinkStyle=ButtonStyle&{underline_spacing?:number}
const ink:RGBA=[.875,.875,.875,1],hover:RGBA=[.95,.95,.95,1]

export class LinkButton extends BaseButton {
  static readonly UNDERLINE_MODE_ALWAYS=0
  static readonly UNDERLINE_MODE_ON_HOVER=1
  static readonly UNDERLINE_MODE_NEVER=2
  #style:LinkStyle
  #text=''
  #ellipsis='…'
  #overflow=0
  #direction=0
  #row?:LabelRow
  underline=0
  uri=''
  language=''
  structured_text_bidi_override=0
  structured_text_bidi_override_options:unknown[]=[]
  constructor(style:LinkStyle={font:hostFont}){
    super()
    this.#style=style
    this.focus_mode=3
    this.mouse_default_cursor_shape=2
  }
  get gdmini_ui(){return this.#style}
  set gdmini_ui(value:LinkStyle){this.#style=value;this.#invalidate()}
  get text(){return this.#text}
  set text(value:string){if(value!==this.#text){this.#text=value;this.#invalidate()}}
  get ellipsis_char(){return this.#ellipsis}
  set ellipsis_char(value:string){this.#ellipsis=Array.from(value)[0]??''}
  get text_overrun_behavior(){return this.#overflow}
  set text_overrun_behavior(v:number){this.#overflow=v;this[invalidateMinSize]()}
  get text_direction(){return this.#direction}
  set text_direction(v:number){if(v>=-1&&v<=3)this.#direction=v}
  override get disabled(){return super.disabled}
  override set disabled(value:boolean){super.disabled=value;this.refreshCursor()}
  override get_cursor_shape(at?:Vector2){return this.disabled?0:super.get_cursor_shape(at)}
  set_text(value:string){this.text=value}
  get_text(){return this.text}
  set_uri(value:string){this.uri=value}
  get_uri(){return this.uri}
  set_underline_mode(v:number){this.underline=v}
  get_underline_mode(){return this.underline}
  set_text_overrun_behavior(v:number){this.text_overrun_behavior=v}
  get_text_overrun_behavior(){return this.text_overrun_behavior}
  set_ellipsis_char(value:string){this.ellipsis_char=value}
  get_ellipsis_char(){return this.ellipsis_char}
  set_text_direction(v:number){this.text_direction=v}
  get_text_direction(){return this.text_direction}
  set_language(value:string){this.language=value}
  get_language(){return this.language}
  set_structured_text_bidi_override(v:number){this.structured_text_bidi_override=v}
  get_structured_text_bidi_override(){return this.structured_text_bidi_override}
  set_structured_text_bidi_override_options(value:unknown[]){this.structured_text_bidi_override_options=value}
  get_structured_text_bidi_override_options(){return this.structured_text_bidi_override_options}
  override _pressed(){
    if(!this.uri||!this.is_inside_tree())return
    // Scope navigation to ordinary Web links. No local files, scripts, custom
    // schemes or raw OS shell. The host may decline to provide this capability.
    if(/^(?:https?:\/\/[^/?#]+|mailto:[^/?#]+)/i.test(this.uri)&&!/[\x00-\x20\x7f\\]/.test(this.uri))
      this.get_tree().services.openURI?.(this.uri)
  }
  #invalidate(){this.#row=undefined;this[invalidateMinSize]()}
  override [entered](){super[entered]();this.#invalidate()}
  override [translationChanged](){this.#invalidate()}
  #layout(){
    if(!this.#row){
      const text=displayText(this,this.text).replace(/[\r\n\t]/g,' ')
      const run=shape(this.#style.font??hostFont,text,this.#style.font_size)
      this.#row={run,chars:Array.from(text),start:0,paragraph:0}
    }
    return this.#row
  }
  get_minimum_size(){
    if(!this.is_inside_tree()||!this.text)return new Vector2()
    const s=this.#style
    return new Vector2(this.#overflow?0:this.#layout().run[0],fontLineHeight(s.font,s.font_size))
  }
  drawCommands(m:Affine,out:DrawCommand[]){
    const s=this.#style,font=s.font??hostFont,mode=this.get_draw_mode(),focus=this.has_focus(true)
    if(focus)drawBox(out,m,this.size,s.focus??{margins:[0,0,0,0],edge:[.86,.86,.86,.65],border:1,radius:3})
    if(!this.text)return
    const pressed=mode===1||mode===4
    const color:RGBA=pressed?s.font_pressed_color??[1,1,1,1]:mode===2?s.font_hover_color??hover:
      mode===3?s.font_disabled_color??[0,0,0,1]:focus?s.font_focus_color??hover:s.font_color??ink
    const run=trimLabel(this.#layout(),s,Math.max(1,this.size.x),this.#overflow,this.#ellipsis,false)
    const outline=s.outline_size??font.outlineSize??0
    if(outline>0)paintRun(out,m,font,run,0,0,s.font_outline_color??[0,0,0,1],true,Infinity,s.font_size,outline)
    paintRun(out,m,font,run,0,0,color,false,Infinity,s.font_size)
    if(run[1]>0&&(this.underline===0||(this.underline===1&&(pressed||mode===2)))){
      const scale=(s.font_size??font.size)/font.size
      const y=Math.floor(font.ascent*scale)+(s.underline_spacing??2)
      drawBox(out,compose(m,[1,0,0,1,0,y]),new Vector2(Math.floor(run[1]),Math.max(1,Math.floor(scale*.4))),
        {margins:[0,0,0,0],color})
    }
  }
}

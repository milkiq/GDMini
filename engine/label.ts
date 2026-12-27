import {Control,displayText,invalidateMinSize,layoutWidth,offsetChanged,translationChanged} from './control.js'
import {Color,Vector2,Vector2i} from './value.js'
import {GDObject,watchDispose} from './object.js'
import {Resource} from './resource.js'
import {Transform2D,bounds,compose} from './affine.js'
import {drawBox,type FlatBox} from './ui-box.js'
import {LabelSettings,resolveLabel,paintLabelLayers,type LabelFonts} from './ui-label-settings.js'
import {layoutLabel,trimLabel,type LabelRow} from './ui-label-flow.js'
import {alignment,fontLineHeight,hostFont,paintRun,shape,type TextStyle,type FontRun,type FontData,
  type RGBA,type CharFxCallback} from './font.js'
import {checkSize,decoration,rgba,richSpans,type RichCommand,type RichEffect,type RichRole,type RichSpan} from './ui-rich.js'
import type {Affine, DrawCommand} from './ports.js'

type LabelStyle = TextStyle & {
  normal?:FlatBox;focus?:FlatBox
  labelFonts?:LabelFonts;layers?:Parameters<typeof paintLabelLayers>[0]
  line_spacing?:number;paragraph_spacing?:number
  underline_alpha?:number;strikethrough_alpha?:number
  richFonts?:Readonly<Record<string,FontData>>
  richSizes?:Partial<Record<RichRole,number>>
  bold_font_size?:number;italics_font_size?:number;bold_italics_font_size?:number;mono_font_size?:number
}

export class CharFXTransform extends GDObject {
  transform=new Transform2D()
  range=new Vector2i()
  elapsed_time=0
  visible=true
  outline=false
  offset=new Vector2()
  color=new Color(1,1,1,1)
  env:Map<unknown,unknown>=new Map()
  glyph_index=0
  glyph_count=1
  glyph_flags=0
  relative_index=0
  font=0
  get_transform(){return this.transform}
  set_transform(v:Transform2D){this.transform=v}
  get_range(){return this.range}
  set_range(v:Vector2i){this.range=v}
  get_elapsed_time(){return this.elapsed_time}
  set_elapsed_time(v:number){this.elapsed_time=v}
  is_visible(){return this.visible}
  set_visibility(v:boolean){this.visible=v}
  is_outline(){return this.outline}
  set_outline(v:boolean){this.outline=v}
  get_offset(){return this.offset}
  set_offset(v:Vector2){this.offset=v}
  get_color(){return this.color}
  set_color(v:Color){this.color=v}
  get_environment(){return this.env}
  set_environment(v:Map<unknown,unknown>){this.env=v}
  get_glyph_index(){return this.glyph_index}
  set_glyph_index(v:number){this.glyph_index=v}
  get_relative_index(){return this.relative_index}
  set_relative_index(v:number){this.relative_index=v}
  get_glyph_count(){return this.glyph_count}
  set_glyph_count(v:number){this.glyph_count=v}
  get_glyph_flags(){return this.glyph_flags}
  set_glyph_flags(v:number){this.glyph_flags=v}
  get_font(){return this.font}
  set_font(v:number){this.font=v}
}

export class RichTextEffect extends Resource {
  bbcode=''
  _process_custom_fx(_char_fx:CharFXTransform):boolean{return true}
}

const labelStyle=/* @__PURE__ */Symbol('effective label style')
class PlainLabel extends Control {
  #style:LabelStyle={};
  [labelStyle]():LabelStyle{return this.#style}
  get gdmini_ui(){return this.#style}
  set gdmini_ui(v:LabelStyle){
    this.#style=v
    this.#cache=undefined
    this[invalidateMinSize]()
  }
  #text=''
  #horizontal=0
  #vertical=0
  #cache?:{style:LabelStyle; runs:FontRun[]; minimum:Vector2; stride:number}
  constructor(style:LabelStyle={}){
    super()
    this.#style=style
    this.mouse_filter=2
    this.size_flags_vertical=4
  }
  get text(){return this.#text}
  set text(v:string){
    if(typeof v!=='string'||/[\r\t]/.test(v))throw RangeError('Unsupported label text')
    if(v!==this.#text){this.#text=v;this.#cache=undefined;this[invalidateMinSize]()}
  }
  set_text(v:string){this.text=v}
  get_text(){return this.text}
  get horizontal_alignment(){return this.#horizontal}
  set horizontal_alignment(v:number){this.#horizontal=alignment(v)}
  get vertical_alignment(){return this.#vertical}
  set vertical_alignment(v:number){this.#vertical=alignment(v)}
  set_horizontal_alignment(v:number){this.horizontal_alignment=v}
  get_horizontal_alignment(){return this.horizontal_alignment}
  set_vertical_alignment(v:number){this.vertical_alignment=v}
  get_vertical_alignment(){return this.vertical_alignment}
  get_rendered_font_size(){const s=this[labelStyle]();return s.font_size??s.font?.size??16}
  get_line_height(_line=-1){const s=this[labelStyle]();return fontLineHeight(s.font,s.font_size)}
  get_line_count(){return this.#layout().runs.length}
  override [translationChanged](){this.#cache=undefined;this[invalidateMinSize]()}
  #layout(){
    const style=this[labelStyle]()
    if(this.#cache?.style===style)return this.#cache
    const runs=displayText(this,this.text).split('\n').map(text=>shape(style.font,text,style.font_size))
    const h=this.get_line_height()
    const stride=h+(style.line_spacing??3)+(style.paragraph_spacing??0)
    const minimum=new Vector2(runs.reduce((width,run)=>Math.max(width,run[0]),1),h+(runs.length-1)*stride)
    return this.#cache={style,runs,minimum,stride}
  }
  get_minimum_size(){return this.#layout().minimum}
  drawCommands(m:Affine,out:DrawCommand[]){
    const {style,runs,minimum,stride}=this.#layout()
    const size=this.size
    const fsize=style.font_size
    const outlineSize=style.outline_size??style.font?.outlineSize??0
    const hasOutline=!!style.font?.outline||(!!style.font?.dynamic&&outlineSize>0)
    const shadow=style.font_shadow_color
    let top=Math.trunc((size.y-minimum.y)*this.vertical_alignment/2)
    for(const run of runs){
      const x=Math.trunc((size.x-run[0])*this.horizontal_alignment/2)
      if(shadow&&shadow[3]>0){
        paintRun(out,m,style.font,run,x+(style.shadow_offset_x??1),top+(style.shadow_offset_y??1),shadow,false,Infinity,fsize)
      }
      if(hasOutline)paintRun(out,m,style.font,run,x,top,style.font_outline_color??[0,0,0,1],true,Infinity,fsize,outlineSize)
      paintRun(out,m,style.font,run,x,top,style.font_color??[1,1,1,1],false,Infinity,fsize)
      top+=stride
    }
  }
}

type ActiveEffect=RichEffect<RichTextEffect>
type Span=RichSpan<RichTextEffect>
declare const GDMINI_UI_LABEL_LAYOUT:boolean
declare const GDMINI_UI_LABEL_SETTINGS:boolean
declare const GDMINI_UI_LABEL_BOX:boolean
declare const GDMINI_GUI_FOCUS:boolean
const noMargins=[0,0,0,0] as const
function paintLabelBackground(owner:Control,style:LabelStyle,m:Affine,out:DrawCommand[],size:Vector2){
  if(typeof GDMINI_UI_LABEL_BOX==='undefined'||GDMINI_UI_LABEL_BOX){
    if(style.normal)drawBox(out,m,size,style.normal)
    if(style.focus&&(typeof GDMINI_GUI_FOCUS==='undefined'||GDMINI_GUI_FOCUS)&&owner.has_focus(true))
      drawBox(out,m,size,style.focus)
  }
}

class WrappingLabel extends PlainLabel {
  #wrap=0
  #trim=192
  #clip=false
  #overrun=0
  #ellipsis='…'
  #uppercase=false
  #skip=0
  #maximum=-1
  #count=-1
  #behavior=0
  #ratio=1
  #render?:{width:number;rows:LabelRow[];style:LabelStyle;height:number;gap:number;paragraph:number}
  #dirty(){this.#render=undefined;this[invalidateMinSize]()}
  override get text(){return super.text}
  override set text(value:string){
    if(value===super.text)return
    this.#render=undefined
    super.text=value
    if(this.#ratio<1)this.#count=Math.trunc(Math.fround(this.get_total_character_count()*this.#ratio))
  }
  override [offsetChanged](){if(this.#wrap)this.#dirty()}
  override [translationChanged](){this.#render=undefined;super[translationChanged]()}
  get autowrap_mode(){return this.#wrap}
  set autowrap_mode(v:number){
    if(!Number.isInteger(v)||v<0||v>3)throw RangeError('Unsupported wrapping mode')
    if(v!==this.#wrap){this.#wrap=v;this.#dirty()}
  }
  set_autowrap_mode(v:number){this.autowrap_mode=v}
  get_autowrap_mode(){return this.#wrap}
  get autowrap_trim_flags(){return this.#trim}
  set autowrap_trim_flags(v:number){this.#trim=v&192;this.#dirty()}
  set_autowrap_trim_flags(v:number){this.autowrap_trim_flags=v}
  get_autowrap_trim_flags(){return this.#trim}
  get clip_text(){return this.#clip}
  set clip_text(v:boolean){if(v!==this.#clip){this.#clip=v;this[invalidateMinSize]()}}
  set_clip_text(v:boolean){this.clip_text=v}
  is_clipping_text(){return this.#clip}
  get uppercase(){return this.#uppercase}
  set uppercase(v:boolean){if(v!==this.#uppercase){this.#uppercase=v;this.#dirty()}}
  set_uppercase(v:boolean){this.uppercase=v}
  is_uppercase(){return this.#uppercase}
  get text_overrun_behavior(){return this.#overrun}
  set text_overrun_behavior(v:number){
    if(!Number.isInteger(v)||v<0||v>6)throw RangeError('Unsupported text overrun mode')
    if(v!==this.#overrun){this.#overrun=v;this[invalidateMinSize]()}
  }
  set_text_overrun_behavior(v:number){this.text_overrun_behavior=v}
  get_text_overrun_behavior(){return this.#overrun}
  get ellipsis_char(){return this.#ellipsis}
  set ellipsis_char(v:string){this.#ellipsis=Array.from(v)[0]??''}
  set_ellipsis_char(v:string){this.ellipsis_char=v}
  get_ellipsis_char(){return this.#ellipsis}
  get lines_skipped(){return this.#skip}
  set lines_skipped(v:number){if(v>=0){this.#skip=Math.trunc(v);this[invalidateMinSize]()}}
  set_lines_skipped(v:number){this.lines_skipped=v}
  get_lines_skipped(){return this.#skip}
  get max_lines_visible(){return this.#maximum}
  set max_lines_visible(v:number){this.#maximum=Math.trunc(v);this[invalidateMinSize]()}
  set_max_lines_visible(v:number){this.max_lines_visible=v}
  get_max_lines_visible(){return this.#maximum}
  get visible_characters(){return this.#count}
  set visible_characters(v:number){
    v=Math.trunc(v)
    if(v===this.#count)return
    this.#count=v
    const n=this.get_total_character_count()
    this.#ratio=v===-1||!n?1:Math.fround(v/n)
    if(this.#behavior===0)this.#dirty()
  }
  set_visible_characters(v:number){this.visible_characters=v}
  get_visible_characters(){return this.#count}
  get visible_ratio(){return this.#ratio}
  set visible_ratio(v:number){
    v=Math.fround(v)
    if(v===this.#ratio)return
    this.#ratio=Math.min(1,Math.max(0,v))
    this.#count=v>=1?-1:Math.trunc(Math.fround(this.get_total_character_count()*this.#ratio))
    if(this.#behavior===0)this.#dirty()
  }
  set_visible_ratio(v:number){this.visible_ratio=v}
  get_visible_ratio(){return this.#ratio}
  get visible_characters_behavior(){return this.#behavior}
  set visible_characters_behavior(v:number){
    if(!Number.isInteger(v)||v<0||v>4)throw RangeError('Unsupported character visibility mode')
    if(v!==this.#behavior){this.#behavior=v;this.#dirty()}
  }
  set_visible_characters_behavior(v:number){this.visible_characters_behavior=v}
  get_visible_characters_behavior(){return this.#behavior}
  get_total_character_count(){return Array.from(displayText(this,this.text)).length}
  #flow(width:number){
    const style=this[labelStyle]()
    const [l,,r]=style.normal?.margins??noMargins
    width=this.#wrap?Math.trunc(width-l-r):0
    if(this.#render?.width===width&&this.#render.style===style)return this.#render
    let text=displayText(this,this.text)
    if(this.#uppercase)text=text.toUpperCase()
    if(!this.#behavior&&this.#count>=0)text=Array.from(text).slice(0,this.#count).join('')
    const rows=layoutLabel(text,style,width,this.#wrap,this.#trim)
    return this.#render={width,rows,style,height:this.get_line_height(),gap:style.line_spacing??3,paragraph:style.paragraph_spacing??0}
  }
  #shown(width:number,available=Infinity){
    const data=this.#flow(width),{rows,height,gap,paragraph}=data
    const limit=this.#maximum<0?rows.length:Math.min(rows.length,this.#skip+this.#maximum)
    let total=0,end=this.#skip
    while(end<limit){
      const extra=end>this.#skip?gap+(rows[end-1].paragraph===rows[end].paragraph?0:paragraph):0
      if(total+height+extra>Math.ceil(available))break
      total+=height+extra
      end++
    }
    return {...data,total,end}
  }
  override get_line_count(){return this.is_inside_tree()?this.#flow(this.size.x).rows.length:1}
  get_visible_line_count(){
    const [,t,,b]=this[labelStyle]().normal?.margins??noMargins
    return this.#shown(this.size.x,this.size.y-t-b).end-this.#skip
  }
  override get_minimum_size(){
    const {rows,total,height,gap,style}=this.#shown(this.#wrap?this[layoutWidth]():0)
    const [l,t,r,b]=style.normal?.margins??noMargins
    const clipped=this.#clip||this.#overrun!==0
    const w=this.#wrap||clipped?1:rows.reduce((w,row)=>Math.max(w,row.run[0]),this.text?0:1)
    let h=Math.max(total,height)
    if(this.#wrap&&clipped)h=!this.#clip&&this.#maximum>0?Math.min(h,(height+gap)*this.#maximum):1
    return new Vector2(w+l+r,h+t+b)
  }
  override drawCommands(m:Affine,out:DrawCommand[]){
    const size=this.size,style=this[labelStyle]()
    const [l,t,r,b]=style.normal?.margins??noMargins
    const width=Math.max(0,size.x-l-r),available=size.y-t-b
    const {rows,total,end,height,gap,paragraph}=this.#shown(size.x,available)
    paintLabelBackground(this,style,m,out,size)
    const begin=out.length
    let y=t+Math.trunc((available-total)*this.vertical_alignment/2)
    const outline=style.outline_size??style.font?.outlineSize??0
    const glyphMode=this.#behavior>=2&&this.#count>=0
    const glyphCount=glyphMode?rows.slice(this.#skip,end).reduce((n,row)=>n+row.run[2].length,0):0
    const glyphLimit=Math.trunc(Math.fround(glyphCount*this.#ratio))
    let written=0
    for(let i=this.#skip;i<end;i++){
      const row=rows[i]
      if(i>this.#skip&&row.paragraph!==rows[i-1].paragraph)y+=paragraph
      const count=this.#behavior===1&&this.#count>=0?this.#count-row.start:Infinity
      let run=trimLabel(row,style,width,this.#overrun,this.#ellipsis,!!this.#wrap&&i+1===end&&end<rows.length)
      const x=l+Math.trunc((width-run[0])*this.horizontal_alignment/2)
      if(glyphMode){
        const glyphs=run[2].filter((_,j)=>this.#behavior===4?written+j>=glyphCount-glyphLimit:written+j<glyphLimit)
        written+=run[2].length
        run=[run[0],run[1],glyphs]
      }
      if((typeof GDMINI_UI_LABEL_SETTINGS==='undefined'||GDMINI_UI_LABEL_SETTINGS)&&style.layers){
        paintLabelLayers(style.layers,out,m,style.font!,run,x,y,count,style.font_size!)
      }else{
        const shadow=style.font_shadow_color
        if(shadow&&shadow[3]>0)paintRun(out,m,style.font,run,x+(style.shadow_offset_x??1),y+(style.shadow_offset_y??1),shadow,false,count,style.font_size)
        if(style.font?.outline||style.font?.dynamic&&outline>0)
          paintRun(out,m,style.font,run,x,y,style.font_outline_color??[0,0,0,1],true,count,style.font_size,outline)
      }
      paintRun(out,m,style.font,run,x,y,style.font_color??[1,1,1,1],false,count,style.font_size)
      y+=height+gap
    }
    if(this.#clip){
      const clip=bounds(m,size)
      for(let i=begin;i<out.length;i++)out[i].clip=clip
    }
  }
}
class SettingsLabel extends WrappingLabel {
  #settings:LabelSettings|null=null
  #cacheSettings?:{source:LabelStyle;resolved:LabelStyle}
  #watched=false
  #measuredSize?:number
  #pending=false
  readonly #refresh=()=>{
    this.#cacheSettings=undefined
    this[invalidateMinSize]()
    if(this.is_inside_tree()&&!this.#pending){
      this.#pending=true
      this.get_tree().defer(()=>{
        this.#pending=false
        if(this.is_inside_tree())this.get_combined_minimum_size()
      })
    }
  }
  get label_settings(){return this.#settings}
  set label_settings(s:LabelSettings|null){
    if(this.#settings===s)return
    if(!this.#watched){
      watchDispose(this,()=>this.#settings?.changed.disconnect(this.#refresh))
      this.#watched=true
    }
    this.#settings?.changed.disconnect(this.#refresh)
    this.#settings=s
    s?.changed.connect(this.#refresh)
    this.#refresh()
  }
  set_label_settings(s:LabelSettings|null){this.label_settings=s}
  get_label_settings(){return this.label_settings}
  override get_rendered_font_size(){return this.#measuredSize??super.get_rendered_font_size()}
  override get_minimum_size(){
    const min=super.get_minimum_size()
    this.#measuredSize=super.get_rendered_font_size()
    return min
  }
  override [labelStyle](){
    const source=super[labelStyle]()
    if(!this.#settings)return source
    if(this.#cacheSettings?.source!==source)this.#cacheSettings={source,resolved:this.#settings[resolveLabel](source)}
    return this.#cacheSettings.resolved
  }
}
const LabelBase=(typeof GDMINI_UI_LABEL_SETTINGS==='undefined'||GDMINI_UI_LABEL_SETTINGS?SettingsLabel:
  typeof GDMINI_UI_LABEL_LAYOUT==='undefined'||GDMINI_UI_LABEL_LAYOUT||
  typeof GDMINI_UI_LABEL_BOX==='undefined'||GDMINI_UI_LABEL_BOX?WrappingLabel:PlainLabel) as typeof SettingsLabel
export class Label extends LabelBase {}

type Face={font:FontData;scale:number;ascent:number;height:number;synthetic:boolean}
type RichPiece=Span&{x:number;run:FontRun;start:number;face:Face}
type RichLine={
  pieces:RichPiece[];width:number;ascent:number;height:number;align?:number
  start:number;paragraph:number;top:number
}
type RichLayout={lines:RichLine[];width:number;height:number;paragraphs:number[];length:number}

function faceFor(style:LabelStyle,span:Span,marker=false):Face{
  const role=span.role??'normal',base=style.font??hostFont
  // Godot 4.8 shapes default-font text at the normal size. A role's own
  // theme size applies to the paragraph's terminating zero-width marker.
  const key=(role+'_font_size') as 'bold_font_size'|'italics_font_size'|'bold_italics_font_size'|'mono_font_size'
  const size=span.size??(marker&&role!=='normal'?style[key]??style.richSizes?.[role]??16:style.font_size??base.size)
  const variants=style.richFonts
  const exact=variants?.[role+'@'+size]
  const fallback=variants?.[role+'@'+base.size]
  const font=exact??fallback??variants?.['normal@'+size]??base
  // Unobserved runtime sizes reuse the nearest role atlas. Script constants
  // and authored markup are baked at their own size with Godot TextServer.
  const scale=size/font.size
  return {font,scale,height:fontLineHeight(font,size),ascent:Math.round(font.ascent*scale),
    synthetic:role!=='normal'&&role!=='mono'&&!exact&&!fallback}
}
function shapeFace(face:Face,text:string):FontRun{
  const run=shape(face.font,text)
  if(face.scale===1)return run
  const width=run[1]*face.scale
  return [Math.ceil(width),width,run[2]]
}
function metrics(line:RichLine,face:Face){
  const descent=Math.max(line.height-line.ascent,face.height-face.ascent)
  line.ascent=Math.max(line.ascent,face.ascent)
  line.height=line.ascent+descent
}

// A separator consumed by a soft break must not move the line's alignment
// origin or participate in justification.
function trimBreakSpaces(line:RichLine){
  const pieces=line.pieces
  while(pieces.length){
    const last=pieces[pieces.length-1],text=last.text.trimEnd()
    if(!text){pieces.pop();continue}
    if(last.text!==text){
      last.text=text
      last.run=shapeFace(last.face,text)
    }
    line.width=Math.ceil(last.x+last.run[1])
    return
  }
  line.width=0
}

function justifyLine(line:RichLine,width:number){
  const pieces=line.pieces
  const last=pieces[pieces.length-1]
  if(!last)return
  const advance=last.x+last.run[1]
  const text=pieces.map(p=>p.text).join('')
  const gaps=text.slice(0,-1).match(/[\s\u200b]/gu)?.length??0
  if(!gaps)return
  if(width<advance){
    // Unwrapped lines may tighten spaces down to one tenth of the font size.
    const size=last.face.font.size*last.face.scale
    width=Math.max(width,advance+gaps*(size*.1-shapeFace(last.face,' ')[1]))
  }
  const space=(width-advance)/gaps
  // Spread the space across the whole line, including BBCode boundaries.
  // Shift glyphs by their character cluster without changing shared font runs.
  let shift=0
  for(const piece of pieces){
    piece.x+=shift
    if(!/[\s\u200b]/u.test(piece.text))continue
    const offsets=[0]
    let extra=0
    for(const ch of piece===last?piece.text.slice(0,-1):piece.text){
      if(/[\s\u200b]/u.test(ch))extra+=space
      offsets.push(extra)
    }
    if(!extra)continue
    const [,length,glyphs]=piece.run
    piece.run=[Math.ceil(length+extra),length+extra,glyphs.map(([id,x,y,end,adv],i)=>
      [id,x+(offsets[end===undefined?i:end-1]??0)/piece.face.scale,y,end,adv])]
    shift+=extra
  }
  line.width=Math.ceil(width)
}

function flow(spans:Span[],style:LabelStyle,mode:number,width:number,defaultAlign:number):RichLayout{
  const limit=mode&&width>0?width:Infinity
  const lines:RichLine[]=[],paragraphs=[0]
  let cursor=0,line:RichLine,characters=0
  function justify(){
    if((line.align??defaultAlign)===3&&width>0)justifyLine(line,width)
  }
  function finish(){
    const last=line.pieces[line.pieces.length-1]
    if(last?.role)metrics(line,faceFor(style,last,true))
  }
  function next(paragraph:boolean,align?:number){
    if(paragraph){
      // Skip the last line of a wrapped paragraph, but justify a paragraph
      // with just one line as required by Godot's default flags.
      if(lines.length===paragraphs[paragraphs.length-1]+1)justify()
      paragraphs.push(lines.length)
    }
    line={width:0,height:0,ascent:0,top:0,align,pieces:[],start:characters,paragraph:paragraphs.length-1}
    cursor=0
    lines.push(line)
    return line
  }
  function put(text:string,span:Span,face:Face,split:boolean){
    const run=shapeFace(face,text)
    if(split&&run[0]>limit){
      for(const ch of text)put(ch,span,face,false)
      return
    }
    if(cursor&&cursor+run[1]>limit){
      trimBreakSpaces(line)
      justify()
      next(false,line.align)
    }
    const start=characters
    characters+=Array.from(text).length
    if(!cursor&&lines.length>1&&/^\s+$/.test(text)){
      line.start=characters
      return
    }
    line.pieces.push({...span,x:cursor,text,run,face,start})
    metrics(line,face)
    cursor+=run[1]
    line.width=Math.ceil(cursor)
  }
  line=next(false)
  for(const span of spans){
    if(span.paragraph){
      if(line.pieces.length){finish();next(true,span.align)}
      else line.align=span.align
      continue
    }
    const face=faceFor(style,span)
    for(const part of span.text.split(/([\n\r])/)){
      if(!part)continue
      if(part==='\n'||part==='\r'){
        metrics(line,part==='\n'?faceFor(style,span,true):face)
        characters++
        if(part==='\r'){
          if(!line.width)line.width=shapeFace(face,' ')[0]
          line=next(false,line.align)
          metrics(line,face)
        }else line=next(true,span.align)
      }else if(!mode||limit===Infinity||shapeFace(face,part)[0]+cursor<=limit){
        put(part,span,face,false)
      }else if(mode===1){
        for(const ch of part)put(ch,span,face,false)
      }else{
        const words=part.match(/\s+|[\u3000-\u9fff]|[^\s\u3000-\u9fff]+/gu)??[]
        for(const word of words)put(word,span,face,mode===3)
      }
    }
  }
  finish()
  if(lines.length===paragraphs[paragraphs.length-1]+1)justify()
  let top=0,max=0
  for(let i=0;i<lines.length;i++){
    const row=lines[i]
    row.top=top
    top+=row.height+(style.line_spacing??0)
    if(row.paragraph!==lines[i+1]?.paragraph)top+=style.paragraph_spacing??0
    max=Math.max(max,row.width)
  }
  return {lines,width:max,height:top,paragraphs,length:characters}
}

export class RichTextLabel extends Control {
  #style:LabelStyle={}
  get gdmini_ui(){return this.#style}
  set gdmini_ui(v:LabelStyle){
    const panel=v.normal!==this.#style.normal
    this.#style=v
    this.#cache=undefined
    if(this.#fitContent||panel)this[invalidateMinSize]()
  }
  #text=''
  #bb=false
  #commands:RichCommand[]=[]
  #useProperty=true
  #wrap=3
  #count=-1
  #ratio=1
  #behavior=0
  #h=0
  #v=0
  #fitContent=false
  #effects:RichTextEffect[]=[]
  #fxStart?:number
  #fx=new CharFXTransform()
  #cache?:{style:LabelStyle;spans:Span[];plain:string;count:number;layouts:Map<number,RichLayout>}
  get custom_effects(){return this.#effects}
  set custom_effects(v:RichTextEffect[]){
    this.#effects=Array.isArray(v)?v:[]
    this.#cache=undefined
    if(this.#fitContent)this[invalidateMinSize]()
  }
  get_effects(){return this.#effects}
  set_effects(v:RichTextEffect[]){this.custom_effects=v}
  install_effect(effect:unknown){
    if(effect instanceof RichTextEffect){
      this.#effects.push(effect)
      this.#cache=undefined
      if(this.#fitContent)this[invalidateMinSize]()
    }
  }
  reload_effects(){this.#cache=undefined}
  override [translationChanged](){this.#cache=undefined;if(this.#fitContent)this[invalidateMinSize]()}
  get fit_content(){return this.#fitContent}
  set fit_content(v:boolean){
    if(this.#fitContent===v)return
    this.#fitContent=v
    this[invalidateMinSize]()
  }
  [offsetChanged](){if(this.#fitContent)this[invalidateMinSize]()}
  scroll_active=true
  shortcut_keys_enabled=true
  meta_underlined=true
  hint_underlined=true
  deselect_on_focus_loss_enabled=true
  constructor(style:LabelStyle={}){super();this.#style=style;this.clip_contents=true}
  get text(){return this.#text}
  set text(value:string){
    if(typeof value!=='string'||/[\r\t]/.test(value))throw Error('Unsupported RichTextLabel text')
    if(this.#text!==value||value===''){
      this.#commands.length=0
      this.#useProperty=true
      this.#text=value
      this.#cache=undefined
      this.#fxStart=undefined
      if(this.#fitContent)this[invalidateMinSize]()
    }
  }
  set_text(value:string){this.text=value}
  get visible_characters(){return this.#count}
  set visible_characters(value:number){
    if(!Number.isSafeInteger(value))throw RangeError('Expected integer visible character count')
    if(value===this.#count)return
    this.#count=value
    const total=this.get_total_character_count()
    if(value===-1)this.#ratio=1
    else if(total)this.#ratio=Math.fround(value/total)
    if(!this.#behavior){this.#cache?.layouts.clear();if(this.#fitContent)this[invalidateMinSize]()}
  }
  get visible_ratio(){return this.#ratio}
  set visible_ratio(ratio:number){
    ratio=Math.fround(ratio)
    if(!Number.isFinite(ratio))throw RangeError('Expected finite visible ratio')
    if(ratio===this.#ratio)return
    this.#ratio=Math.min(1,Math.max(0,ratio))
    this.#count=ratio>=1?-1:Math.trunc(Math.fround(this.get_total_character_count()*this.#ratio))
    if(!this.#behavior){this.#cache?.layouts.clear();if(this.#fitContent)this[invalidateMinSize]()}
  }
  get visible_characters_behavior(){return this.#behavior}
  set visible_characters_behavior(mode:number){
    if(mode!==0&&mode!==1)throw RangeError('Expected character-based visibility mode')
    this.#behavior=mode
    this.#cache?.layouts.clear()
    if(this.#fitContent)this[invalidateMinSize]()
  }
  set_visible_characters(value:number){this.visible_characters=value}
  get_visible_characters(){return this.visible_characters}
  set_visible_ratio(value:number){this.visible_ratio=value}
  get_visible_ratio(){return this.visible_ratio}
  set_visible_characters_behavior(mode:number){this.visible_characters_behavior=mode}
  get_visible_characters_behavior(){return this.visible_characters_behavior}
  get_text(){return this.text}
  #append(command:RichCommand){
    this.#commands.push(command)
    this.#cache=undefined
    if(this.#fitContent)this[invalidateMinSize]()
  }
  #insert(value:string,markup:boolean){
    if(typeof value!=='string'||/[\t\r]/.test(value))throw RangeError('Unsupported rich text content')
    if(value)this.#append({text:value,markup})
  }
  append_text(value:string){this.#insert(value,true)}
  add_text(value:string){this.#insert(value,false)}
  newline(){this.add_text('\n')}
  parse_bbcode(value:string){this.clear();this.append_text(value)}
  clear(){
    this.#commands.length=0
    this.#useProperty=false
    this.#cache=undefined;this.#fxStart=undefined
    if(this.#fitContent)this[invalidateMinSize]()
  }
  push_normal(){this.#append({role:'normal'})}
  push_bold(){this.#append({role:'bold'})}
  push_italics(){this.#append({role:'italics'})}
  push_bold_italics(){this.#append({role:'bold_italics'})}
  push_mono(){this.#append({role:'mono'})}
  push_font_size(size:number){this.#append({size:checkSize(size)})}
  push_color(c:Color){this.#append({color:rgba(c)})}
  push_bgcolor(c:Color){this.#append({bgcolor:rgba(c)})}
  push_underline(c?:Color){this.#append({underline:decoration(c)})}
  push_strikethrough(c?:Color){this.#append({strike:decoration(c)})}
  push_paragraph(align:number){
    if(arguments.length!==1||![0,1,2,3].includes(align))throw RangeError('Only paragraph alignment is supported')
    this.#append({align})
  }
  pop(){this.#append('pop')}
  pop_all(){this.#append('pop_all')}
  push_context(){this.#append('push_context')}
  pop_context(){this.#append('pop_context')}
  get bbcode_enabled(){return this.#bb}
  set bbcode_enabled(enabled:boolean){this.#bb=enabled;this.#cache=undefined;if(this.#fitContent)this[invalidateMinSize]()}
  set_use_bbcode(enabled:boolean){this.bbcode_enabled=enabled}
  is_using_bbcode(){return this.bbcode_enabled}
  set_fit_content(enabled:boolean){this.fit_content=enabled}
  is_fit_content_enabled(){return this.#fitContent}
  set_scroll_active(enabled:boolean){this.scroll_active=enabled}
  is_scroll_active(){return this.scroll_active}
  get autowrap_mode(){return this.#wrap}
  set autowrap_mode(mode:number){
    if(![0,1,2,3].includes(mode))throw Error('Unsupported RichTextLabel wrap mode')
    this.#wrap=mode;this.#cache=undefined;if(this.#fitContent)this[invalidateMinSize]()
  }
  set_autowrap_mode(mode:number){this.autowrap_mode=mode}
  get_autowrap_mode(){return this.autowrap_mode}
  get horizontal_alignment(){return this.#h}
  set horizontal_alignment(mode:number){
    if(mode!==0&&mode!==1&&mode!==2&&mode!==3)throw RangeError('Unsupported text alignment')
    if(mode===this.#h)return
    if(mode===3||this.#h===3){
      this.#cache?.layouts.clear()
      if(this.#fitContent)this[invalidateMinSize]()
    }
    this.#h=mode
  }
  get vertical_alignment(){return this.#v}
  set vertical_alignment(mode:number){this.#v=alignment(mode)}
  set_horizontal_alignment(mode:number){this.horizontal_alignment=mode}
  get_horizontal_alignment(){return this.horizontal_alignment}
  set_vertical_alignment(mode:number){this.vertical_alignment=mode}
  get_vertical_alignment(){return this.vertical_alignment}
  #document(){
    const style=this.gdmini_ui
    if(this.#cache?.style!==style){
      const source=this.#useProperty?displayText(this,this.text):''
      const spans=richSpans(source,this.bbcode_enabled,style.font_color??[1,1,1,1],this.#effects,this.#commands)
      const plain=spans.map(s=>s.text).join('')
      this.#cache={style,spans,plain,count:Array.from(plain).length,layouts:new Map()}
    }
    return this.#cache
  }
  #layout(width:number){
    const {layouts,spans,style}=this.#document()
    const [left,,right]=style.normal?.margins??noMargins
    width=Math.max(0,width-left-right)
    // A detached RichTextLabel.new() has no assigned wrapping area yet.
    // Its one-pixel minimum should not force every glyph onto a new line.
    if(width<=1&&!this.is_inside_tree()&&this[layoutWidth]()<=0)width=0
    const key=width
    const cached=layouts.get(key)
    if(cached)return cached
    let source=spans
    if(!this.#behavior&&this.#count>=0){
      let remaining=this.#count
      source=[]
      for(const span of spans){
        if(!remaining)break
        const chars=Array.from(span.text).slice(0,remaining)
        source.push({...span,text:chars.join('')})
        remaining-=chars.length
      }
    }
    const result=flow(source,style,this.autowrap_mode,width,this.#h)
    if(layouts.size>1)layouts.clear()
    layouts.set(key,result)
    return result
  }
  get_parsed_text(){return this.#document().plain}
  get_total_character_count(){return this.#document().count}
  get_line_count(){return this.#layout(this.size.x).lines.length}
  get_line_offset(index:number){
    const {lines}=this.#layout(this.size.x),line=lines[index]
    if(!line)return 0
    // ClassDB reports the previous paragraph's end before adding the gap.
    return line.top-(index>0&&line.paragraph!==lines[index-1].paragraph?(this.#style.paragraph_spacing??0):0)
  }
  get_line_width(index:number){return this.#layout(this.size.x).lines[index]?.width??0}
  get_line_height(index:number){
    const line=this.#layout(this.size.x).lines[index]
    return line?line.height+(this.#style.line_spacing??0):0
  }
  get_paragraph_count(){return this.#layout(this.size.x).paragraphs.length}
  get_paragraph_offset(index:number){
    const {paragraphs,lines}=this.#layout(this.size.x)
    return lines[paragraphs[index]]?.top??0
  }
  #visible(paragraphs:boolean){
    const size=this.size,layout=this.#layout(size.x)
    const [,top,,bottom]=this.#style.normal?.margins??noMargins
    let count=0,last=-1
    for(const line of layout.lines){
      if(line.top>=size.y-top-bottom)break
      if(!line.height||paragraphs&&last===line.paragraph)continue
      last=line.paragraph
      count++
    }
    return count
  }
  get_visible_line_count(){return this.#visible(false)}
  get_visible_paragraph_count(){return this.#visible(true)}
  get_character_line(index:number){
    const {lines,length}=this.#layout(this.size.x)
    if(index<0||index>=length)return -1
    let lo=0,hi=lines.length
    while(lo+1<hi){
      const mid=(lo+hi)>>1
      if(lines[mid].start>index)hi=mid
      else lo=mid
    }
    return lo
  }
  get_character_paragraph(index:number){
    const line=this.get_character_line(index)
    return this.#layout(this.size.x).lines[line]?.paragraph??-1
  }
  get_content_width(){return this.#layout(this.size.x).width}
  get_content_height(){return this.#layout(this.size.x).height}
  get_minimum_size(){
    const [l,t,r,b]=this.#style.normal?.margins??noMargins
    const wrap=this.autowrap_mode!==0
    if(!this.fit_content)return new Vector2((wrap?1:0)+l+r,t+b)
    const width=this[layoutWidth]()
    const layout=this.#layout(width)
    return new Vector2((wrap?1:layout.width)+l+r,layout.height+t+b)
  }
  #evalEffects(effects:readonly ActiveEffect[],charIdx:number,elapsed:number,baseColor:RGBA,outline:boolean){
    const fx=this.#fx
    let ox=0,oy=0,vis=true
    let col:RGBA=baseColor
    let mat:Affine|undefined
    for(const item of effects){
      const rel=Math.max(0,charIdx-item.startChar)
      if(item.kind==='wave'){
        const amp=Number(item.env.get('amp')??20)
        const freq=Number(item.env.get('freq')??2)
        oy+=Math.sin(elapsed*freq+rel*0.5)*(amp*0.1)
      }else{
        fx.transform=new Transform2D()
        fx.range=new Vector2i(charIdx,charIdx+1)
        fx.elapsed_time=elapsed
        fx.visible=vis
        fx.outline=outline
        fx.offset=new Vector2(ox,oy)
        fx.color=new Color(...col)
        fx.env=item.env
        fx.glyph_index=charIdx
        fx.relative_index=rel
        if(item.effect._process_custom_fx(fx)===false){vis=false;break}
        vis=fx.visible
        ox=fx.offset.x;oy=fx.offset.y
        col=[fx.color.r,fx.color.g,fx.color.b,fx.color.a]
        const a=fx.transform.affine
        if(a[0]!==1||a[1]!==0||a[2]!==0||a[3]!==1||a[4]!==0||a[5]!==0){
          mat=mat?compose(mat,a):a
        }
      }
    }
    return {visible:vis,color:col,offsetX:ox,offsetY:oy,matrix:mat}
  }
  drawCommands(m:Affine,out:DrawCommand[],time=0){
    const size=this.size
    const layout=this.#layout(size.x)
    const style=this.gdmini_ui
    paintLabelBackground(this,style,m,out,size)
    const [inset,up,right,bottom]=style.normal?.margins??noMargins
    const shadow=style.font_shadow_color
    const hPad=style.text_highlight_h_padding??3
    const vPad=style.text_highlight_v_padding??3
    if(this.#fxStart===undefined)this.#fxStart=time
    const elapsed=Math.max(0,time-this.#fxStart)
    const top=up+Math.max(0,Math.trunc((size.y-up-bottom-layout.height)*this.vertical_alignment/2))
    for(const line of layout.lines){
      const align=line.align??this.#h
      const x=inset+(align===3?0:Math.trunc((size.x-inset-right-line.width)*align/2)),y=top+line.top
      for(const piece of line.pieces){
        const {run,color,bgcolor,effects,start,face,role,underline,strike}=piece
        const count=this.#behavior&&this.#count>=0?this.#count-start:Infinity
        if(count<=0)continue
        const left=x+piece.x,baseline=y+line.ascent
        let width=run[0]
        if(Number.isFinite(count)&&(bgcolor||underline||strike)){
          const prefix=Array.from(piece.text).slice(0,count).join('')
          if(prefix!==piece.text)width=shapeFace(face,prefix)[0]
        }
        if(bgcolor&&width>0){
          const bx=left-hPad,by=y-vPad
          const bw=width+hPad*2,bh=line.height+vPad*2
          out.push({kind:'rect',size:new Vector2(bw,bh),color:new Color(...bgcolor),
            transform:compose(m,[1,0,0,1,bx,by])})
        }
        const {font,scale}=face
        const outlineSize=style.outline_size??font.outlineSize??0
        const fallback=face.synthetic||run[2][0]?.[0]<0
        const bold=fallback&&role?.includes('bold')
        const slant=fallback&&role?.includes('italics')?-.2*scale:0
        const draw=(tint:RGBA,outline:boolean,dx=0,dy=0)=>{
          const fx:CharFxCallback|undefined=effects.length?
            (idx,_cx,_cy,c)=>this.#evalEffects(effects,start+idx,elapsed,c,outline):undefined
          const local=slant!==0||scale!==1
          const matrix=local?compose(m,[scale,0,slant,scale,left+dx-slant*font.ascent,baseline+dy-face.ascent]):m
          const ox=local?0:left+dx,oy=local?0:baseline+dy-face.ascent
          paintRun(out,matrix,font,run,ox,oy,tint,outline,count,font.size,outlineSize,fx)
          if(bold)paintRun(out,matrix,font,run,ox+1,oy,tint,outline,count,font.size,outlineSize,fx)
        }
        if(shadow&&shadow[3]>0)draw(shadow,false,style.shadow_offset_x??1,style.shadow_offset_y??1)
        if(font.outline||font.dynamic&&outlineSize>0)draw(style.font_outline_color??[0,0,0,1],true)
        draw(color,false)
        const decorate=(mark:true|RGBA,offset:number,alpha:number)=>{
          const c=mark===true?color:mark
          const value=new Color(c[0],c[1],c[2],c[3]*(mark===true?alpha/100:1))
          out.push({kind:'rect',size:new Vector2(width,Math.max(1,Math.round(face.height/24))),
            color:value,transform:compose(m,[1,0,0,1,left,Math.round(baseline+offset)])})
        }
        if(underline&&width>0)decorate(underline,face.height/23,style.underline_alpha??50)
        if(strike&&width>0)decorate(strike,line.height/2-line.ascent,style.strikethrough_alpha??50)
      }
    }
  }
}

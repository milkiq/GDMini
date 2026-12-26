import {Control,invalidateMinSize,offsetChanged} from './control.js'
import {Color,Vector2,Vector2i} from './value.js'
import {GDObject} from './object.js'
import {Resource} from './resource.js'
import {Transform2D,compose} from './affine.js'
import {alignment, fontLineHeight, paintRun, shape, type TextStyle, type FontRun, type RGBA, type CharFxCallback} from './font.js'
import type {Affine, DrawCommand} from './ports.js'

type LabelStyle = TextStyle & {line_spacing?:number; paragraph_spacing?:number}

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

export class Label extends Control {
  #style:LabelStyle={}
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
  constructor(){
    super()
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
  get_rendered_font_size(){return this.gdmini_ui.font_size??this.gdmini_ui.font?.size??16}
  get_line_height(_line=-1){return fontLineHeight(this.gdmini_ui.font,this.gdmini_ui.font_size)}
  get_line_count(){return this.#layout().runs.length}
  #layout(){
    const style=this.gdmini_ui
    if(this.#cache?.style===style)return this.#cache
    const runs=this.text.split('\n').map(text=>shape(style.font,text,style.font_size))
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

type ActiveEffect =
  | {kind:'wave';env:Map<unknown,unknown>;startChar:number}
  | {kind:'custom';name:string;effect:RichTextEffect;env:Map<unknown,unknown>;startChar:number}
type Span={text:string;color:RGBA;bgcolor?:RGBA;effects:readonly ActiveEffect[]}
type RichPiece=Span&{x:number;run:FontRun;start:number}
type RichLine={pieces:RichPiece[];width:number}

function parseHexColor(raw:string):RGBA|null{
  const hex=raw.startsWith('#')?raw.slice(1):raw
  if(!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(hex))return null
  const value=hex.padEnd(8,'f')
  const channel=(i:number)=>Number.parseInt(value.slice(i,i+2),16)/255
  return [channel(0),channel(2),channel(4),channel(6)]
}

function parseEffectEnv(rest:string):Map<unknown,unknown>{
  const env=new Map<unknown,unknown>()
  for(const m of rest.matchAll(/([A-Za-z_][A-Za-z0-9_]*)=([^\s]*)/g)){
    const key=m[1],raw=m[2]
    if(raw===''){env.set(key,true);continue}
    if(raw==='true'){env.set(key,true);continue}
    if(raw==='false'){env.set(key,false);continue}
    const num=Number(raw)
    env.set(key,Number.isFinite(num)?num:raw.replace(/^["']|["']$/g,''))
  }
  return env
}

function parseSpans(text:string,enabled:boolean,color:RGBA,customEffects:readonly RichTextEffect[]):Span[]{
  if(!enabled)return [{text,color,effects:[]}]
  const byName=new Map<string,RichTextEffect>()
  for(const e of customEffects){
    if(e&&typeof e.bbcode==='string'&&e.bbcode)byName.set(e.bbcode,e)
  }
  const result:Span[]=[]
  const colors:RGBA[]=[color]
  const bgcolors:(RGBA|undefined)[]=[undefined]
  const effects:ActiveEffect[]=[]
  let start=0,plainLen=0
  function add(chunk:string){
    if(!chunk)return
    result.push({text:chunk,color:colors[colors.length-1],bgcolor:bgcolors[bgcolors.length-1],effects:effects.slice()})
    plainLen+=Array.from(chunk).length
  }
  for(const match of text.matchAll(/\[([^\[\]]+)\]/g)){
    add(text.slice(start,match.index))
    const token=match[1].trim()
    if(token.startsWith('color=')){
      const parsed=parseHexColor(token.slice(6))
      if(!parsed)throw Error('Unsupported BBCode '+token)
      colors.push(parsed)
    }else if(token==='/color'){
      if(colors.length>1)colors.pop()
    }else if(token.startsWith('bgcolor=')){
      const parsed=parseHexColor(token.slice(8))
      if(!parsed)throw Error('Unsupported BBCode '+token)
      bgcolors.push(parsed)
    }else if(token==='/bgcolor'){
      if(bgcolors.length>1)bgcolors.pop()
    }else if(token==='lb'||token==='rb'){
      add(token==='lb'?'[':']')
    }else if(token==='wave'||token.startsWith('wave ')){
      effects.push({kind:'wave',env:parseEffectEnv(token.slice(4)),startChar:plainLen})
    }else if(token==='/wave'){
      for(let i=effects.length-1;i>=0;i--)if(effects[i].kind==='wave'){effects.splice(i,1);break}
    }else if(token.startsWith('/')){
      const closeName=token.slice(1)
      if(byName.has(closeName)){
        for(let i=effects.length-1;i>=0;i--){
          const eff=effects[i]
          if(eff.kind==='custom'&&eff.name===closeName){effects.splice(i,1);break}
        }
      }else throw Error('Unsupported BBCode '+token)
    }else{
      const sp=token.indexOf(' ')
      const tagName=sp<0?token:token.slice(0,sp)
      const effect=byName.get(tagName)
      if(effect){
        effects.push({kind:'custom',name:tagName,effect,env:parseEffectEnv(sp<0?'':token.slice(sp+1)),startChar:plainLen})
      }else throw Error('Unsupported BBCode '+token)
    }
    start=match.index!+match[0].length
  }
  add(text.slice(start))
  return result
}

type RichLayout={lines:RichLine[];width:number;height:number;stride:number;lineHeight:number}

// A separator consumed by a soft break must not move the line's alignment
// origin or participate in justification.
function trimBreakSpaces(line:RichLine,style:LabelStyle){
  const pieces=line.pieces
  while(pieces.length){
    const last=pieces[pieces.length-1],text=last.text.trimEnd()
    if(!text){pieces.pop();continue}
    if(last.text!==text){
      last.text=text
      last.run=shape(style.font,text,style.font_size)
    }
    line.width=Math.ceil(last.x+last.run[1])
    return
  }
  line.width=0
}

function justifyLine(line:RichLine,width:number,style:LabelStyle){
  const pieces=line.pieces
  const last=pieces[pieces.length-1]
  if(!last)return
  const advance=last.x+last.run[1]
  const text=pieces.map(p=>p.text).join('')
  const gaps=text.slice(0,-1).match(/[\s\u200b]/gu)?.length??0
  if(!gaps)return
  if(width<advance){
    // Unwrapped lines may tighten spaces down to one tenth of the font size.
    const size=style.font_size??style.font?.size??16
    width=Math.max(width,advance+gaps*(size*.1-shape(style.font,' ',style.font_size)[1]))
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
      [id,x+(offsets[end===undefined?i:end-1]??0),y,end,adv])]
    shift+=extra
  }
  line.width=Math.ceil(width)
}

function flow(spans:Span[],style:LabelStyle,mode:number,limit:number,fillWidth:number):RichLayout{
  const lines:RichLine[]=[]
  let cursor=0,line:RichLine,characters=0,paragraph=0
  // The default justification flags skip a wrapped paragraph's last line
  // but still justify a paragraph containing just one line.
  function endParagraph(){
    if(fillWidth>0&&lines.length===paragraph+1)justifyLine(line,fillWidth,style)
    paragraph=lines.length
  }
  function next(){
    line={width:0,pieces:[]}
    cursor=0
    lines.push(line)
  }
  function put(text:string,color:RGBA,bgcolor:RGBA|undefined,effects:readonly ActiveEffect[],split:boolean){
    const run=shape(style.font,text,style.font_size)
    if(split&&run[0]>limit){
      for(const ch of text)put(ch,color,bgcolor,effects,false)
      return
    }
    if(cursor&&cursor+run[1]>limit){
      trimBreakSpaces(line,style)
      if(fillWidth>0)justifyLine(line,fillWidth,style)
      next()
    }
    const start=characters
    characters+=Array.from(text).length
    if(!cursor&&lines.length>1&&/^\s+$/.test(text))return
    line.pieces.push({x:cursor,text,run,color,bgcolor,effects,start})
    cursor+=run[1]
    line.width=Math.ceil(cursor)
  }
  next()
  for(const {text,color,bgcolor,effects} of spans){
    const parts=text.split('\n')
    for(let i=0;i<parts.length;i++){
      if(i){endParagraph();next();characters++}
      const part=parts[i]
      if(!part)continue
      if(!mode||limit===Infinity||shape(style.font,part,style.font_size)[0]+cursor<=limit){
        put(part,color,bgcolor,effects,false)
      }else if(mode===1){
        for(const ch of part)put(ch,color,bgcolor,effects,false)
      }else{
        const words=part.match(/\s+|[\u3000-\u9fff]|[^\s\u3000-\u9fff]+/gu)??[]
        for(const word of words)put(word,color,bgcolor,effects,mode===3)
      }
    }
  }
  endParagraph()
  const h=fontLineHeight(style.font,style.font_size),stride=h+(style.line_spacing??0)
  return {lines,width:lines.reduce((w,l)=>Math.max(w,l.width),0),height:Math.max(h,h+(lines.length-1)*stride),stride,lineHeight:h}
}

export class RichTextLabel extends Control {
  #style:LabelStyle={}
  get gdmini_ui(){return this.#style}
  set gdmini_ui(v:LabelStyle){
    this.#style=v
    this.#cache=undefined
    if(this.#fitContent)this[invalidateMinSize]()
  }
  #text=''
  #bb=false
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
  constructor(){super();this.clip_contents=true}
  get text(){return this.#text}
  set text(value:string){
    if(typeof value!=='string'||/[\r\t]/.test(value))throw Error('Unsupported RichTextLabel text')
    if(this.#text!==value){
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
  append_text(value:string){this.text+=value}
  clear(){this.text=''}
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
      const spans=parseSpans(this.text,this.bbcode_enabled,style.font_color??[1,1,1,1],this.#effects)
      const plain=spans.map(s=>s.text).join('')
      this.#cache={style,spans,plain,count:Array.from(plain).length,layouts:new Map()}
    }
    return this.#cache
  }
  #layout(width:number){
    const limit=this.autowrap_mode&&width>0?width:Infinity
    const fillWidth=this.#h===3?width:0
    const key=fillWidth||limit
    const {layouts,spans,style}=this.#document()
    const cached=layouts.get(key)
    if(cached)return cached
    let source=spans
    if(!this.#behavior&&this.#count>=0){
      let remaining=this.#count
      source=[]
      for(const span of spans){
        if(!remaining)break
        const chars=Array.from(span.text).slice(0,remaining)
        source.push({text:chars.join(''),color:span.color,bgcolor:span.bgcolor,effects:span.effects})
        remaining-=chars.length
      }
    }
    const result=flow(source,style,this.autowrap_mode,limit,fillWidth)
    if(layouts.size>1)layouts.clear()
    layouts.set(key,result)
    return result
  }
  get_parsed_text(){return this.#document().plain}
  get_total_character_count(){return this.#document().count}
  get_line_count(){return this.#layout(this.size.x).lines.length}
  get_content_width(){return this.#layout(this.size.x).width}
  get_content_height(){return this.#layout(this.size.x).height}
  get_minimum_size(){
    if(!this.fit_content)return new Vector2()
    const width=Math.max(this.custom_minimum_size.x,this.offset_right-this.offset_left)
    const layout=this.#layout(width)
    return new Vector2(layout.width,layout.height)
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
    const fsize=style.font_size
    const outlineSize=style.outline_size??style.font?.outlineSize??0
    const hasOutline=!!style.font?.outline||(!!style.font?.dynamic&&outlineSize>0)
    const shadow=style.font_shadow_color
    const hPad=style.text_highlight_h_padding??3
    const vPad=style.text_highlight_v_padding??3
    if(this.#fxStart===undefined)this.#fxStart=time
    const elapsed=Math.max(0,time-this.#fxStart)
    let y=Math.max(0,Math.trunc((size.y-layout.height)*this.vertical_alignment/2))
    for(const line of layout.lines){
      const x=this.#h===3?0:Math.trunc((size.x-line.width)*this.#h/2)
      for(const {run,color,bgcolor,effects,x:offset,start} of line.pieces){
        const count=this.#behavior&&this.#count>=0?this.#count-start:Infinity
        if(count<=0)continue
        if(bgcolor&&run[0]>0){
          const bx=x+offset-hPad,by=y-vPad
          const bw=run[0]+hPad*2,bh=layout.lineHeight+vPad*2
          out.push({kind:'rect',size:new Vector2(bw,bh),color:new Color(...bgcolor),
            transform:compose(m,[1,0,0,1,bx,by])})
        }
        const fxPass=(isOutline:boolean):CharFxCallback|undefined=>effects.length?
          (idx,_cx,_cy,c)=>this.#evalEffects(effects,start+idx,elapsed,c,isOutline):undefined
        if(shadow&&shadow[3]>0){
          paintRun(out,m,style.font,run,x+offset+(style.shadow_offset_x??1),y+(style.shadow_offset_y??1),
            shadow,false,count,fsize,0,fxPass(false))
        }
        if(hasOutline){
          paintRun(out,m,style.font,run,x+offset,y,style.font_outline_color??[0,0,0,1],
            true,count,fsize,outlineSize,fxPass(true))
        }
        paintRun(out,m,style.font,run,x+offset,y,color,false,count,fsize,0,fxPass(false))
      }
      y+=layout.stride
    }
  }
}

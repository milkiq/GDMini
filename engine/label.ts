import {Control,invalidateMinSize,offsetChanged} from './control.js'
import {Vector2} from './value.js'
import {alignment, paintRun, shape, type TextStyle, type FontRun, type RGBA} from './font.js'
import type {Affine, DrawCommand} from './ports.js'

type LabelStyle = TextStyle & {line_spacing?:number; paragraph_spacing?:number; font_outline_color?:RGBA}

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
  get_rendered_font_size(){return this.gdmini_ui.font?.size??16}
  get_line_height(_line=-1){return this.gdmini_ui.font?.height??23}
  get_line_count(){return this.#layout().runs.length}
  #layout(){
    const style=this.gdmini_ui
    if(this.#cache?.style===style)return this.#cache
    const runs=this.text.split('\n').map(text=>shape(style.font,text))
    const h=this.get_line_height()
    const stride=h+(style.line_spacing??3)+(style.paragraph_spacing??0)
    const minimum=new Vector2(runs.reduce((width,run)=>Math.max(width,run[0]),1),h+(runs.length-1)*stride)
    return this.#cache={style,runs,minimum,stride}
  }
  get_minimum_size(){return this.#layout().minimum}
  drawCommands(m:Affine,out:DrawCommand[]){
    const {style,runs,minimum,stride}=this.#layout()
    const size=this.size
    let top=Math.trunc((size.y-minimum.y)*this.vertical_alignment/2)
    for(const run of runs){
      const x=Math.trunc((size.x-run[0])*this.horizontal_alignment/2)
      if(style.font?.outline)paintRun(out,m,style.font,run,x,top,style.font_outline_color??[0,0,0,1],true)
      paintRun(out,m,style.font,run,x,top,style.font_color??[1,1,1,1])
      top+=stride
    }
  }
}

type Span={text:string;color:RGBA}
type RichLine={pieces:{x:number;run:FontRun;color:RGBA;start:number}[];width:number}

function coloredSpans(text:string,enabled:boolean,color:RGBA):Span[]{
  if(!enabled)return [{text,color}]
  const result:Span[]=[],stack:RGBA[]=[color]
  let start=0
  function add(text:string){if(text)result.push({text,color:stack[stack.length-1]})}
  for(const match of text.matchAll(/\[([^\[\]]+)\]/g)){
    add(text.slice(start,match.index))
    const token=match[1]
    if(/^color=#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(token)){
      const value=token.slice(7).padEnd(8,'f')
      const channel=(i:number)=>Number.parseInt(value.slice(i,i+2),16)/255
      stack.push([channel(0),channel(2),channel(4),channel(6)])
    }else if(token==='/color'&&stack.length>1)stack.pop()
    else if(token==='lb'||token==='rb')add(token==='lb'?'[':']')
    else throw Error('Unsupported BBCode '+token)
    start=match.index!+match[0].length
  }
  if(stack.length!==1)throw Error('Unclosed BBCode color')
  add(text.slice(start))
  return result
}

type RichLayout={lines:RichLine[];width:number;height:number;stride:number}
function flow(spans:Span[],style:LabelStyle,mode:number,limit:number):RichLayout{
  const lines:RichLine[]=[]
  let cursor=0,line:RichLine,characters=0
  function next(){
    line={width:0,pieces:[]}
    cursor=0
    lines.push(line)
  }
  function put(text:string,color:RGBA,split:boolean){
    const run=shape(style.font,text)
    if(split&&run[0]>limit){
      for(const ch of text)put(ch,color,false)
      return
    }
    if(cursor&&cursor+run[1]>limit)next()
    const start=characters
    characters+=Array.from(text).length
    if(!cursor&&lines.length>1&&/^\s+$/.test(text))return
    line.pieces.push({x:cursor,run,color,start})
    cursor+=run[1]
    line.width=Math.ceil(cursor)
  }
  next()
  for(const {text,color} of spans){
    const parts=text.split('\n')
    for(let i=0;i<parts.length;i++){
      if(i){next();characters++}
      const part=parts[i]
      if(!part)continue
      if(!mode||limit===Infinity||shape(style.font,part)[0]+cursor<=limit){
        put(part,color,false)
      }else if(mode===1){
        for(const ch of part)put(ch,color,false)
      }else{
        // Break at whitespace or an ideograph. Word-smart mode also permits
        // a break inside a single token wider than its available line.
        const words=part.match(/\s+|[\u3000-\u9fff]|[^\s\u3000-\u9fff]+/gu)??[]
        for(const word of words)put(word,color,mode===3)
      }
    }
  }
  const h=style.font?.height??23,stride=h+(style.line_spacing??0)
  return {lines,width:lines.reduce((w,l)=>Math.max(w,l.width),0),height:h+(lines.length-1)*stride,stride}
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
  #cache?:{style:LabelStyle;spans:Span[];plain:string;count:number;layouts:Map<number,RichLayout>}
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
    if(this.#text!==value){this.#text=value;this.#cache=undefined;if(this.#fitContent)this[invalidateMinSize]()}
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
  set horizontal_alignment(mode:number){this.#h=alignment(mode)}
  get vertical_alignment(){return this.#v}
  set vertical_alignment(mode:number){this.#v=alignment(mode)}
  set_horizontal_alignment(mode:number){this.horizontal_alignment=mode}
  get_horizontal_alignment(){return this.horizontal_alignment}
  set_vertical_alignment(mode:number){this.vertical_alignment=mode}
  get_vertical_alignment(){return this.vertical_alignment}
  #document(){
    const style=this.gdmini_ui
    if(this.#cache?.style!==style){
      const spans=coloredSpans(this.text,this.bbcode_enabled,style.font_color??[1,1,1,1])
      // A typewriter can read both values for every character. Count Unicode
      // code points once per document rather than reshaping or rescanning it.
      const plain=spans.map(s=>s.text).join('')
      this.#cache={style,spans,plain,count:Array.from(plain).length,layouts:new Map()}
    }
    return this.#cache
  }
  #layout(width:number){
    const limit=this.autowrap_mode&&width>0?width:Infinity
    const {layouts,spans,style}=this.#document()
    const cached=layouts.get(limit)
    if(cached)return cached
    let source=spans
    if(!this.#behavior&&this.#count>=0){
      let remaining=this.#count
      source=[]
      for(const span of spans){
        if(!remaining)break
        const chars=Array.from(span.text).slice(0,remaining)
        source.push({text:chars.join(''),color:span.color})
        remaining-=chars.length
      }
    }
    const result=flow(source,style,this.autowrap_mode,limit)
    if(layouts.size>1)layouts.clear()
    layouts.set(limit,result)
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
  drawCommands(m:Affine,out:DrawCommand[]){
    const size=this.size
    const layout=this.#layout(size.x)
    let y=Math.max(0,Math.trunc((size.y-layout.height)*this.vertical_alignment/2))
    for(const line of layout.lines){
      const x=Math.trunc((size.x-line.width)*this.horizontal_alignment/2)
      for(const {run,color,x:offset,start} of line.pieces){
        const count=this.#behavior&&this.#count>=0?this.#count-start:Infinity
        if(count>0)paintRun(out,m,this.gdmini_ui.font,run,x+offset,y,color,false,count)
      }
      y+=layout.stride
    }
  }
}

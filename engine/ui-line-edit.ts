import {Control,Signal,displayText,guiFocusGained,guiFocusLost,guiKey,invalidateMinSize,translationChanged} from './control.js'
import {internalActive,internalStep} from './tree.js'
import {alive,defer} from './object.js'
import {bounds,compose} from './affine.js'
import {Vector2} from './value.js'
import {drawBox,type FlatBox} from './ui.js'
import {fontLineHeight,hostFont,paintRun,shape,textColumns,type FontRun,type RGBA,type TextStyle} from './font.js'
import type {Affine,DrawCommand,InputEventKey,PointerEvent2D,TextInputSession,TextInputState} from './ports.js'

type LineStyle=TextStyle&{
  normal?:FlatBox;read_only?:FlatBox;focus?:FlatBox
  font_placeholder_color?:RGBA;font_uneditable_color?:RGBA;font_selected_color?:RGBA
  caret_width?:number;caret_color?:RGBA;selection_color?:RGBA;minimum_character_width?:number
  clear_button_color?:RGBA;clear_button_color_pressed?:RGBA
}
const normal:FlatBox={margins:[4,4,4,4],color:[.1,.1,.1,.6],radius:3,smooth:true}
const focus:FlatBox={margins:[4,4,4,4],edge:[.86,.86,.86,.65],border:1,radius:3,smooth:true}
const singleLine=(s:string)=>s.replace(/[\r\n\t]/g,'')
const clamp=(n:number,max:number)=>Math.max(0,Math.min(Math.trunc(n),max))

export class LineEdit extends Control {
  readonly text_changed=new Signal<[string]>(this)
  readonly text_change_rejected=new Signal<[string]>(this)
  readonly text_submitted=new Signal<[string]>(this)
  readonly editing_toggled=new Signal<[boolean]>(this)
  #style:LineStyle
  #text=''
  #placeholder=''
  #chars:string[]=[]
  #max=0
  #caret=0
  #start=0
  #end=0
  #selecting=true
  #editing=false
  #editable=true
  #virtual=true
  #type=0
  #align=0
  #secret=false
  #mask='•'
  #expand=false
  #clear=false
  #blinkTime=0
  #scroll=0
  #deferred=false
  #revision=0
  #session?:TextInputSession
  #drag?:{id:number;anchor:number;clear:boolean;selectAll:boolean}
  #cache?:{run:FontRun;columns:number[]}
  keep_editing_on_text_submit=false
  shortcut_keys_enabled=true
  deselect_on_focus_loss_enabled=true
  select_all_on_focus=false
  virtual_keyboard_show_on_focus=true
  caret_blink=false
  caret_blink_interval=.65
  caret_force_displayed=false
  flat=false
  constructor(style:LineStyle={}){
    super()
    this.#style=style
    this.focus_mode=2
    this[guiKey]=event=>this.#key(event)
    this[guiFocusGained]=()=>this.#begin(this.virtual_keyboard_show_on_focus)
    this[guiFocusLost]=()=>{
      this.#drag=undefined
      if(this.#editing)this.#finish()
      else if(this.deselect_on_focus_loss_enabled)this.deselect()
    }
  }
  get gdmini_ui(){return this.#style}
  set gdmini_ui(style:LineStyle){this.#style=style;this.#cache=undefined;this[invalidateMinSize]()}
  get text(){return this.#text}
  set text(value:string){
    const next=this.#limit(Array.from(singleLine(value)),0)
    this.#set(next,0)
  }
  get placeholder_text(){return this.#placeholder}
  set placeholder_text(value:string){this.#placeholder=singleLine(value);this.#invalidate()}
  get alignment(){return this.#align}
  set alignment(value:number){
    if(!Number.isInteger(value)||value<0||value>3)throw RangeError('Invalid LineEdit alignment')
    this.#align=value
  }
  get max_length(){return this.#max}
  set max_length(v:number){
    if(!Number.isSafeInteger(v)||v<0)throw RangeError('Invalid LineEdit max_length')
    this.#max=v
    this.text=this.text
  }
  get caret_column(){return this.#caret}
  set caret_column(v:number){this.#caret=clamp(v,this.#chars.length);this.#sync()}
  get selecting_enabled(){return this.#selecting}
  set selecting_enabled(v:boolean){this.#selecting=v;if(!v)this.deselect()}
  get editable(){return this.#editable}
  set editable(v:boolean){
    if(this.#editable===v)return
    this.#editable=v
    if(!v)this.#finish()
    else if(this.has_focus())this.#begin(true)
  }
  get secret(){return this.#secret}
  set secret(v:boolean){this.#secret=v;this.#invalidate();this.#sync()}
  get secret_character(){return this.#mask}
  set secret_character(value:string){this.#mask=Array.from(value)[0]??'';this.#invalidate()}
  get expand_to_text_length(){return this.#expand}
  set expand_to_text_length(v:boolean){this.#expand=v;this[invalidateMinSize]()}
  get clear_button_enabled(){return this.#clear}
  set clear_button_enabled(v:boolean){this.#clear=v;this[invalidateMinSize]()}
  get virtual_keyboard_enabled(){return this.#virtual}
  set virtual_keyboard_enabled(v:boolean){
    if(v===this.#virtual)return
    this.#virtual=v
    if(!v)this.#close()
    else if(this.#editing)this.#open()
  }
  get virtual_keyboard_type(){return this.#type}
  set virtual_keyboard_type(v:number){
    if(!Number.isInteger(v)||v<0||v>7)throw RangeError('Invalid LineEdit keyboard type')
    this.#type=v
    this.#sync()
  }
  set_text(v:string){this.text=v}
  get_text(){return this.text}
  set_placeholder(v:string){this.placeholder_text=v}
  get_placeholder(){return this.placeholder_text}
  set_horizontal_alignment(v:number){this.alignment=v}
  get_horizontal_alignment(){return this.alignment}
  set_max_length(v:number){this.max_length=v}
  get_max_length(){return this.max_length}
  set_caret_column(v:number){this.caret_column=v}
  get_caret_column(){return this.caret_column}
  set_caret_blink_enabled(v:boolean){this.caret_blink=v}
  is_caret_blink_enabled(){return this.caret_blink}
  set_caret_blink_interval(v:number){this.caret_blink_interval=v}
  get_caret_blink_interval(){return this.caret_blink_interval}
  set_caret_force_displayed(v:boolean){this.caret_force_displayed=v}
  is_caret_force_displayed(){return this.caret_force_displayed}
  set_editable(v:boolean){this.editable=v}
  is_editable(){return this.editable}
  is_editing(){return this.#editing}
  set_secret(v:boolean){this.secret=v}
  is_secret(){return this.secret}
  set_secret_character(v:string){this.secret_character=v}
  get_secret_character(){return this.secret_character}
  set_keep_editing_on_text_submit(v:boolean){this.keep_editing_on_text_submit=v;this.#sync()}
  is_editing_kept_on_text_submit(){return this.keep_editing_on_text_submit}
  set_flat(v:boolean){this.flat=v}
  is_flat(){return this.flat}
  set_expand_to_text_length_enabled(v:boolean){this.expand_to_text_length=v}
  is_expand_to_text_length_enabled(){return this.expand_to_text_length}
  set_clear_button_enabled(v:boolean){this.clear_button_enabled=v}
  is_clear_button_enabled(){return this.clear_button_enabled}
  set_shortcut_keys_enabled(v:boolean){this.shortcut_keys_enabled=v}
  is_shortcut_keys_enabled(){return this.shortcut_keys_enabled}
  set_selecting_enabled(v:boolean){this.selecting_enabled=v}
  is_selecting_enabled(){return this.selecting_enabled}
  set_deselect_on_focus_loss_enabled(v:boolean){this.deselect_on_focus_loss_enabled=v}
  is_deselect_on_focus_loss_enabled(){return this.deselect_on_focus_loss_enabled}
  set_select_all_on_focus(v:boolean){this.select_all_on_focus=v}
  is_select_all_on_focus(){return this.select_all_on_focus}
  set_virtual_keyboard_enabled(v:boolean){this.virtual_keyboard_enabled=v}
  is_virtual_keyboard_enabled(){return this.virtual_keyboard_enabled}
  set_virtual_keyboard_show_on_focus(v:boolean){this.virtual_keyboard_show_on_focus=v}
  get_virtual_keyboard_show_on_focus(){return this.virtual_keyboard_show_on_focus}
  set_virtual_keyboard_type(v:number){this.virtual_keyboard_type=v}
  get_virtual_keyboard_type(){return this.virtual_keyboard_type}
  has_selection(){return this.#end>this.#start}
  get_selected_text(){return this.#chars.slice(this.#start,this.#end).join('')}
  get_selection_from_column(){return this.has_selection()?this.#start:-1}
  get_selection_to_column(){return this.has_selection()?this.#end:-1}
  select(from=0,to=-1){
    if(!this.selecting_enabled)return
    if(from===0&&to===0){this.deselect();return}
    const n=this.#chars.length
    from=clamp(from,n)
    to=to<0?n:clamp(to,n)
    if(from>=to)return
    this.#start=from
    this.#end=to
    this.#sync()
  }
  select_all(){this.select()}
  deselect(){this.#start=this.#end=0;this.#sync()}
  #extend(anchor:number,caret:number){
    this.#caret=clamp(caret,this.#chars.length)
    if(this.selecting_enabled){
      this.#start=Math.min(anchor,this.#caret)
      this.#end=Math.max(anchor,this.#caret)
    }
    this.#sync()
  }
  #limit(input:string[],used:number){
    if(!this.#max||used+input.length<=this.#max)return input
    const free=Math.max(0,this.#max-used)
    this.text_change_rejected.emit(input.slice(free).join(''))
    return input.slice(0,free)
  }
  #invalidate(){
    this.#cache=undefined
    if(this.#expand)this[invalidateMinSize]()
  }
  override [translationChanged](){this.#invalidate()}
  #set(chars:string[],caret:number,start=0,end=0){
    this.#chars=chars
    this.#text=chars.join('')
    this.#caret=clamp(caret,chars.length)
    this.#start=clamp(start,chars.length)
    this.#end=clamp(end,chars.length)
    this.#invalidate()
    this.#sync()
  }
  #changed(){
    this.#deferred=false
    this.text_changed.emit(this.#text)
  }
  #queueChange(){
    if(this.#deferred||!this.is_inside_tree())return
    this.#deferred=true
    this[defer](()=>{if(this[alive]&&this.#deferred)this.#changed()})
  }
  clear(){
    const changed=this.#text!==''
    this.#set([],0)
    if(changed)this.#changed()
  }
  insert_text_at_caret(text:string){
    const chars=this.#chars,index=this.#caret
    const insert=this.#limit(Array.from(singleLine(text)),chars.length)
    this.#set(chars.slice(0,index).concat(insert,chars.slice(index)),index+insert.length,this.#start,this.#end)
  }
  delete_char_at_caret(){
    if(!this.#caret)return
    this.#set(this.#chars.slice(0,this.#caret-1).concat(this.#chars.slice(this.#caret)),this.#caret-1)
    this.#changed()
  }
  delete_text(from:number,to:number){
    if(from<0||to>this.#chars.length||from>to)return
    const caret=this.#caret-Math.max(0,Math.min(this.#caret-from,to-from))
    this.#set(this.#chars.slice(0,from).concat(this.#chars.slice(to)),caret)
    this.#queueChange()
  }
  // A host reports a replacement string. Preserve a matching suffix when a
  // paste in the middle exceeds max_length, so only the insertion is clipped.
  #input(text:string,start?:number,end?:number,backward=false){
    const old=this.#chars,previous=this.#text
    let next=Array.from(singleLine(text))
    if(this.#max&&next.length>this.#max){
      let prefix=0,suffix=0
      while(prefix<old.length&&old[prefix]===next[prefix])prefix++
      while(suffix<old.length-prefix&&old[old.length-1-suffix]===next[next.length-1-suffix])suffix++
      const insert=this.#limit(next.slice(prefix,next.length-suffix),prefix+suffix)
      next=next.slice(0,prefix).concat(insert,next.slice(next.length-suffix))
      start=end=prefix+insert.length
    }
    const a=clamp(start??next.length,next.length),b=clamp(end??a,next.length)
    this.#set(next,backward?a:b,this.selecting_enabled?a:0,this.selecting_enabled?b:0)
    if(this.#text!==previous)this.#queueChange()
  }
  #snapshot():TextInputState{
    const selected=this.has_selection()
    return {text:this.#text,start:selected?this.#start:this.#caret,end:selected?this.#end:this.#caret,
      backward:selected&&this.#caret===this.#start,maxLength:this.#max,secret:this.secret,
      keyboardType:this.virtual_keyboard_type,keepEditing:this.keep_editing_on_text_submit}
  }
  #sync(){
    this.#blinkTime=0
    this.#session?.update(this.#snapshot())
  }
  #open(){
    if(!this.#virtual||this.#session||!this.#editing||!this.is_inside_tree())return
    const port=this.get_tree().services.textInput
    if(!port)return
    const revision=++this.#revision,current=()=>this.#revision===revision&&this.#editing&&this.has_focus()
    const session=port.open(this.#snapshot(),{
      change:(text,start,end,backward)=>{if(current())this.#input(text,start,end,backward)},
      submit:()=>{if(current())this.#submit()},
      dismiss:()=>{if(current())this.#finish()}
    })
    if(current())this.#session=session
    else session?.close()
  }
  #close(){
    this.#revision++
    const prior=this.#session
    this.#session=undefined
    prior?.close()
  }
  #begin(keyboard:boolean){
    if(!this.#editable||this.#editing)return
    this.#editing=true
    if(this.select_all_on_focus)this.select_all()
    if(keyboard)this.#open()
    if(this.#editing)this.editing_toggled.emit(true)
  }
  #finish(){
    if(!this.#editing)return
    this.unedit()
    this.editing_toggled.emit(false)
  }
  edit(hide_focus=false){
    if(!this.is_inside_tree())return
    if(!this.has_focus()){this.grab_focus(hide_focus);return}
    if(this.#editable&&!this.#editing){
      this.#editing=true
      if(this.select_all_on_focus)this.select_all()
      this.#open()
    }
  }
  unedit(){
    if(!this.#editing)return
    this.#editing=false
    this.#close()
    if(this.deselect_on_focus_loss_enabled)this.deselect()
  }
  #submit(){
    if(this.#deferred)this.#changed()
    this.text_submitted.emit(this.#text)
    if(!this.keep_editing_on_text_submit)this.#finish()
  }
  #key(e:InputEventKey){
    if(!e.pressed||!this.editable)return
    const key=e.keycode,mods=e.modifiers
    if(key===4194306)return // Let the viewport choose the next tab stop.
    if(key===4194309||key===4194310){
      if(!e.echo){
        if(this.#editing)this.#submit()
        else this.#begin(true)
      }
    }else if(!this.#editing)return
    else if(key===4194305)this.#finish()
    else if(e.nativeEditing){
      // The browser owns composition, paste, physical key repeats and
      // native selection. Only the committed input event changes the text.
    }else if((mods.ctrl||mods.meta)&&key===65&&this.shortcut_keys_enabled)this.select_all()
    else if(key===4194317||key===4194318||key===4194319||key===4194321){
      const anchor=this.has_selection()?(this.#caret===this.#start?this.#end:this.#start):this.#caret
      const left=key===4194319
      let target=key===4194317?0:key===4194318?this.#chars.length:this.#caret+(left?-1:1)
      if(!mods.shift&&this.has_selection()&&(key===4194319||key===4194321))target=left?this.#start:this.#end
      this.#extend(mods.shift?anchor:clamp(target,this.#chars.length),target)
    }else if(key===4194308||key===4194312){
      if(this.has_selection())this.delete_text(this.#start,this.#end)
      else if(key===4194308)this.delete_char_at_caret()
      else if(this.#caret<this.#chars.length)this.delete_text(this.#caret,this.#caret+1)
    }else if(!mods.ctrl&&!mods.meta&&!mods.alt){
      const cp=e.unicode||(key>=32&&key<127?(key>=65&&key<=90&&!mods.shift?key+32:key):0)
      if(cp<32||cp>0x10ffff||cp===127)return
      const a=this.has_selection()?this.#start:this.#caret,b=this.has_selection()?this.#end:this.#caret
      this.#input(this.#chars.slice(0,a).join('')+String.fromCodePoint(cp)+this.#chars.slice(b).join(''),a+1)
    }else return
    this.accept_event()
  }
  [internalActive](physics:boolean){return !physics&&this.#editing&&this.caret_blink}
  [internalStep](_physics:boolean,delta:number){this.#blinkTime+=delta}
  #layout(){
    if(!this.#cache){
      const text=this.#text?(this.secret?this.#mask.repeat(this.#chars.length):this.#text):displayText(this,this.#placeholder)
      const run=shape(this.#style.font??hostFont,text,this.#style.font_size)
      this.#cache={run,columns:textColumns(run,this.#chars.length)}
    }
    return this.#cache
  }
  get_minimum_size(){
    const s=this.#style,font=s.font??hostFont,box=s.normal??normal,readonly=s.read_only??normal
    const [l,t,r,b]=box.margins,[left,top,right,bottom]=readonly.margins
    const em=shape(font,'W',s.font_size)[1]
    const minimum=(s.minimum_character_width??4)*em
    const width=Math.max(minimum,this.#expand?this.#layout().run[1]+(s.caret_width??1):0)
    return new Vector2(width+Math.max(l+r,left+right)+(this.#clear?16:0),
      Math.max(this.#clear?16:0,fontLineHeight(font,s.font_size))+Math.max(t+b,top+bottom))
  }
  #geometry(){
    const style=this.#style,box=(this.editable?style.normal:style.read_only)??normal
    const [l,t,r,b]=box.margins,{run,columns}=this.#layout()
    const clear=this.editable&&this.#clear&&!!this.text
    const available=Math.max(0,this.size.x-l-r-(clear?16:0))
    const align=this.#align===1?.5:this.#align===2?1:0
    const caretWidth=style.caret_width??1
    const maxScroll=Math.max(0,run[1]-available+caretWidth)
    const caret=columns[this.#caret]
    this.#scroll=Math.max(0,Math.min(maxScroll,caret,Math.max(this.#scroll,caret+caretWidth-available)))
    const x=l+Math.max(0,available-run[1])*align-this.#scroll
    const height=fontLineHeight(style.font,style.font_size)
    return {box,l,t,b,clear,available,run,columns,caret,caretWidth,x,y:t+(this.size.y-t-b-height)/2,height}
  }
  get_scroll_offset(){this.#geometry();return -this.#scroll}
  override nativeGuiInput(e:PointerEvent2D){
    if(('emulated' in e?e.emulated:e.emulatesMouse)||('button_index' in e&&e.button_index!==1))return
    const drag=this.#drag
    if('relative' in e&&drag?.id!==e.index)return
    const g=this.#geometry(),at=e.position.x-g.x
    const overClear=g.clear&&e.position.x>=g.l+g.available&&e.position.x<this.size.x&&
      e.position.y>=0&&e.position.y<this.size.y
    let column=0
    while(column<this.#chars.length&&at>=(g.columns[column]+g.columns[column+1])/2)column++
    if('relative' in e){
      if(drag&&!drag.clear){drag.selectAll=false;this.#extend(drag.anchor,column)}
    }else if(e.pressed){
      if(drag)return
      this.grab_focus(true)
      if(!this.has_focus())return
      if(!this.#editing)this.#begin(true)
      this.#open()
      const selectAll=this.select_all_on_focus&&this.has_selection()&&this.#start===0&&this.#end===this.#chars.length
      this.#drag={id:e.index,anchor:column,clear:overClear,selectAll}
      if(!overClear)this.#extend(column,column)
    }else if(drag?.id===e.index){
      this.#drag=undefined
      if(e.canceled)return
      if(drag.clear&&overClear)this.clear()
      else if(drag.selectAll)this.select_all()
    }
  }
  drawCommands(m:Affine,out:DrawCommand[]){
    const s=this.#style,font=s.font??hostFont,g=this.#geometry()
    if(!this.flat)drawBox(out,m,this.size,g.box)
    if(this.has_focus(true))drawBox(out,m,this.size,s.focus??focus)
    const rect=(x:number,y:number,w:number,h:number,color:RGBA)=>{
      if(w>0&&h>0)drawBox(out,compose(m,[1,0,0,1,x,y]),new Vector2(w,h),{margins:[0,0,0,0],color})
    }
    if(g.clear){
      const ink=(this.#drag?.clear?s.clear_button_color_pressed:s.clear_button_color)??[.9,.9,.9,1]
      for(let i=0;i<9;i++){
        const x=g.l+g.available+3+i,y=this.size.y/2-5
        rect(x,y+i,2,2,ink)
        rect(x,y+8-i,2,2,ink)
      }
    }
    const begin=out.length
    const selection=this.has_selection()
    if(selection)rect(g.x+g.columns[this.#start],g.y,g.columns[this.#end]-g.columns[this.#start],g.height,
      s.selection_color??[.42,.58,.85,.55])
    const color=!this.#text?s.font_placeholder_color??[.9,.9,.9,.55]:this.editable?
      s.font_color??[.9,.9,.9,1]:s.font_uneditable_color??[.9,.9,.9,.5]
    const outline=s.outline_size??font.outlineSize??0
    if(outline)paintRun(out,m,font,g.run,g.x,g.y,s.font_outline_color??[0,0,0,1],true,Infinity,s.font_size,outline)
    paintRun(out,m,font,g.run,g.x,g.y,color,false,Infinity,s.font_size,undefined,
      selection?(i,_x,_y,base)=>{
        const end=g.run[2][i][3]??i+1
        return {visible:true,color:end>this.#start&&end<=this.#end?s.font_selected_color??[1,1,1,1]:base,
          offsetX:0,offsetY:0}
      }:undefined)
    if(this.caret_force_displayed||(this.#editing&&(!this.caret_blink||
        Math.floor(this.#blinkTime/Math.max(.01,this.caret_blink_interval))%2===0)))
      rect(g.x+g.caret,g.y,g.caretWidth,g.height,s.caret_color??[1,1,1,1])
    const clip=bounds(compose(m,[1,0,0,1,g.l,g.t]),new Vector2(g.available,this.size.y-g.t-g.b))
    for(let i=begin;i<out.length;i++)out[i].clip=clip
  }
}

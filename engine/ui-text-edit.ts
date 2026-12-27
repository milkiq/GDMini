import {Control,Signal,displayText,guiFocusGained,guiFocusLost,guiKey,invalidateMinSize,leaving,offsetChanged,
  translationChanged} from './control.js'
import {internalActive,internalStep} from './tree.js'
import {alive,defer} from './object.js'
import {bounds,compose} from './affine.js'
import {Color,Rect2i,Vector2,Vector2i,markPacked} from './value.js'
import {drawBox,type FlatBox} from './ui.js'
import {HScrollBar,VScrollBar} from './ui-scroll.js'
import {TextBuffer,type LineEditRange} from './ui-text-buffer.js'
import {columnAt,rowAt,textRows,type Row,type TextRows} from './ui-text-wrap.js'
import {fontLineHeight,hostFont,paintRun,type RGBA,type TextStyle} from './font.js'
import type {Affine,DrawCommand,InputEventKey,PointerEvent2D,TextInputSession,TextInputState} from './ports.js'

type EditStyle=TextStyle&{
  normal?:FlatBox;read_only?:FlatBox;focus?:FlatBox;font_selected_color?:RGBA
  font_readonly_color?:RGBA;font_placeholder_color?:RGBA;caret_color?:RGBA
  selection_color?:RGBA;current_line_color?:RGBA;line_spacing?:number;caret_width?:number
}
type Layout=TextRows&{view:Vector2;page:number;space:number;lineHeight:number;left:number;top:number;height:number}
const normal:FlatBox={margins:[4,4,4,4],color:[.1,.1,.1,.6],radius:3,smooth:true}
const disabled:FlatBox={...normal,color:[.1,.1,.1,.3]}
const focus:FlatBox={margins:[4,4,4,4],edge:[1,1,1,.75],border:2,radius:3,smooth:true}
const base:RGBA=[.875,.875,.875,1]
const clamp=(n:number,max:number)=>Math.max(0,Math.min(max,Math.trunc(n)))
const invalid=new Vector2i(-1,-1)

export class TextEdit extends Control {
  readonly text_changed=new Signal(this)
  readonly text_set=new Signal(this)
  readonly caret_changed=new Signal(this)
  readonly lines_edited_from=new Signal<[number,number]>(this)
  readonly #doc=new TextBuffer((edits,set,moved)=>this.#notice(edits,set,moved))
  readonly #h=new HScrollBar()
  readonly #v=new VScrollBar()
  #style:EditStyle
  #layout?:Layout
  #placeholder=''
  #tab=4
  #wrap=0
  #break=3
  #fitH=false
  #fitW=false
  #pastEnd=false
  #editable=true
  #selecting=true
  #virtual=true
  #changeQueued=false
  #caretQueued=false
  #reveal=false
  #columnX?:number
  #session?:TextInputSession
  #revision=0
  #drag?:{id:number;anchor:number}
  #time=0
  shortcut_keys_enabled=true
  deselect_on_focus_loss_enabled=true
  tab_input_mode=true
  virtual_keyboard_show_on_focus=true
  caret_type=0
  caret_blink=false
  caret_blink_interval=.65
  caret_draw_when_editable_disabled=false
  caret_move_on_right_click=true
  highlight_current_line=false
  constructor(style:EditStyle={}){
    super()
    this.#style=style
    this.focus_mode=2
    this.clip_contents=true
    this.#v.name='_v_scroll'
    this.#h.name='_h_scroll'
    for(const bar of [this.#v,this.#h]){
      bar.focus_mode=0
      bar.visible=false
      this.add_child(bar,false,2)
    }
    this[guiFocusGained]=()=>{if(this.virtual_keyboard_show_on_focus)this.#open()}
    this[guiFocusLost]=()=>{
      this.#drag=undefined
      this.#close()
      if(this.deselect_on_focus_loss_enabled)this.deselect()
    }
    this[guiKey]=e=>this.#key(e)
  }
  override [leaving](){this.#close();super[leaving]()}
  override [translationChanged](){this.#dirty()}
  [offsetChanged](){if(this.#fitH&&this.#wrap)this[invalidateMinSize]()}
  [internalActive](physics:boolean){return !physics&&this.caret_blink&&this.has_focus()}
  [internalStep](_physics:boolean,dt:number){this.#time+=dt}
  get gdmini_ui(){return this.#style}
  set gdmini_ui(s:EditStyle){this.#style=s;this.#dirty();this[invalidateMinSize]()}
  #dirty(){
    this.#layout=undefined
    if(this.#fitW||this.#fitH)this[invalidateMinSize]()
  }
  #notice(edits:LineEditRange[],set:boolean,moved:boolean){
    if(edits.length)this.#dirty()
    if(moved||edits.length){
      this.#columnX=undefined
      this.#reveal=true
    }
    this.#time=0
    this.#session?.update(this.#snapshot())
    for(const [a,b] of edits)this.lines_edited_from.emit(a,b)
    if(set)this.text_set.emit()
    if(!this.is_inside_tree())return
    // Text assignment has its own immediate signal. Interactive edits and
    // caret moves each coalesce into one notification on the message queue.
    if(edits.length&&!set&&!this.#changeQueued){
      this.#changeQueued=true
      this[defer](()=>{this.#changeQueued=false;if(this[alive])this.text_changed.emit()})
    }
    if(moved&&!this.#caretQueued){
      this.#caretQueued=true
      this[defer](()=>{this.#caretQueued=false;if(this[alive])this.caret_changed.emit()})
    }
  }
  get text(){return this.#doc.text}
  set text(value:string){this.#doc.set(value,this.#editable)}
  get placeholder_text(){return this.#placeholder}
  set placeholder_text(v:string){this.#placeholder=v;this.#dirty()}
  get editable(){return this.#editable}
  set editable(v:boolean){
    if(this.#editable===v)return
    this.#editable=v
    this.#dirty()
    if(!v)this.#close()
    else if(this.has_focus())this.#open()
  }
  get selecting_enabled(){return this.#selecting}
  set selecting_enabled(v:boolean){this.#selecting=v;if(!v)this.deselect()}
  get virtual_keyboard_enabled(){return this.#virtual}
  set virtual_keyboard_enabled(v:boolean){
    this.#virtual=v
    if(!v)this.#close()
    else if(this.has_focus())this.#open()
  }
  get wrap_mode(){return this.#wrap}
  set wrap_mode(v:number){
    if(v!==0&&v!==1)throw RangeError('Invalid TextEdit wrapping mode')
    this.#wrap=v
    this.#dirty()
  }
  get autowrap_mode(){return this.#break}
  set autowrap_mode(v:number){
    if(![0,1,2,3].includes(v))throw RangeError('Invalid TextEdit break mode')
    this.#break=v
    this.#dirty()
  }
  get scroll_fit_content_height(){return this.#fitH}
  set scroll_fit_content_height(v:boolean){this.#fitH=v;this.#dirty();this[invalidateMinSize]()}
  get scroll_fit_content_width(){return this.#fitW}
  set scroll_fit_content_width(v:boolean){this.#fitW=v;this.#dirty();this[invalidateMinSize]()}
  get scroll_past_end_of_file(){return this.#pastEnd}
  set scroll_past_end_of_file(v:boolean){this.#pastEnd=v;this.#dirty()}
  get scroll_vertical(){this.#arrange();return this.#v.value}
  set scroll_vertical(v:number){this.#reveal=false;this.#arrange();this.#v.value=v}
  get scroll_horizontal(){this.#arrange();return Math.trunc(this.#h.value)}
  set scroll_horizontal(v:number){this.#reveal=false;this.#arrange();this.#h.value=Math.trunc(v)}
  set_editable(v:boolean){this.editable=v}
  is_editable(){return this.editable}
  set_tab_size(v:number){
    if(!Number.isInteger(v)||v<1||v>256)throw RangeError('Invalid TextEdit tab size')
    this.#tab=v
    this.#dirty()
  }
  get_tab_size(){return this.#tab}
  set_tab_input_mode(v:boolean){this.tab_input_mode=v}
  get_tab_input_mode(){return this.tab_input_mode}
  set_shortcut_keys_enabled(v:boolean){this.shortcut_keys_enabled=v}
  is_shortcut_keys_enabled(){return this.shortcut_keys_enabled}
  set_virtual_keyboard_enabled(v:boolean){this.virtual_keyboard_enabled=v}
  is_virtual_keyboard_enabled(){return this.virtual_keyboard_enabled}
  set_virtual_keyboard_show_on_focus(v:boolean){this.virtual_keyboard_show_on_focus=v}
  get_virtual_keyboard_show_on_focus(){return this.virtual_keyboard_show_on_focus}
  set_selecting_enabled(v:boolean){this.selecting_enabled=v}
  is_selecting_enabled(){return this.selecting_enabled}
  set_deselect_on_focus_loss_enabled(v:boolean){this.deselect_on_focus_loss_enabled=v}
  is_deselect_on_focus_loss_enabled(){return this.deselect_on_focus_loss_enabled}
  set_caret_type(v:number){this.caret_type=v}
  get_caret_type(){return this.caret_type}
  set_caret_blink_enabled(v:boolean){this.caret_blink=v}
  is_caret_blink_enabled(){return this.caret_blink}
  set_caret_blink_interval(v:number){this.caret_blink_interval=v}
  get_caret_blink_interval(){return this.caret_blink_interval}
  set_draw_caret_when_editable_disabled(v:boolean){this.caret_draw_when_editable_disabled=v}
  is_drawing_caret_when_editable_disabled(){return this.caret_draw_when_editable_disabled}
  set_move_caret_on_right_click_enabled(v:boolean){this.caret_move_on_right_click=v}
  is_move_caret_on_right_click_enabled(){return this.caret_move_on_right_click}
  set_highlight_current_line(v:boolean){this.highlight_current_line=v}
  is_highlight_current_line_enabled(){return this.highlight_current_line}
  set_fit_content_height_enabled(v:boolean){this.scroll_fit_content_height=v}
  is_fit_content_height_enabled(){return this.scroll_fit_content_height}
  set_fit_content_width_enabled(v:boolean){this.scroll_fit_content_width=v}
  is_fit_content_width_enabled(){return this.scroll_fit_content_width}
  set_scroll_past_end_of_file_enabled(v:boolean){this.scroll_past_end_of_file=v}
  is_scroll_past_end_of_file_enabled(){return this.scroll_past_end_of_file}
  set_line_wrapping_mode(v:number){this.wrap_mode=v}
  get_line_wrapping_mode(){return this.wrap_mode}
  set_autowrap_mode(v:number){this.autowrap_mode=v}
  get_autowrap_mode(){return this.autowrap_mode}
  set_text(v:string){this.text=v}
  get_text(){return this.text}
  set_placeholder(v:string){this.placeholder_text=v}
  get_placeholder(){return this.placeholder_text}
  clear(){this.text=''}
  get_line_count(){return this.#doc.lines.length}
  get_line(line:number){return this.#doc.lines[line]?.join('')??''}
  get_first_non_whitespace_column(line:number){
    const chars=this.#doc.lines[line]
    let index=0
    while(chars&&index<chars.length&&/\s/.test(chars[index]))index++
    return index
  }
  get_indent_level(line:number){
    const chars=this.#doc.lines[line]??[]
    let width=0
    for(const c of chars){
      if(c===' ')width++
      else if(c==='\t')width+=this.#tab
      else break
    }
    return width
  }
  set_line(line:number,text:string){this.#doc.setLine(line,text)}
  swap_lines(a:number,b:number){this.#doc.swap(a,b)}
  insert_line_at(line:number,text:string){this.#doc.insertAt(line,0,text+'\n')}
  remove_line_at(line:number,down=true){this.#doc.removeLine(line,down)}
  insert_text_at_caret(text:string){this.#doc.insert(text)}
  insert_text(text:string,line:number,column:number,beforeStart=true,beforeEnd=false){
    this.#doc.insertAt(line,column,text,beforeStart,beforeEnd)
  }
  remove_text(fromLine:number,fromColumn:number,toLine:number,toColumn:number){
    const doc=this.#doc
    doc.remove(doc.offset(fromLine,fromColumn),doc.offset(toLine,toColumn))
  }
  backspace(){this.#doc.backspace()}
  begin_complex_operation(){this.#doc.beginGroup()}
  end_complex_operation(){this.#doc.endGroup()}
  has_undo(){return this.#doc.hasUndo}
  has_redo(){return this.#doc.hasRedo}
  undo(){this.#doc.restore(false)}
  redo(){this.#doc.restore(true)}
  clear_undo_history(){this.#doc.forget()}
  tag_saved_version(){this.#doc.saved=this.#doc.version}
  get_version(){return this.#doc.version}
  get_saved_version(){return this.#doc.saved}
  search(text:string,flags:number,line:number,column:number){return this.#doc.search(text,flags,line,column)}
  get_caret_count(){return 1}
  get_caret_line(){return this.#doc.pos.y}
  get_caret_column(){return this.#doc.pos.x}
  get_word_under_caret(){return this.#doc.wordRange(this.#doc.caret).text}
  select_word_under_caret(){
    if(!this.#selecting)return
    const word=this.#doc.wordRange(this.#doc.caret)
    this.#doc.move(word.end,word.start)
  }
  select(originLine:number,originColumn:number,caretLine:number,caretColumn:number){
    if(!this.#selecting)return
    const doc=this.#doc
    doc.move(doc.offset(caretLine,caretColumn),doc.offset(originLine,originColumn))
  }
  select_all(){if(this.#selecting)this.#doc.move(this.#doc.length,0)}
  deselect(){this.#doc.move(this.#doc.caret)}
  has_selection(){return this.#doc.selected}
  get_selected_text(){return this.#doc.slice(this.#doc.start,this.#doc.end)}
  get_selection_from_line(){return this.#doc.point(this.#doc.start).y}
  get_selection_from_column(){return this.#doc.point(this.#doc.start).x}
  get_selection_to_line(){return this.#doc.point(this.#doc.end).y}
  get_selection_to_column(){return this.#doc.point(this.#doc.end).x}
  get_selection_origin_line(){return this.#doc.point(this.#doc.origin).y}
  get_selection_origin_column(){return this.#doc.point(this.#doc.origin).x}
  is_caret_after_selection_origin(){return !this.#doc.selected||this.#doc.caret>=this.#doc.origin}
  delete_selection(){if(this.#doc.selected)this.#doc.insert('')}

  #box(){return this.editable?this.#style.normal??normal:this.#style.read_only??disabled}
  get_line_height(){return Math.max(1,fontLineHeight(this.#style.font??hostFont,this.#style.font_size)+(this.#style.line_spacing??4))}
  #rows(width:number){
    const [l,,r]=this.#box().margins
    return textRows(this.#doc.lines,this.#style,this.#tab,this.#wrap?this.#break:0,
      Math.max(1,width-l-r-this.#v.get_minimum_size().x))
  }
  get_minimum_size(){
    const [l,t,r,b]=(this.#style.normal??normal).margins
    if(!this.#fitW&&!this.#fitH)return new Vector2(l+r,t+b)
    const width=Math.max(this.custom_minimum_size.x,this.offset_right-this.offset_left)
    const block=this.#rows(width)
    return new Vector2(l+r+(this.#fitW?block.width+this.#v.get_minimum_size().x+10:0),
      t+b+(this.#fitH?block.rows.length*this.get_line_height()+this.#h.get_minimum_size().y:0))
  }
  #arrange():Layout{
    const view=this.size
    if(!this.#layout?.view.equals(view)){
      const block=this.#rows(view.x),lineHeight=this.get_line_height()
      const [left,top,r,b]=this.#box().margins
      const h=this.#h,v=this.#v,space=Math.max(0,view.x-left-r)
      const sw=v.get_minimum_size().x,sh=h.get_minimum_size().y
      const horizontal=block.width>space&&(!this.#wrap||!this.#break)
      const height=Math.max(0,view.y-top-b-(horizontal?sh:0)),page=height/lineHeight
      const max=block.rows.length+(this.#pastEnd?Math.max(0,Math.floor(page)-1):0)
      this.#layout={...block,view,space,left,top,height,page,lineHeight}
      v.visible=max>page
      v.max_value=v.visible?max:0
      v.page=page
      v.position=new Vector2(view.x-sw,top)
      v.size=new Vector2(sw,Math.max(0,view.y-top-sh))
      h.visible=horizontal
      h.max_value=horizontal?block.width:0
      h.page=space
      h.position=new Vector2(0,view.y-sh)
      h.size=new Vector2(Math.max(0,view.x-sw),sh)
    }
    const layout=this.#layout
    if(this.#reveal){
      this.#reveal=false
      this.#scrollTo(layout,false)
    }
    return layout
  }
  #caret(layout:Layout){
    const {x,y}=this.#doc.pos,index=rowAt(layout,y,x),row=layout.rows[index]
    return {index,left:row.columns[x-row.start]}
  }
  #scrollTo(layout:Layout,center:boolean){
    const {index,left}=this.#caret(layout),v=this.#v,h=this.#h
    if(center)v.value=index-Math.floor(layout.page/2)
    else if(index<v.value)v.value=index
    else if(index+1>v.value+layout.page)v.value=index+1-Math.floor(layout.page)
    if(left<h.value)h.value=left
    else if(left>=h.value+layout.space-1)h.value=left+10-layout.space
  }
  set_caret_column(column:number,adjust=true){
    const doc=this.#doc
    doc.move(doc.offset(doc.pos.y,column),doc.selected?doc.origin:undefined)
    this.#columnX=undefined
    this.#reveal=adjust
  }
  set_caret_line(line:number,adjust=true,_canBeHidden=true,wrapIndex=0){
    const doc=this.#doc,layout=this.#arrange(),y=clamp(line,doc.last)
    const i=layout.first[y]+clamp(wrapIndex,layout.first[y+1]-layout.first[y]-1)
    const x=this.#columnX??this.#caret(layout).left
    doc.move(doc.offset(y,columnAt(layout.rows[i],x)),doc.selected?doc.origin:undefined)
    this.#columnX=x
    this.#reveal=adjust
  }
  get_line_width(line:number,wrapIndex=-1){
    const {rows,first}=this.#arrange()
    if(!this.#doc.lines[line])return 0
    if(wrapIndex>=0)return rows[first[line]+wrapIndex]?.run[0]??0
    let width=0
    for(let i=first[line];i<first[line+1];i++)width=Math.max(width,rows[i].run[0])
    return width
  }
  is_line_wrapped(line:number){return this.get_line_wrap_count(line)>0}
  get_line_wrap_count(line:number){
    const {first}=this.#arrange()
    return this.#doc.lines[line]?first[line+1]-first[line]-1:0
  }
  get_line_wrap_index_at_column(line:number,column:number){
    const block=this.#arrange()
    return this.#doc.lines[line]?rowAt(block,line,column)-block.first[line]:0
  }
  get_caret_wrap_index(){return this.get_line_wrap_index_at_column(this.get_caret_line(),this.get_caret_column())}
  get_line_wrapped_text(line:number){
    const {rows,first}=this.#arrange()
    return markPacked(this.#doc.lines[line]?rows.slice(first[line],first[line+1]).map(r=>r.text):[],34)
  }
  get_v_scroll_bar(){this.#arrange();return this.#v}
  get_h_scroll_bar(){this.#arrange();return this.#h}
  get_v_scroll(){return this.scroll_vertical}
  get_h_scroll(){return this.scroll_horizontal}
  set_v_scroll(v:number){this.scroll_vertical=v}
  set_h_scroll(v:number){this.scroll_horizontal=v}
  get_scroll_pos_for_line(line:number,wrapIndex=0){
    const block=this.#arrange()
    return (block.first[clamp(line,this.#doc.last)]??0)+clamp(wrapIndex,this.get_line_wrap_count(line))
  }
  set_line_as_first_visible(line:number,wrapIndex=0){this.scroll_vertical=this.get_scroll_pos_for_line(line,wrapIndex)}
  set_line_as_center_visible(line:number,wrapIndex=0){
    this.scroll_vertical=this.get_scroll_pos_for_line(line,wrapIndex)-Math.floor(this.get_visible_line_count()/2)
  }
  set_line_as_last_visible(line:number,wrapIndex=0){
    this.scroll_vertical=this.get_scroll_pos_for_line(line,wrapIndex)-this.get_visible_line_count()+1
  }
  get_first_visible_line(){
    const {rows}=this.#arrange()
    return rows[clamp(this.#v.value,rows.length-1)].line
  }
  #lastFull(){
    const {rows,page}=this.#arrange()
    return rows[clamp(Math.floor(this.#v.value+page+1e-7)-1,rows.length-1)]
  }
  get_last_full_visible_line(){return this.#lastFull().line}
  get_last_full_visible_line_wrap_index(){
    const row=this.#lastFull()
    return this.get_line_wrap_index_at_column(row.line,row.start)
  }
  get_visible_line_count(){return Math.floor(this.#arrange().page)}
  get_total_visible_line_count(){return this.#arrange().rows.length}
  get_visible_line_count_in_range(from:number,to:number){
    const {first}=this.#arrange()
    return from>=0&&to>=from&&to<=this.#doc.last?first[to+1]-first[from]:0
  }
  is_line_in_viewport(line:number){
    const {first,page}=this.#arrange(),start=this.#v.value
    return first[line+1]>start&&first[line]<start+page
  }
  adjust_viewport_to_caret(){this.#scrollTo(this.#arrange(),false)}
  center_viewport_to_caret(){this.#scrollTo(this.#arrange(),true)}
  get_line_column_at_pos(position:Vector2,clampLine=true,clampColumn=true){
    const layout=this.#arrange()
    const y=Math.floor((position.y-layout.top)/layout.lineHeight+this.#v.value)
    const x=position.x-layout.left+this.#h.value
    if(!clampLine&&(y<0||y>=layout.rows.length))return invalid
    const row=layout.rows[clamp(y,layout.rows.length-1)]
    if(!clampColumn&&(x<0||x>row.run[0]))return invalid
    return new Vector2i(columnAt(row,x),row.line)
  }
  get_word_at_pos(position:Vector2){
    const p=this.get_line_column_at_pos(position,false,false)
    return p.y<0?'':this.#doc.wordRange(this.#doc.offset(p.y,p.x)).text
  }
  #point(p:Vector2){
    const {x,y}=this.get_line_column_at_pos(p)
    return this.#doc.offset(y,x)
  }
  get_rect_at_line_column(line:number,column:number){
    if(!this.#doc.lines[line]||column<0||column>this.#doc.lines[line].length)return new Rect2i(invalid)
    const layout=this.#arrange(),index=rowAt(layout,line,column)
    const row=layout.rows[index],i=Math.max(0,column-row.start-1),x=row.columns[i]
    const y=layout.top+(index-this.#v.value)*layout.lineHeight
    const width=Math.max(0,(row.columns[i+1]??x)-x)
    return new Rect2i(new Vector2i(layout.left+x-this.#h.value,y),new Vector2i(width,layout.lineHeight))
  }
  get_pos_at_line_column(line:number,column:number){
    const rect=this.get_rect_at_line_column(line,column)
    return new Vector2i(rect.position.x,rect.end.y)
  }
  is_caret_visible(){
    const layout=this.#arrange(),{left,index}=this.#caret(layout)
    return index+1>this.#v.value&&index<this.#v.value+layout.page&&
      left>=this.#h.value&&left<=this.#h.value+layout.space
  }
  get_caret_draw_pos(){
    const layout=this.#arrange(),{left,index}=this.#caret(layout)
    return new Vector2(layout.left+left-this.#h.value,layout.top+(index+1-this.#v.value)*layout.lineHeight)
  }

  #snapshot():TextInputState{
    const doc=this.#doc
    return {text:doc.text,start:doc.start,end:doc.end,backward:doc.selected&&doc.origin>doc.caret,
      multiline:true,maxLength:0,secret:false,keyboardType:1,keepEditing:false}
  }
  #open(){
    if(!this.#virtual||!this.#editable||this.#session||!this.is_inside_tree())return
    const port=this.get_tree().services.textInput
    if(!port)return
    const revision=++this.#revision,current=()=>revision===this.#revision&&this.has_focus()&&this.#editable
    const done=()=>{if(current())this.release_focus()}
    const session=port.open(this.#snapshot(),{
      change:(text,start,end,backward)=>{
        if(!current())return
        if(!this.#selecting)start=end=backward?start:end
        this.#doc.input(text,start,end,backward)
      },
      submit:done,dismiss:done
    })
    if(current())this.#session=session
    else session?.close()
  }
  #close(){
    this.#revision++
    const session=this.#session
    this.#session=undefined
    session?.close()
  }
  #key(e:InputEventKey){
    if(!e.pressed)return
    const key=e.keycode,doc=this.#doc,command=e.is_command_or_control_pressed()
    const select=e.shift_pressed&&this.#selecting,origin=select?(doc.selected?doc.origin:doc.caret):undefined
    if(key===4194305)this.release_focus()
    else if(key===4194306){
      if(!this.tab_input_mode||!this.#editable||e.shift_pressed)return
      doc.insert('\t')
    }else if(command&&[89,90].includes(key)&&this.shortcut_keys_enabled&&this.#editable){
      if(key===89||e.shift_pressed)this.redo()
      else this.undo()
    }else if(key===4194320||key===4194322||key===4194323||key===4194324){
      const layout=this.#arrange(),{index,left}=this.#caret(layout)
      const dy=(key===4194320||key===4194323?-1:1)*(key>=4194323?Math.max(1,Math.floor(layout.page)):1)
      const next=layout.rows[clamp(index+dy,layout.rows.length-1)],x=this.#columnX??left
      doc.move(doc.offset(next.line,columnAt(next,x)),origin)
      this.#columnX=x
    }else if(key===4194317||key===4194318){
      const block=this.#arrange(),row=block.rows[this.#caret(block).index],end=key===4194318
      doc.move(command?(end?doc.length:0):doc.offset(row.line,end?row.end:row.start),origin)
    }else if(e.nativeEditing){
      // The textarea commits text, clipboard and IME changes in input events.
      // Arrow navigation above uses the canvas rows, including soft wraps.
    }else if(command&&key===65&&this.shortcut_keys_enabled)this.select_all()
    else if(key===4194319||key===4194321){
      const left=key===4194319
      let target=doc.caret+(left?-1:1)
      if(!select&&doc.selected)target=left?doc.start:doc.end
      else if(command){
        const word=doc.wordRange(doc.caret)
        if(left&&word.start<doc.caret)target=word.start
        if(!left&&word.end>doc.caret)target=word.end
      }
      doc.move(target,origin)
    }else if(!this.#editable)return
    else if(key===4194309||key===4194310)doc.insert('\n')
    else if(key===4194308)this.backspace()
    else if(key===4194312){
      if(doc.selected)this.delete_selection()
      else if(doc.caret<doc.length)doc.remove(doc.caret,doc.caret+1)
    }else if(!command&&!e.alt_pressed){
      const cp=e.unicode||(key>=32&&key<127?(key>=65&&key<=90&&!e.shift_pressed?key+32:key):0)
      if(cp<32||cp===127||cp>0x10ffff)return
      doc.insert(String.fromCodePoint(cp))
    }else return
    this.accept_event()
  }
  override nativeGuiInput(e:PointerEvent2D){
    if('emulated' in e?e.emulated:e.emulatesMouse)return
    if('button_index' in e){
      if(e.button_index>=4&&e.button_index<=7){
        if(!e.pressed)return
        const vertical=e.button_index<=5?!e.shift_pressed:e.shift_pressed
        const bar=vertical?this.get_v_scroll_bar():this.get_h_scroll_bar(),old=bar.value
        bar.value+=e.factor*(e.button_index%2?1:-1)*(vertical?3:32)
        if(bar.value!==old)this.accept_event()
        return
      }
      if(e.button_index!==1&&!(e.button_index===2&&this.caret_move_on_right_click))return
    }
    const drag=this.#drag,doc=this.#doc
    if('relative' in e){
      if(this.#selecting&&drag?.id===e.index)doc.move(this.#point(e.position),drag.anchor)
    }else if(e.pressed){
      if(drag)return
      this.grab_focus(true)
      if(!this.has_focus())return
      this.#open()
      const at=this.#point(e.position)
      if('double_click' in e&&e.double_click&&this.#selecting){
        const word=doc.wordRange(at)
        doc.move(word.end,word.start)
        return
      }
      const anchor='shift_pressed' in e&&e.shift_pressed&&this.#selecting?(doc.selected?doc.origin:doc.caret):at
      this.#drag={id:e.index,anchor}
      doc.move(at,anchor)
    }else if(drag?.id===e.index)this.#drag=undefined
  }
  #drawRow(m:Affine,out:DrawCommand[],layout:Layout,row:Row,y:number,active:boolean,placeholder:boolean){
    const s=this.#style,doc=this.#doc,font=s.font??hostFont,h=layout.lineHeight
    const x=layout.left-this.#h.value,start=doc.starts[row.line]+row.start
    const rect=(left:number,w:number,color:RGBA)=>{
      if(w>0)out.push({kind:'rect',transform:compose(m,[1,0,0,1,left,y]),size:new Vector2(w,h),color:new Color(...color)})
    }
    if(this.highlight_current_line&&active)rect(layout.left,layout.space,s.current_line_color??[.25,.25,.26,.8])
    const from=clamp(doc.start-start,row.columns.length-1),to=clamp(doc.end-start,row.columns.length-1)
    const selected=doc.selected&&!placeholder&&from<to
    if(selected)rect(x+row.columns[from],row.columns[to]-row.columns[from],s.selection_color??[.5,.5,.5,1])
    const ink=placeholder?s.font_placeholder_color??[.875,.875,.875,.6]:this.#editable?
      s.font_color??base:s.font_readonly_color??[.875,.875,.875,.5]
    const top=y+(s.line_spacing??4)/2,outline=s.outline_size??font.outlineSize??0
    const color=s.font_selected_color
    if(outline)paintRun(out,m,font,row.run,x,top,s.font_outline_color??[0,0,0,1],true,Infinity,s.font_size,outline)
    paintRun(out,m,font,row.run,x,top,ink,false,Infinity,s.font_size,undefined,
      selected&&color?.[3]?(i,_x,_y,baseColor)=>{
        const end=row.source[row.run[2][i][3]??i+1]
        return {visible:true,color:end>from&&end<=to?color:baseColor,offsetX:0,offsetY:0}
      }:undefined)
    if(active&&this.has_focus()&&(this.#editable||this.caret_draw_when_editable_disabled)&&
       (!this.caret_blink||Math.floor(this.#time/Math.max(.01,this.caret_blink_interval))%2===0)){
      const pos=placeholder?0:doc.caret-start,left=row.columns[pos]??0
      const w=this.caret_type?Math.max(1,(row.columns[pos+1]??left+8)-left):s.caret_width??1
      rect(x+left,w,s.caret_color??base)
    }
  }
  drawCommands(m:Affine,out:DrawCommand[]){
    const layout=this.#arrange(),s=this.#style
    drawBox(out,m,layout.view,this.#box())
    if(this.has_focus(true))drawBox(out,m,layout.view,s.focus??focus)
    const placeholder=!this.text&&!!this.#placeholder
    const rows=placeholder?textRows(displayText(this,this.#placeholder).split('\n').map(line=>Array.from(line)),
      s,this.#tab,this.#wrap?this.#break:0,layout.space).rows:layout.rows
    const start=out.length,index=this.#caret(layout).index
    for(let i=Math.floor(this.#v.value);i<rows.length&&i<this.#v.value+layout.page;i++){
      const y=layout.top+(i-this.#v.value)*layout.lineHeight
      this.#drawRow(m,out,layout,rows[i],y,i===index,placeholder)
    }
    const clip=bounds(compose(m,[1,0,0,1,layout.left,layout.top]),new Vector2(layout.space,layout.height))
    for(let i=start;i<out.length;i++)out[i].clip=clip
  }
}

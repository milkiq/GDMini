import {Signal} from './object.js'
import {displayText} from './control.js'
import {Popup} from './window.js'
import {canvasViewport,entered,leaving,nodeViewport,translationChanged} from './tree.js'
import {Color,Rect2i,Vector2i,type Vector2} from './value.js'
import {hostFont,shape} from './font.js'
import {InputEventKey,type DrawCommand,type InputEvent,type PointerEvent2D,type Texture} from './ports.js'
import type {Shortcut} from './shortcut.js'
import {available,drawPopup,menuAnchor,popupGeometry,popupRow,PopupScroll,type Field,type PopupRow,
  type PopupStyle,type PopupView,type PopupHandle} from './ui-popup-list.js'

type Entry=PopupRow&{
  accel?:number;state?:number;max?:number;shortcut_disabled?:boolean;child?:PopupMenu
  shortcut?:Shortcut|null;global?:boolean;echo?:boolean
}
type Anchor={
  rect():readonly number[]
  active():boolean
  hover?(point:Vector2):void
}
const white=/* @__PURE__ */new Color(1,1,1)
const fields=['text','icon','id','disabled','separator','checkable','checked','indeterminate'] as const
const entry=(text:string,id:number,icon:Texture|null,checkable=0,accel=0):Entry=>
  ({...popupRow(text,id,icon),checkable,checked:false,indeterminate:false,accel,state:0,max:0,
    shortcut_disabled:false,indent:0,icon_max_width:0,icon_modulate:white})

export class PopupMenu extends Popup {
  readonly id_pressed=new Signal<[number]>(this)
  readonly index_pressed=new Signal<[number]>(this)
  readonly id_focused=new Signal<[number]>(this)
  readonly menu_changed=new Signal(this)
  hide_on_item_selection=true
  hide_on_checkable_item_selection=true
  hide_on_state_item_selection=false
  shrink_height=true
  shrink_width=true
  allow_search=true
  submenu_popup_delay=.2
  declare [menuAnchor]?:Anchor
  #cursor=-1
  #search=''
  #lastKey=0
  #active?:PopupHandle
  #parentMenu?:PopupMenu
  #submenu?:PopupMenu
  #pending?:{index:number;time:number}
  #visible=false
  #size=new Vector2i(100,100)
  #requested=new Vector2i()
  #origin=new Vector2i()
  #position=new Vector2i()
  #view?:PopupView
  #measured?:{style:PopupStyle;width:number}
  readonly #scroll=new PopupScroll()
  readonly #items:Entry[]
  constructor(public gdmini_ui:PopupStyle={font:hostFont},items:Entry[]=[]){
    super()
    this.#items=items
    this.menu_changed.connect(()=>{this.#measured=undefined})
  }
  get gdmini_items(){
    const data:Field[]=[]
    this.#items.forEach((row,i)=>{for(const key of fields)data.push([i,key,row[key]])})
    return data
  }
  set gdmini_items(data:Field[]){
    for(const [i,key,value] of data){
      if(this.#items[i]&&fields.some(k=>k===key))Object.assign(this.#items[i],{[key]:value})
    }
    this.menu_changed.emit()
  }
  get item_count(){return this.#items.length}
  set item_count(n:number){this.set_item_count(n)}
  get_item_count(){return this.item_count}
  set_item_count(n:number){
    if(!Number.isSafeInteger(n)||n<0)throw RangeError('Invalid popup item count')
    if(n===this.item_count)return
    while(this.item_count<n)this.#items.push(entry('',this.item_count,null))
    this.#items.length=n
    if(this.#cursor>=n)this.#cursor=-1
    this.menu_changed.emit()
  }
  #add(text:string,id:number,icon:Texture|null,checkable:number,accel:number,extra?:Partial<Entry>){
    this.#items.push({...entry(text,id===-1?this.item_count:id,icon,checkable,accel),...extra})
    this.menu_changed.emit()
  }
  add_item(text:string,id=-1,accel=0){this.#add(text,id,null,0,accel)}
  add_icon_item(icon:Texture|null,text:string,id=-1,accel=0){this.#add(text,id,icon,0,accel)}
  add_check_item(text:string,id=-1,accel=0){this.#add(text,id,null,1,accel)}
  add_icon_check_item(icon:Texture|null,text:string,id=-1,accel=0){this.#add(text,id,icon,1,accel)}
  add_radio_check_item(text:string,id=-1,accel=0){this.#add(text,id,null,2,accel)}
  add_icon_radio_check_item(icon:Texture|null,text:string,id=-1,accel=0){this.#add(text,id,icon,2,accel)}
  add_multistate_item(text:string,max:number,state=0,id=-1,accel=0){this.#add(text,id,null,0,accel,{state,max})}
  #shortcut(icon:Texture|null,shortcut:Shortcut,id:number,global:boolean,checkable:number,echo=false){
    if(shortcut)this.#add(shortcut.resource_name,id,icon,checkable,0,{shortcut,global,echo})
  }
  add_shortcut(shortcut:Shortcut,id=-1,global=false,echo=false){this.#shortcut(null,shortcut,id,global,0,echo)}
  add_icon_shortcut(icon:Texture|null,shortcut:Shortcut,id=-1,global=false,echo=false){
    this.#shortcut(icon,shortcut,id,global,0,echo)
  }
  add_check_shortcut(shortcut:Shortcut,id=-1,global=false){this.#shortcut(null,shortcut,id,global,1)}
  add_icon_check_shortcut(icon:Texture|null,shortcut:Shortcut,id=-1,global=false){
    this.#shortcut(icon,shortcut,id,global,1)
  }
  add_radio_check_shortcut(shortcut:Shortcut,id=-1,global=false){this.#shortcut(null,shortcut,id,global,2)}
  add_icon_radio_check_shortcut(icon:Texture|null,shortcut:Shortcut,id=-1,global=false){
    this.#shortcut(icon,shortcut,id,global,2)
  }
  get_item_shortcut(i:number){return this.#items[i]?.shortcut??null}
  set_item_shortcut(i:number,shortcut:Shortcut|null,global=false){
    const row=this.#items[i<0?this.item_count+i:i]
    if(!row||row.shortcut===shortcut&&row.global===global)return
    row.shortcut=shortcut
    row.global=global
    this.menu_changed.emit()
  }
  add_separator(text='',id=-1){this.#add(text,id,null,0,0,{id,separator:true})}
  add_submenu_item(text:string,name:string,id=-1){
    const child=this.get_node_or_null(name)
    if(child instanceof PopupMenu)this.add_submenu_node_item(text,child,id)
  }
  #attach(child:PopupMenu){
    if(!child||child===this||child.is_ancestor_of(this))return false
    if(!child.get_parent())this.add_child(child)
    return child.get_parent()===this
  }
  add_submenu_node_item(text:string,child:PopupMenu,id=-1){
    if(this.#attach(child))this.#add(text,id,null,0,0,{child,submenu:child.name})
  }
  set_item_submenu(i:number,name:string){
    const child=this.get_node_or_null(name)
    if(child instanceof PopupMenu)this.set_item_submenu_node(i,child)
  }
  set_item_submenu_node(i:number,child:PopupMenu|null){
    if(!child||this.#attach(child))this.#set(i,'child',child??undefined,{submenu:child?.name})
  }
  get_item_submenu(i:number){return this.#items[i]?.submenu??''}
  get_item_submenu_node(i:number){
    const child=this.#items[i]?.child
    return child?.get_parent()===this?child:null
  }
  remove_item(i:number){
    const row=this.#items[i]
    if(!row)return
    if(row.child===this.#submenu)this.#submenu?.hide()
    this.#items.splice(i,1)
    this.menu_changed.emit()
  }
  clear(free_submenus=false){
    this.#submenu?.hide()
    if(free_submenus)for(const item of this.#items){
      const child=item.child
      if(child?.get_parent()===this){this.remove_child(child);child.queue_free()}
    }
    this.#items.length=0
    this.#cursor=-1
    this.#scroll.reset()
    this.menu_changed.emit()
  }
  #set<K extends keyof Entry>(i:number,key:K,value:Entry[K],extra?:Partial<Entry>){
    const row=this.#items[i<0?this.item_count+i:i]
    if(!row||row[key]===value)return
    row[key]=value
    if(extra)Object.assign(row,extra)
    if(key!=='icon_modulate')this.menu_changed.emit()
  }
  set_item_index(i:number,target:number){
    if(i<0)i+=this.item_count
    if(target<0)target+=this.item_count
    if(i===target||!this.#items[i]||!this.#items[target])return
    this.#items.splice(target,0,this.#items.splice(i,1)[0])
    this.menu_changed.emit()
  }
  set_item_text(i:number,v:string){this.#set(i,'text',v)}
  get_item_text(i:number){return this.#items[i]?.text??''}
  set_item_icon(i:number,v:Texture|null){this.#set(i,'icon',v)}
  get_item_icon(i:number){return this.#items[i]?.icon??null}
  set_item_icon_max_width(i:number,v:number){this.#set(i,'icon_max_width',v)}
  get_item_icon_max_width(i:number){return this.#items[i]?.icon_max_width??0}
  set_item_icon_modulate(i:number,v:Color){this.#set(i,'icon_modulate',v)}
  get_item_icon_modulate(i:number){return this.#items[i]?.icon_modulate??white}
  set_item_id(i:number,v:number){this.#set(i,'id',v)}
  get_item_id(i:number){return this.#items[i]?.id??0}
  get_item_index(id:number){return this.#items.findIndex(row=>row.id===id)}
  set_item_metadata(i:number,v:unknown){this.#set(i,'metadata',v)}
  get_item_metadata(i:number){return this.#items[i]?.metadata??null}
  set_item_tooltip(i:number,v:string){this.#set(i,'tooltip',v)}
  get_item_tooltip(i:number){return this.#items[i]?.tooltip??''}
  set_item_indent(i:number,v:number){this.#set(i,'indent',v)}
  get_item_indent(i:number){return this.#items[i]?.indent??0}
  set_item_disabled(i:number,v:boolean){this.#set(i,'disabled',v)}
  is_item_disabled(i:number){return this.#items[i]?.disabled??false}
  set_item_as_separator(i:number,v:boolean){this.#set(i,'separator',v)}
  is_item_separator(i:number){return this.#items[i]?.separator??false}
  set_item_as_checkable(i:number,v:boolean){this.#set(i,'checkable',v?1:0)}
  is_item_checkable(i:number){return !!this.#items[i]?.checkable}
  set_item_as_radio_checkable(i:number,v:boolean){this.#set(i,'checkable',v?2:0)}
  is_item_radio_checkable(i:number){return this.#items[i]?.checkable===2}
  set_item_checked(i:number,v:boolean){this.#set(i,'checked',v,{indeterminate:false})}
  is_item_checked(i:number){return !!this.#items[i]?.checked}
  set_item_indeterminate(i:number,v:boolean){this.#set(i,'indeterminate',v,{checked:false})}
  is_item_indeterminate(i:number){return !!this.#items[i]?.indeterminate}
  toggle_item_checked(i:number){this.set_item_checked(i,!this.is_item_checked(i))}
  set_item_multistate(i:number,v:number){this.#set(i,'state',v)}
  get_item_multistate(i:number){return this.#items[i]?.state??0}
  set_item_multistate_max(i:number,v:number){this.#set(i,'max',v)}
  get_item_multistate_max(i:number){return this.#items[i]?.max??0}
  toggle_item_multistate(i:number){
    const max=this.get_item_multistate_max(i),next=this.get_item_multistate(i)+1
    if(max>0)this.set_item_multistate(i,next>=max?0:next)
  }
  set_item_shortcut_disabled(i:number,v:boolean){this.#set(i,'shortcut_disabled',v)}
  is_item_shortcut_disabled(i:number){return !!this.#items[i]?.shortcut_disabled}
  set_item_accelerator(i:number,v:number){this.#set(i,'accel',v)}
  get_item_accelerator(i:number){return this.#items[i]?.accel??0}
  set_hide_on_item_selection(v:boolean){this.hide_on_item_selection=v}
  is_hide_on_item_selection(){return this.hide_on_item_selection}
  set_hide_on_checkable_item_selection(v:boolean){this.hide_on_checkable_item_selection=v}
  is_hide_on_checkable_item_selection(){return this.hide_on_checkable_item_selection}
  set_hide_on_state_item_selection(v:boolean){this.hide_on_state_item_selection=v}
  is_hide_on_state_item_selection(){return this.hide_on_state_item_selection}
  set_submenu_popup_delay(v:number){this.submenu_popup_delay=v}
  get_submenu_popup_delay(){return this.submenu_popup_delay}
  set_allow_search(v:boolean){this.allow_search=v}
  get_allow_search(){return this.allow_search}
  set_shrink_width(v:boolean){this.shrink_width=v}
  get_shrink_width(){return this.shrink_width}
  set_shrink_height(v:boolean){this.shrink_height=v}
  get_shrink_height(){return this.shrink_height}
  is_native_menu(){return false}
  get_focused_item(){return this.#cursor}
  set_focused_item(i:number){
    if(i===this.#cursor||i!==-1&&!this.#items[i])return
    this.#cursor=i
    if(i>=0)this.scroll_to_item(i)
  }
  scroll_to_item(i:number){
    if(this.#view&&this.#items[i])this.#scroll.reveal(i,this.#geometry(this.#view).count)
  }
  activate_item_by_event(event:InputEvent,global_only=false):boolean{
    const code=event instanceof InputEventKey?(event.keycode||event.unicode)|event.get_modifiers_mask():0
    for(let i=0;i<this.item_count;i++){
      const row=this.#items[i]
      if(!available(row)||row.shortcut_disabled||event.is_echo()&&!row.echo)continue
      if(code&&row.accel===code||(!global_only||row.global)&&row.shortcut?.matches_event(event)){
        this.#choose(i)
        return true
      }
      if(this.get_item_submenu_node(i)?.activate_item_by_event(event,global_only))return true
    }
    return false
  }
  #choose(index:number){
    const row=this.#items[index]
    if(!available(row))return
    if(row.child){this.#showSubmenu(index,true);return}
    const id=row.id<0?index:row.id
    const policy=row.checkable?'hide_on_checkable_item_selection':(row.max??0)>0?
      'hide_on_state_item_selection':'hide_on_item_selection'
    let outer:PopupMenu=this
    if(this[policy]){
      while(outer.#parentMenu&&outer.#parentMenu[policy])outer=outer.#parentMenu
      outer.hide()
    }
    this.id_pressed.emit(id)
    this.index_pressed.emit(index)
  }
  override [translationChanged](){this.#measured=undefined}
  #width(){
    const style=this.gdmini_ui
    if(this.#measured?.style===style)return this.#measured.width
    let width=32
    for(const row of this.#items){
      const text=shape(style.font??hostFont,displayText(this,row.text),style.font_size)[0]
      const icon=row.icon?Math.min(row.icon.width,row.icon_max_width||Infinity)+4:0
      width=Math.max(width,Math.ceil(text+icon)+30+(row.checkable?6:0)+(row.indent??0)*10+(row.child?14:0))
    }
    this.#measured={style,width}
    return width
  }
  #geometry(view:PopupView){
    const anchor=this[menuAnchor]?.rect()
    const [left,top,w,h]=anchor??[this.#origin.x,this.#origin.y,0,0]
    const width=Math.max(w,this.#width(),this.#requested.x,this.shrink_width?0:this.#size.x)
    const rect=popupGeometry(view,this.gdmini_ui,this.item_count,left,top,width,h)
    if(!this.shrink_height&&this.#requested.y>0)rect.count=Math.min(rect.count,Math.max(1,Math.floor(this.#requested.y/rect.row)))
    this.#scroll.clamp(this.item_count,rect.count)
    this.#position=new Vector2i(rect.x,rect.y)
    this.#resize(new Vector2i(rect.w,rect.row*rect.count))
    return rect
  }
  override get position(){return this.#position}
  override set position(p:Vector2i){this.#origin=this.#position=p}
  override get size(){return this.#size}
  override set size(v:Vector2i){this.set_size(v)}
  override get_size(){return this.#size}
  #resize(v:Vector2i){
    if(this.#size.x===v.x&&this.#size.y===v.y)return
    this.#size=v
    if(v.x>0&&v.y>0)this[canvasViewport].resize(v.x,v.y)
  }
  set_size(v:Vector2i){this.#requested=v;this.#resize(v)}
  reset_size(){this.set_size(new Vector2i())}
  get visible(){return this.#visible}
  set visible(v:boolean){this.set_visible(v)}
  set_visible(v:boolean){if(v)this.show();else this.hide()}
  is_visible(){return this.visible}
  override [entered](){
    super[entered]()
    if(this.#visible){this.#visible=false;this.show()}
  }
  override [leaving](){this.hide();super[leaving]()}
  #embeddingView(){
    if(!this.is_inside_tree())return
    const parent=this.get_parent()
    return parent?nodeViewport(parent):this.get_tree().viewport
  }
  popup(rect=new Rect2i()){
    if(!this.is_inside_tree())return
    if(rect.size.x>0||rect.size.y>0||rect.position.x||rect.position.y){
      this.position=rect.position
      this.size=rect.size
    }
    this.about_to_popup.emit()
    this.show()
  }
  popup_on_parent(rect:Rect2i){this.popup(rect)}
  popup_centered(minimum=new Vector2i()){
    const view=this.#embeddingView()
    if(!view)return
    this.size=minimum
    this.position=new Vector2i()
    const {w,row,count}=this.#geometry(view)
    this.position=new Vector2i((view.size.x-w)/2,(view.size.y-row*count)/2)
    this.popup()
  }
  show(){
    if(this.#visible)return
    const view=this.#parentMenu?this.#parentMenu.#view:this.#embeddingView()
    if(!view){this.#visible=true;return}
    if(!this.#parentMenu)view.guiPopup?.close()
    this.#visible=true
    this.#view=view
    this.#scroll.reset()
    this.#geometry(view)
    if(!this.#visible)return
    this.scroll_to_item(this.#cursor)
    if(!this.#parentMenu){
      const handle:PopupHandle={
        draw:out=>this.#draw(out),
        input:e=>this.#input(e),
        key:e=>this.#key(e),
        close:()=>this.hide()
      }
      this.#active=view.guiPopup=handle
      // Standalone context menus can be the only UI in a Node2D scene.
      view.guiInput??=handle.input
      view.guiKey??=handle.key
    }
    this.visibility_changed.emit()
  }
  hide(){
    if(!this.#visible)return
    this.#visible=false
    this.#submenu?.hide()
    this.#pending=undefined
    this.#cursor=-1
    this.#search=''
    const view=this.#view,active=this.#active
    if(view&&active){
      if(view.guiPopup===active)view.guiPopup=undefined
      if(view.guiInput===active.input)view.guiInput=undefined
      if(view.guiKey===active.key)view.guiKey=undefined
    }
    this.#active=this.#view=undefined
    if(this.#parentMenu)this.#parentMenu.#submenu=undefined
    this.#parentMenu=undefined
    this.popup_hide.emit()
    this.visibility_changed.emit()
  }
  #showSubmenu(index:number,keyboard:boolean){
    const sub=this.get_item_submenu_node(index),view=this.#view
    this.#pending=undefined
    if(!sub||!view||sub===this.#submenu||!available(this.#items[index]))return
    this.#submenu?.hide()
    const {x,y,w,row}=this.#geometry(view)
    const width=sub.#width()
    sub.position=new Vector2i(x+w+width>view.size.x?Math.max(0,x-width):x+w,y+(index-this.#scroll.offset)*row)
    sub.#parentMenu=this
    this.#submenu=sub
    if(keyboard)sub.set_focused_item(sub.#items.findIndex(available))
    sub.popup()
  }
  #now(){const tree=this.get_tree();return tree.ticks*tree.dt}
  #draw(out:DrawCommand[]){
    const view=this.#view
    if(!view||this[menuAnchor]&&!this[menuAnchor]!.active()){this.hide();return}
    if(this.#pending&&this.#now()>=this.#pending.time)this.#showSubmenu(this.#pending.index,false)
    drawPopup(this,out,this.gdmini_ui,this.#items,this.#geometry(view),this.#scroll.offset,this.#cursor)
    if(this.#submenu)this.#submenu.#draw(out)
  }
  #contains(p:Vector2):boolean{
    const pos=this.position,size=this.size
    return p.x>=pos.x&&p.x<pos.x+size.x&&p.y>=pos.y&&p.y<pos.y+size.y||
      !!this.#submenu&&this.#submenu.#contains(p)
  }
  #input(event:PointerEvent2D):boolean{
    const view=this.#view
    if(!view)return false
    if(this.#submenu&&this.#submenu.#contains(event.position))return this.#submenu.#input(event)
    return this.#scroll.input(event,this.#geometry(view),this.item_count,i=>{
      if(i===this.#cursor)return
      this.#submenu?.hide()
      this.#pending=undefined
      this.set_focused_item(available(this.#items[i])?i:-1)
      if(this.#cursor>=0&&this.#items[i]?.child)this.#pending={index:i,time:this.#now()+this.submenu_popup_delay}
    },i=>this.#choose(i),()=>this.hide(),p=>{
      this.#pending=undefined
      this[menuAnchor]?.hover?.(p)
    })
  }
  #key(e:InputEventKey):boolean{
    if(this.#submenu)return this.#submenu.#key(e)
    if(!e.pressed)return true
    const key=e.keycode
    if(key===4194305||key===4194306||key===4194319){this.hide();return true}
    if(key===4194321){this.#showSubmenu(this.#cursor,true);return true}
    if(key===4194309||key===4194310||key===32||e.is_action('ui_accept')){
      if(!e.echo)this.#choose(this.#cursor)
      return true
    }
    if(this.activate_item_by_event(e))return true
    let start=this.#cursor,step=1,prefix=''
    if(key===4194317)start=-1
    else if(key===4194318){start=0;step=-1}
    else if(key===4194320){if(start<0)start=0;step=-1}
    else if(key!==4194322){
      if(!this.allow_search||e.unicode<32||e.is_command_or_control_pressed()||e.alt_pressed)return true
      const ch=String.fromCodePoint(e.unicode).toLowerCase(),now=this.#now()
      if(now-this.#lastKey>2)this.#search=''
      if(ch!==this.#search)this.#search+=ch
      this.#lastKey=now
      prefix=this.#search
    }
    for(let n=1;n<=this.item_count;n++){
      const i=(start+step*n+this.item_count)%this.item_count,row=this.#items[i]
      if(!available(row)||prefix&&!displayText(this,row.text).toLowerCase().startsWith(prefix))continue
      this.set_focused_item(i)
      this.id_focused.emit(row.id)
      break
    }
    return true
  }
}

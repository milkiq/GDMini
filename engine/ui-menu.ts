import {Button,type ButtonStyle} from './ui-button.js'
import {PopupMenu} from './ui-popup-menu.js'
import {Signal} from './object.js'
import {nativeShortcut,nodeViewport} from './tree.js'
import {bounds,inverse,transformPoint} from './affine.js'
import type {InputEvent,PointerEvent2D} from './ports.js'
import {menuAnchor,type Field} from './ui-popup-list.js'
import type {Vector2} from './value.js'

export class MenuButton extends Button {
  readonly about_to_popup=new Signal(this)
  readonly #popup=new PopupMenu()
  switch_on_hover=false
  #pointer=false
  #disableShortcuts=false
  constructor(style?:ButtonStyle){
    super(style)
    this.flat=this.toggle_mode=true
    this.focus_mode=3
    this.action_mode=0
    this.set_process_shortcut_input(true)
    const popup=this.#popup
    this.add_child(popup,false,1)
    popup[menuAnchor]={
      rect:()=>bounds(this.screenMatrix(),this.size),
      active:()=>!this.disabled&&this.is_visible_in_tree(),
      hover:p=>this.#switch(p)
    }
    popup.about_to_popup.connect(()=>this.set_pressed(true))
    popup.popup_hide.connect(()=>this.set_pressed(false))
  }
  get item_count(){return this.#popup.item_count}
  set item_count(count:number){this.#popup.item_count=count}
  get gdmini_items(){return this.#popup.gdmini_items}
  set gdmini_items(fields:Field[]){this.#popup.gdmini_items=fields}
  set_item_count(count:number){this.item_count=count}
  get_item_count(){return this.item_count}
  set_switch_on_hover(v:boolean){this.switch_on_hover=v}
  is_switch_on_hover(){return this.switch_on_hover}
  set_disable_shortcuts(v:boolean){this.#disableShortcuts=v}
  get_popup(){return this.#popup}
  show_popup(){
    if(!nodeViewport(this))return
    this.about_to_popup.emit()
    const popup=this.#popup
    const {font,font_size}=this.gdmini_ui
    popup.gdmini_ui={font,font_size}
    if(!this.#pointer)for(let i=0;i<popup.item_count;i++){
      if(!popup.is_item_disabled(i)){popup.set_focused_item(i);break}
    }
    popup.popup()
  }
  #switch(point:Vector2){
    if(!this.switch_on_hover)return
    for(const sibling of this.get_parent()?.get_children()??[]){
      if(!(sibling instanceof MenuButton)||sibling===this||!sibling.switch_on_hover||
         sibling.disabled||!sibling.is_visible_in_tree())continue
      if(!sibling.anchorRect().has_point(transformPoint(inverse(sibling.screenMatrix()),point)))continue
      this.#popup.hide()
      sibling.show_popup()
      sibling.get_popup().set_focused_item(-1)
      return
    }
  }
  override nativeGuiInput(e:PointerEvent2D){
    this.#pointer=true
    try{super.nativeGuiInput(e)}finally{this.#pointer=false}
  }
  override _pressed(){
    if(this.#popup.visible)this.#popup.hide()
    else this.show_popup()
  }
  override [nativeShortcut](event:InputEvent){
    if(this.#disableShortcuts)return
    if(event.is_pressed()&&!this.disabled&&this.is_visible_in_tree()&&this.#popup.activate_item_by_event(event))
      nodeViewport(this)?.set_input_as_handled()
    else super[nativeShortcut]?.(event)
  }
}

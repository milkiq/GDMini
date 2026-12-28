import {Button,type ButtonStyle} from './ui-button.js'
import {ColorPicker,pickerFocus,pickerOriginal} from './ui-color-picker.js'
import {swatch} from './ui-color-field.js'
import {Popup} from './window.js'
import type {PopupHandle,PopupView} from './ui-popup-list.js'
import {Renderer2D} from './renderer.js'
import {Signal,canvasViewport,entered,flushLayoutSort,leaving} from './control.js'
import {nodeViewport} from './tree.js'
import {bounds,compose,intersect,type Bounds} from './affine.js'
import {Color,Rect2i,Vector2,Vector2i} from './value.js'
import {drawBox} from './ui.js'
import type {Affine,DrawCommand,InputEventKey,PointerEvent2D} from './ports.js'

const anchor=/* @__PURE__ */Symbol('picker popup')
const cancel=/* @__PURE__ */Symbol('picker cancel')
const border=4

// The panel has a genuine child Viewport and focus router. Only compositing
// is redirected to the embedding viewport, above its ordinary canvas clips.
export class PopupPanel extends Popup {
  readonly #renderer=new Renderer2D(this[canvasViewport])
  #overlay?:PopupHandle
  #view?:PopupView
  #shown=false
  #position=new Vector2i()
  #requested=new Vector2i()
  #atButton=false
  #center=false
  #scale=1
  #pointers=new Set<number>()
  constructor(readonly picker=new ColorPicker()){
    super()
    this[canvasViewport].resize(100,100)
    this.add_child(picker)
    picker.position=new Vector2(border,border)
  }
  get visible(){return this.#shown}
  set visible(v:boolean){this.set_visible(v)}
  is_visible(){return this.visible}
  set_visible(v:boolean){if(v)this.show();else this.hide()}
  override get position(){return this.#position}
  override set position(v:Vector2i){
    this.#position=v
    this.#atButton=this.#center=false
  }
  override get size(){return this.get_size()}
  override set size(v:Vector2i){this.set_size(v)}
  set_size(v:Vector2i){
    this.#requested=v
    this.#fit()
  }
  reset_size(){this.set_size(new Vector2i())}
  #fit(){
    const min=this.picker.get_combined_minimum_size()
    const w=Math.max(this.#requested.x,Math.ceil(min.x)+border*2)
    const h=Math.max(this.#requested.y,Math.ceil(min.y)+border*2)
    const view=this[canvasViewport]
    if(view.size.x!==w||view.size.y!==h)view.resize(w,h)
    if(this.picker.size.x!==w-border*2||this.picker.size.y!==h-border*2)
      this.picker.size=new Vector2(w-border*2,h-border*2)
    if(!this.#view)return
    const screen=this.#view.size
    // Small game canvases must still expose the bottom rows. Hit tests use
    // the exact inverse of this transform, including partial pixel scales.
    this.#scale=Math.min(1,screen.x/w,screen.y/h)
    const width=w*this.#scale,height=h*this.#scale
    let {x,y}=this.position
    const host=this.get_parent()
    if(this.#atButton&&host instanceof ColorPickerButton){
      const [left,top,bw,bh]=bounds(host.screenMatrix(),host.size)
      x=left+(bw-width)/2
      y=top+bh+height>screen.y&&2*top+bh>screen.y?top-height:top+bh
    }else if(this.#center){x=(screen.x-width)/2;y=(screen.y-height)/2}
    this.#position=new Vector2i(Math.max(0,Math.min(screen.x-width,x)),Math.max(0,Math.min(screen.y-height,y)))
  }
  override [entered](){
    super[entered]()
    if(this.#shown){this.#shown=false;this.show()}
  }
  override [leaving](){this.hide();super[leaving]()}
  [anchor](){
    this.#atButton=true;this.#center=false
    this.#requested=new Vector2i()
    this.#open()
  }
  popup(rect=new Rect2i()){
    this.#atButton=this.#center=false
    if(rect.position.x||rect.position.y||rect.size.x||rect.size.y){
      this.position=rect.position
      this.#requested=rect.size
    }
    this.#open()
  }
  popup_on_parent(rect:Rect2i){this.popup(rect)}
  popup_centered(minimum=new Vector2i()){
    this.#atButton=false;this.#center=true
    this.#requested=minimum
    this.#open()
  }
  #open(){
    if(!this.is_inside_tree())return
    this.about_to_popup.emit()
    this.show()
  }
  show(){
    if(this.#shown)return
    const parent=this.get_parent(),view=parent&&nodeViewport(parent)
    if(!view){this.#shown=true;return}
    view.guiPopup?.close()
    this.#view=view
    this.#shown=true
    this.#fit()
    this.#overlay=view.guiPopup={
      close:()=>this.hide(),input:e=>this.#input(e),key:e=>this.#key(e),draw:out=>this.#draw(out)
    }
    this.visibility_changed.emit()
  }
  hide(){
    if(!this.#shown)return
    this.#shown=false
    if(this.#view&&this.#view.guiPopup===this.#overlay)this.#view.guiPopup=undefined
    this.#overlay=this.#view=undefined
    this.#pointers.clear()
    this.gui_release_focus()
    this.popup_hide.emit()
    this.visibility_changed.emit()
  }
  #input(e:PointerEvent2D){
    if('emulated' in e?e.emulated:e.emulatesMouse)return true
    this.#fit()
    const view=this[canvasViewport],{x,y}=this.position
    const p=new Vector2((e.position.x-x)/this.#scale,(e.position.y-y)/this.#scale)
    if(!('relative' in e)){
      if(e.pressed){
        if(!view.rect.has_point(p)){this.hide();return true}
        this.#pointers.add(e.index)
      }else if(!this.#pointers.delete(e.index))return false
    }
    view.beginInput()
    view.mousePosition=p
    const local=e.withPosition(p,{globalPosition:p,relative:'relative' in e?e.relative.times(1/this.#scale):undefined})
    view.guiInput?.(local)
    return true
  }
  #key(e:InputEventKey){
    const view=this[canvasViewport]
    view.beginInput()
    if(e.pressed&&e.keycode===4194305){
      this.gui_release_focus()
      const host=this.get_parent()
      if(host instanceof ColorPickerButton)host[cancel]()
      this.hide()
    }else{
      const accept=e.keycode===4194309||e.keycode===4194310||e.is_action('ui_accept')
      // Do not summon a mobile keyboard just by opening the picker. A
      // hardware keyboard can edit the hex value without a preliminary tap.
      if(e.pressed&&!accept&&!this.gui_get_focus_owner())this.picker[pickerFocus]()
      if(!view.guiKey?.(e)&&e.pressed&&accept)this.hide()
    }
    return true
  }
  #draw(out:DrawCommand[]){
    const host=this.get_parent()
    if(!this.#view||!(host instanceof ColorPickerButton)||!host.is_visible_in_tree()||host.disabled){this.hide();return}
    this.#fit()
    this.get_tree()[flushLayoutSort]()
    const {x,y}=this.position,k=this.#scale,{size}=this[canvasViewport]
    const matrix:Affine=[k,0,0,k,x,y],clip:Bounds=[x,y,size.x*k,size.y*k]
    drawBox(out,matrix,size,{margins:[4,4,4,4],color:[.15,.15,.16,1],radius:3,border:1,edge:[.46,.46,.48,1]})
    for(const item of this.#renderer.collect(this,true)){
      item.transform=compose(matrix,item.transform)
      const r=item.clip
      item.clip=r?intersect(clip,[x+r[0]*k,y+r[1]*k,r[2]*k,r[3]*k]):clip
      out.push(item)
    }
  }
}

export class ColorPickerButton extends Button {
  readonly color_changed=new Signal<[Color]>(this)
  readonly popup_closed=new Signal(this)
  readonly picker_created=new Signal(this)
  #color=new Color()
  #alpha=true
  #intensity=true
  #popup?:PopupPanel
  constructor(style?:ButtonStyle){
    super(style)
    this.toggle_mode=true
    this.visibility_changed.connect(()=>{if(!this.is_visible_in_tree())this.#popup?.hide()})
  }
  get color(){return this.#color}
  set color(c:Color){this.set_pick_color(c)}
  get_pick_color(){return this.color}
  set_pick_color(c:Color){
    if(c.equals(this.#color))return
    this.#color=c
    this.#popup?.picker.set_pick_color(c)
  }
  get edit_alpha(){return this.#alpha}
  set edit_alpha(v:boolean){this.set_edit_alpha(v)}
  set_edit_alpha(v:boolean){
    if(this.#alpha===v)return
    this.#alpha=v
    this.#popup?.picker.set_edit_alpha(v)
  }
  is_editing_alpha(){return this.#alpha}
  get edit_intensity(){return this.#intensity}
  set edit_intensity(v:boolean){this.set_edit_intensity(v)}
  set_edit_intensity(v:boolean){
    if(this.#intensity===v)return
    this.#intensity=v
    this.#popup?.picker.set_edit_intensity(v)
  }
  is_editing_intensity(){return this.#intensity}
  get_picker(){return this.get_popup().picker}
  get_popup():PopupPanel{
    if(!this.#popup){
      const picker=new ColorPicker({font:this.gdmini_ui.font})
      const popup=this.#popup=new PopupPanel(picker)
      this.add_child(popup,false,1)
      picker.color_changed.connect(c=>{this.#color=c;this.color_changed.emit(c)})
      popup.about_to_popup.connect(()=>{this.set_pressed(true);picker[pickerOriginal]=this.#color})
      popup.popup_hide.connect(()=>{
        this.popup_closed.emit()
        this.set_pressed(false)
      })
      picker.set_pick_color(this.color)
      picker.edit_alpha=this.edit_alpha
      picker.edit_intensity=this.edit_intensity
      picker[pickerOriginal]=this.color
      this.picker_created.emit()
    }
    return this.#popup
  }
  [cancel](){
    const old=this.#popup?.picker[pickerOriginal]
    if(old){this.set_pick_color(old);this.color_changed.emit(old)}
  }
  override _pressed(){
    const popup=this.get_popup()
    if(popup.visible)popup.hide()
    else if(this.is_visible_in_tree())popup[anchor]()
  }
  override drawCommands(m:Affine,out:DrawCommand[]){
    super.drawCommands(m,out)
    const [l,t,r,b]=this.gdmini_ui.normal?.margins??[4,4,4,4]
    swatch(out,m,l,t,this.size.x-l-r,this.size.y-t-b,this.color)
  }
}

import {Window} from './window.js'
import {Viewport2D} from './viewport.js'
import {Signal,alive,watchDispose} from './object.js'
import {beforeReady,canvasViewport,childrenOf,entered,leaving,nodeViewport,viewportInput} from './tree.js'
import {CanvasItem,layerInfo,parentVisibility,syncSubtreeVisibility} from './canvas.js'
import {Control} from './control.js'
import {HBoxContainer,Panel,sortContainerChildren} from './ui.js'
import {Button} from './ui-button.js'
import {Label} from './label.js'
import type {LineEdit} from './ui-line-edit.js'
import {hostFont,paintRun,shape,type TextStyle} from './font.js'
import {Color,Rect2i,Vector2,Vector2i} from './value.js'
import {compose,identity,intersect,type Bounds} from './affine.js'
import {InputEventKey,type Affine,type DrawCommand,type GameInputEvent} from './ports.js'

type Binding={spacer:Control;pressed:()=>void;visibility:()=>void}
const header=28
function spacer(){
  const item=new Control()
  item.mouse_filter=2
  item.size_flags_horizontal=3
  return item
}

// Keep the native Window and child viewport boundary. Only its composed drawing
// commands cross into the host canvas. Internal controls remain real scene nodes.
export class AcceptDialog extends Window {
  readonly confirmed=new Signal(this)
  readonly canceled=new Signal(this)
  readonly custom_action=new Signal<[string]>(this)
  readonly visibility_changed=new Signal(this)
  readonly about_to_popup=new Signal(this)
  readonly close_requested=new Signal(this)
  #panel=new Panel()
  #label=new Label({font:hostFont})
  #row=new HBoxContainer()
  #ok:Button
  #buttons=new Map<Button,Binding>()
  #okText=''
  #style:TextStyle={font:hostFont}
  #visible=false
  #host?:Viewport2D
  #minimum=new Vector2i()
  #maximum=new Vector2i()
  #layoutBusy=false
  #drag?:{id:number;offset:Vector2}
  #closing?:number
  #pointers=new Set<number>()
  title=''
  transient=true
  exclusive=true
  borderless=false
  wrap_controls=true
  dialog_hide_on_ok=true
  dialog_close_on_escape=true
  constructor(style:TextStyle={font:hostFont}){
    super(new Viewport2D(100,100))
    this.#panel.gdmini_ui={panel:{margins:[8,8,8,8],color:[.16,.16,.16,1]}}
    this.add_child(this.#panel,false,1)
    this.add_child(this.#label,false,1)
    this.add_child(this.#row,false,2)
    this.#row.add_child(spacer())
    this.#ok=this.#add('OK',true,()=>this.#confirm())
    this.gdmini_ui=style
  }
  get gdmini_ui(){return this.#style}
  set gdmini_ui(style:TextStyle){
    this.#style={font:hostFont,...style}
    this.#label.gdmini_ui=this.#style
    for(const button of this.#buttons.keys())button.gdmini_ui=this.#style
    this.#layout()
  }
  get dialog_text(){return this.#label.text}
  set dialog_text(text:string){this.#label.text=text;this.#layout()}
  set_text(text:string){this.dialog_text=text}
  get_text(){return this.dialog_text}
  get_label(){return this.#label}
  get_ok_button(){return this.#ok}
  get ok_button_text(){return this.#okText}
  set ok_button_text(text:string){
    this.#okText=text
    this.#ok.text=text||'OK'
    this.#layout()
  }
  set_ok_button_text(text:string){this.ok_button_text=text}
  get_ok_button_text(){return this.ok_button_text}
  get dialog_autowrap(){return this.#label.autowrap_mode!==0}
  set dialog_autowrap(value:boolean){this.#label.autowrap_mode=value?2:0;this.#layout()}
  set_autowrap(value:boolean){this.dialog_autowrap=value}
  has_autowrap(){return this.dialog_autowrap}
  set_hide_on_ok(value:boolean){this.dialog_hide_on_ok=value}
  get_hide_on_ok(){return this.dialog_hide_on_ok}
  set_close_on_escape(value:boolean){this.dialog_close_on_escape=value}
  get_close_on_escape(){return this.dialog_close_on_escape}
  register_text_enter(edit:LineEdit){
    if(edit.text_submitted.is_connected(this.#submit))return
    edit.text_submitted.connect(this.#submit)
    watchDispose(this,()=>{if(edit[alive])edit.text_submitted.disconnect(this.#submit)})
  }
  readonly #submit=()=>{if(this[alive]&&!this.#ok.disabled)this.#confirm()}
  #confirm(){
    if(this.dialog_hide_on_ok)this.hide()
    this.confirmed.emit()
    this.set_input_as_handled()
  }
  #cancel(){
    // Cancel observers still see the window; OK observers see it already hidden.
    if(this.is_inside_tree())this.get_tree().defer(()=>{if(this[alive])this.hide()})
    this.canceled.emit()
    this.set_input_as_handled()
  }
  #add(text:string,right:boolean,pressed:()=>void){
    const button=new Button(this.#style)
    button.text=text
    const space=spacer()
    this.#row.add_child(button)
    this.#row.add_child(space)
    if(!right){
      this.#row.move_child(button,0)
      this.#row.move_child(space,0)
    }
    const visibility=()=>{space.visible=button.visible;this.#layout()}
    this.#buttons.set(button,{spacer:space,pressed,visibility})
    button.visibility_changed.connect(visibility)
    button.pressed.connect(pressed)
    this.#layout()
    return button
  }
  add_button(text:string,right=false,action=''){
    return this.#add(text,right,()=>{if(action)this.custom_action.emit(action)})
  }
  add_cancel_button(text=''){
    return this.#add(text||'Cancel',false,()=>this.#cancel())
  }
  remove_button(button:Button){
    const binding=this.#buttons.get(button)
    if(!binding||button===this.#ok||button.get_parent()!==this.#row)return
    this.#buttons.delete(button)
    button.pressed.disconnect(binding.pressed)
    button.visibility_changed.disconnect(binding.visibility)
    this.#row.remove_child(binding.spacer)
    binding.spacer.free()
    this.#row.remove_child(button)
    this.#layout()
  }

  set_title(title:string){this.title=title}
  get_title(){return this.title}
  set_exclusive(value:boolean){this.exclusive=value}
  is_exclusive(){return this.exclusive}
  set_transient(value:boolean){this.transient=value}
  is_transient(){return this.transient}
  set_wrap_controls(value:boolean){this.wrap_controls=value;this.#layout()}
  is_wrapping_controls(){return this.wrap_controls}
  override is_embedded(){return true}
  override has_focus(){
    const stack=this.#host?.guiDialogs
    return !!stack&&stack[stack.length-1]===this
  }
  override can_draw(){return this.#visible&&this.is_inside_tree()}
  override get_position_with_decorations(){
    return this.borderless?this.position:this.position.minus(new Vector2i(10,header))
  }
  override get_size_with_decorations(){
    return this.borderless?this.size:this.size.plus(new Vector2i(20,header+8))
  }
  get min_size(){return this.#minimum}
  set min_size(value:Vector2i){this.#minimum=value;this.set_size(this.size)}
  set_min_size(value:Vector2i){this.min_size=value}
  get_min_size(){return this.min_size}
  get max_size(){return this.#maximum}
  set max_size(value:Vector2i){this.#maximum=value;this.set_size(this.size)}
  set_max_size(value:Vector2i){this.max_size=value}
  get_max_size(){return this.max_size}
  override get size(){return this.get_size()}
  override set size(value:Vector2i){this.set_size(value)}
  set_size(value:Vector2i){this.#resize(value);this.#layout()}
  reset_size(){this.set_size(new Vector2i())}
  get_contents_minimum_size(){
    let w=0,h=0
    for(const child of childrenOf(this)){
      if(!(child instanceof Control)||child===this.#panel||child===this.#row||child.top_level)continue
      const min=child.get_combined_minimum_size()
      w=Math.max(w,min.x)
      h=Math.max(h,min.y)
    }
    const buttons=this.#row.get_combined_minimum_size()
    return new Vector2(Math.max(buttons.x,w)+16,h+buttons.y+26)
  }
  #resize(value:Vector2i){
    const content=this.wrap_controls&&this.is_inside_tree()?this.get_contents_minimum_size():new Vector2()
    const axis=(n:number,c:number,min:number,max:number)=>Math.max(1,Math.min(
      Math.max(n,min,Math.ceil(c)),max>0?max:Infinity))
    const w=axis(value.x,content.x,this.min_size.x,this.max_size.x)
    const h=axis(value.y,content.y,this.min_size.y,this.max_size.y)
    const view=this[canvasViewport]
    if(w!==view.size.x||h!==view.size.y)view.resize(w,h)
  }
  #layout(){
    if(!this.#visible||this.#layoutBusy||!this.is_inside_tree())return
    this.#layoutBusy=true
    try{
      this.#resize(this.size)
      const {x:w,y:h}=this.size
      const buttons=this.#row.get_combined_minimum_size()
      this.#panel.size=new Vector2(w,h)
      this.#row.position=new Vector2(8,h-buttons.y-8)
      this.#row.size=new Vector2(Math.max(0,w-16),buttons.y)
      this.#row[sortContainerChildren]()
      for(const child of childrenOf(this)){
        if(!(child instanceof Control)||child===this.#panel||child===this.#row||child.top_level)continue
        child.position=new Vector2(8,8)
        child.size=new Vector2(Math.max(0,w-16),Math.max(0,h-buttons.y-26))
      }
    }finally{this.#layoutBusy=false}
  }

  get visible(){return this.#visible}
  set visible(value:boolean){this.set_visible(value)}
  set_visible(value:boolean){if(value)this.show();else this.hide()}
  is_visible(){return this.visible}
  [layerInfo](){return {visible:this.visible,matrix:identity,layer:0}}
  #parentView(){
    const parent=this.get_parent()
    return parent?nodeViewport(parent):this.get_tree().viewport
  }
  #notify(visible:boolean){
    for(const child of childrenOf(this))if(child instanceof CanvasItem)child[syncSubtreeVisibility](visible)
    for(const child of childrenOf(this))if(child instanceof CanvasItem)child[parentVisibility](visible)
  }
  override [entered](){
    super[entered]()
    if(this.#visible)this.#open()
  }
  override [beforeReady](){
    super[beforeReady]()
    if(this.#visible){this.#layout();this.#ok.grab_focus()}
  }
  override [leaving](){
    this.#close()
    super[leaving]()
  }
  #open(){
    const view=this.#parentView()
    if(!view||this.#host)return
    this.#host=view
    view.guiPopup?.close()
    const stack=view.guiDialogs??=[]
    stack.push(this)
    this.focus_entered.emit()
    this.#notify(true)
    this.#layout()
    if(this.#ok.is_inside_tree())this.#ok.grab_focus()
  }
  #close(){
    const view=this.#host
    if(!view)return
    this.#host=undefined
    const stack=view.guiDialogs
    if(stack){
      const i=stack.indexOf(this)
      if(i>=0)stack.splice(i,1)
      if(!stack.length)view.guiDialogs=undefined
    }
    this.#pointers.clear()
    this.#drag=undefined
    this.#closing=undefined
    this[canvasViewport].guiPopup?.close()
    this.focus_exited.emit()
    this.gui_release_focus()
    this.#notify(false)
  }
  show(){
    if(this.#visible)return
    this.#visible=true
    if(this.is_inside_tree())this.#open()
    this.visibility_changed.emit()
  }
  hide(){
    if(!this.#visible)return
    this.#visible=false
    this.#close()
    this.visibility_changed.emit()
  }
  #fit(point:Vector2i){
    const parent=this.#parentView()
    if(!parent)return point
    return new Vector2i(Math.max(0,Math.min(point.x,parent.size.x-this.size.x)),
      Math.max(this.borderless?0:36,Math.min(point.y,parent.size.y-this.size.y)))
  }
  #popup(rect:Rect2i,centered:boolean){
    if(!this.is_inside_tree())return
    const parent=this.#parentView()
    if(!parent)return
    this.about_to_popup.emit()
    if(!this.is_inside_tree())return
    const empty=rect.equals(new Rect2i())
    const size=empty?this.size:rect.size
    this.set_size(new Vector2i(Math.min(size.x,parent.size.x),Math.min(size.y,parent.size.y)))
    this.position=this.#fit(centered?new Vector2i((parent.size.x-this.size.x)*.5,(parent.size.y-this.size.y)*.5):
      empty?this.position:rect.position)
    this.transient=true
    this.show()
  }
  popup(rect=new Rect2i()){this.#popup(rect,false)}
  popup_on_parent(rect:Rect2i){this.popup(rect)}
  popup_centered(size=new Vector2i()){this.#popup(new Rect2i(new Vector2i(),size),true)}
  popup_centered_ratio(ratio=.8){
    if(!this.is_inside_tree())return
    const parent=this.#parentView()
    if(parent)this.popup_centered(new Vector2i(parent.size.x*ratio,parent.size.y*ratio))
  }
  popup_centered_clamped(size=new Vector2i(),ratio=.75){
    if(!this.is_inside_tree())return
    const parent=this.#parentView()
    if(!parent)return
    if(size.equals(new Vector2i()))size=this.size
    this.popup_centered(new Vector2i(Math.min(size.x,parent.size.x*ratio),Math.min(size.y,parent.size.y*ratio)))
  }

  guiDialogInput(event:GameInputEvent){
    if(!this.#visible)return false
    const view=this[canvasViewport]
    let local=event
    if('position' in event){
      const {x,y}=this.position
      const p=event.position.minus(new Vector2(x,y))
      const body=view.rect.has_point(p)
      const title=!this.borderless&&p.x>=0&&p.x<this.size.x&&p.y<0&&p.y>=-header
      const close=title&&p.x>=this.size.x-26
      const id='index' in event?event.index:-1
      const click='index' in event&&!('relative' in event)&&(!('button_index' in event)||event.button_index===1)
      const release=click&&!event.pressed
      if(this.#drag?.id===id){
        if(release)this.#drag=undefined
        else{
          const pos=event.position.minus(this.#drag.offset)
          this.position=this.#fit(new Vector2i(pos.x,pos.y))
        }
        return true
      }
      if(this.#closing===id){
        if(release){
          this.#closing=undefined
          if(close&&!event.canceled){this.#cancel();this.close_requested.emit()}
        }
        return true
      }
      if(title&&click&&event.pressed){
        if(close)this.#closing=id
        else this.#drag={id,offset:p}
        return true
      }
      const captured=this.#pointers.has(id)
      if(release)this.#pointers.delete(id)
      else if(body&&click&&event.pressed)this.#pointers.add(id)
      if(!body&&!captured&&!view.guiPopup)return title||this.exclusive
      local=event.withPosition(p,{globalPosition:p})
    }
    if(local.device!==-2)view.windowInput?.(local)
    if(this.dialog_close_on_escape&&!view.guiPopup&&!view.guiDialogs?.length&&
       (local.is_action_pressed('ui_close_dialog',false,true)||
        local instanceof InputEventKey&&local.keycode===4194305&&local.pressed&&!local.echo&&
        !local.get_modifiers_mask()&&!local.actionMap)){
      this.#cancel()
      return true
    }
    this.get_tree()[viewportInput](local,view)
    return true
  }

  protected defaultTitle(){return 'Alert!'}
  guiDialogDraw(out:DrawCommand[],paint:(owner:object,view:Viewport2D)=>DrawCommand[]){
    if(!this.#visible||!this.#host)return
    this.#layout()
    const {x,y}=this.position,{x:w,y:h}=this.size
    const offset:Affine=[1,0,0,1,x,y]
    if(!this.borderless){
      const background=new Color(.10,.10,.10,1)
      out.push({kind:'rect',size:new Vector2(w+4,h+header+2),color:background,
        transform:[1,0,0,1,x-2,y-header]})
      const {font,font_size:size}=this.#style
      const text=shape(font,this.title||this.defaultTitle(),size)
      const first=out.length
      paintRun(out,offset,font,text,Math.max(4,(w-text[0])*.5),-25,[.93,.93,.93,1],false,Infinity,size)
      for(let i=first;i<out.length;i++)out[i].clip=[x,y-header,Math.max(0,w-26),header]
      const c=new Color(.85,.85,.85,1)
      for(const sign of [1,-1])out.push({kind:'rect',color:c,size:new Vector2(14,2),
        transform:[.707,sign*.707,-sign*.707,.707,x+w-19+sign*.707,y-14-sign*5-.707]})
    }
    const client:Bounds=[x,y,w,h]
    function place(cmd:DrawCommand):DrawCommand{
      const cut=cmd.clip
      const clip=cut?intersect(client,[x+cut[0],y+cut[1],cut[2],cut[3]]):client
      const result={...cmd,transform:compose(offset,cmd.transform),clip}
      if(cmd.mask)result.mask={...cmd.mask,items:cmd.mask.items.map(place)}
      return result
    }
    for(const command of paint(this,this[canvasViewport]))out.push(place(command))
  }
}

export class ConfirmationDialog extends AcceptDialog {
  readonly #cancelButton:Button
  constructor(style:TextStyle={font:hostFont}){
    super(style)
    this.min_size=new Vector2i(200,70)
    this.#cancelButton=this.add_cancel_button()
  }
  protected override defaultTitle(){return 'Please Confirm...'}
  get_cancel_button(){return this.#cancelButton}
  get cancel_button_text(){return this.#cancelButton.text}
  set cancel_button_text(value:string){this.#cancelButton.text=value}
  set_cancel_button_text(value:string){this.cancel_button_text=value}
  get_cancel_button_text(){return this.cancel_button_text}
}

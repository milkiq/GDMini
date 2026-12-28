import {CanvasItem,computeLocalMatrixSymbol,dynamicTransform,invalidateLocalTransform,layerOf,localVisibilityHook,
  itemRectChanged} from './canvas.js'
import {Color,Rect2,Vector2} from './value.js'
import {Signal,signalHasConnections,alive,defer,watchDispose} from './object.js'
import {ThemeSlots,type ThemeHost} from './ui-theme.js'
import {ThemeBoxes,type StyleBox} from './ui-stylebox.js'
import {Theme,themeData} from './ui-live-theme.js'
import {shortcutContext,childOrderChanged,childrenOf,entered,flushLayoutSort,leaving,nodeGroups,nodeViewport,queueLayoutSort,reparentPose,canvasViewport,viewportInput,type Node,type SceneTree} from './tree.js'
import {determinant,local,inverse,transformPoint} from './affine.js'
import {InputEventScreenTouch,type InputEventGesture,type InputEventKey,type PointerEvent2D,type Affine,type WindowState} from './ports.js'
export {translationChanged} from './tree.js'
declare const GDMINI_TRANSLATION:boolean
export function displayText(control:Node,text:string){
  return (typeof GDMINI_TRANSLATION==='undefined'||GDMINI_TRANSLATION)?control.atr(text):text
}

export {childOrderChanged,childrenOf,entered,flushLayoutSort,leaving,queueLayoutSort,canvasViewport,viewportInput,Signal}
const zero=new Vector2()
const unitScale=new Vector2(1,1)
declare const GDMINI_CANVAS_NOTIFICATIONS:boolean
declare const GDMINI_CANVAS_RECT:boolean
const observeRect=typeof GDMINI_CANVAS_RECT==='undefined'||GDMINI_CANVAS_RECT||
  typeof GDMINI_CANVAS_NOTIFICATIONS==='undefined'||GDMINI_CANVAS_NOTIFICATIONS
export const guiHit=Symbol('guiHit')
export const guiKey=/* @__PURE__ */Symbol('guiKey')
export const guiFocusLost=/* @__PURE__ */Symbol('guiFocusLost')
export const guiFocusGained=/* @__PURE__ */Symbol('guiFocusGained')
export const guiScrollTouch=/* @__PURE__ */Symbol('guiScrollTouch')
export const guiDescendantFocused=/* @__PURE__ */Symbol('guiDescendantFocused')
declare const GDMINI_UI_SCROLL:boolean
declare const GDMINI_UI_OPTION:boolean
export const invalidateMinSize=Symbol('invalidateMinSize')
export const offsetChanged=Symbol('offsetChanged')
export const layoutWidth=Symbol('layoutWidth')
export const isContainer=Symbol('isContainer')
export const containerQueueSort=Symbol('containerQueueSort')
export const fitChildRect=Symbol('fitChildRect')
const guiDescendants=Symbol('guiDescendants')
declare const GDMINI_MOUSE_INPUT:boolean
declare const GDMINI_CONTROL_CURSOR:boolean
const mouseInput=typeof GDMINI_MOUSE_INPUT==='undefined'||GDMINI_MOUSE_INPUT
type GuiViewport=NonNullable<ReturnType<typeof nodeViewport>>
const routers=/* @__PURE__ */new WeakMap<GuiViewport,GuiRouter>()
declare const GDMINI_GUI_FOCUS:boolean
export const guiHovered=/* @__PURE__ */Symbol('guiHovered')
const presets=[
  [0,0,0,0],[1,0,1,0],[0,1,0,1],[1,1,1,1],
  [0,.5,0,.5],[.5,0,.5,0],[1,.5,1,.5],[.5,1,.5,1],[.5,.5,.5,.5],
  [0,0,0,1],[0,0,1,0],[1,0,1,1],[0,1,1,1],[.5,0,.5,1],[0,.5,1,.5],[0,0,1,1]
]
function rectFrom(m:Affine,size:Vector2){
  const x=Math.hypot(m[0],m[1]),y=Math.hypot(m[2],m[3])*Math.sign(determinant(m))
  return new Rect2(new Vector2(m[4],m[5]),new Vector2(size.x*x,size.y*y))
}
function bounded(value:number,minimum:number,maximum:number){
  return maximum>=0?Math.min(maximum,Math.max(value,minimum)):Math.max(value,minimum)
}
function edge(extent:number,anchor:number,offset:number){
  return Math.fround(Math.fround(extent*anchor)+offset)
}
function axis(start:number,end:number,minimum:number,grow:number,maximum=-1){
  const len=bounded(end-start,minimum,maximum)
  return [start+(end-start-len)*(grow===0?1:grow===2?.5:0),len]
}

abstract class FocusControl extends CanvasItem {
  readonly focus_entered=new Signal(this)
  readonly focus_exited=new Signal(this)
  #mode=0
  focus_neighbor_left=''
  focus_neighbor_top=''
  focus_neighbor_right=''
  focus_neighbor_bottom=''
  focus_previous=''
  focus_next=''
  #behavior=0
  get focus_behavior_recursive(){return this.#behavior}
  set focus_behavior_recursive(value:number){
    if(![0,1,2].includes(value))throw RangeError('Invalid focus behavior')
    if(value===this.#behavior)return
    this.#behavior=value
    if(this.is_inside_tree()){
      const owner=routers.get(nodeViewport(this)!)?.owner
      if(owner&&!owner.get_focus_mode_with_override())owner.release_focus()
    }
  }
  get_focus_behavior_recursive(){return this.focus_behavior_recursive}
  set_focus_behavior_recursive(v:number){this.focus_behavior_recursive=v}
  get_focus_mode_with_override(){
    if(!this.#mode)return 0
    for(let at:Node|null=this;at instanceof Control;at=at.get_parent()){
      const mode=at.focus_behavior_recursive
      if(mode!==0)return mode===2?this.#mode:0
    }
    return this.#mode
  }
  get_focus_next(){return this.focus_next}
  set_focus_next(path:string){this.focus_next=path}
  get_focus_previous(){return this.focus_previous}
  set_focus_previous(path:string){this.focus_previous=path}
  get_focus_neighbor(side:number){
    return [this.focus_neighbor_left,this.focus_neighbor_top,this.focus_neighbor_right,this.focus_neighbor_bottom][sideIndex(side)]
  }
  set_focus_neighbor(side:number,path:string){
    switch(sideIndex(side)){
      case 0:this.focus_neighbor_left=path;break
      case 1:this.focus_neighbor_top=path;break
      case 2:this.focus_neighbor_right=path;break
      case 3:this.focus_neighbor_bottom=path
    }
  }
  find_next_valid_focus(this:Control):Control|null{
    return this.is_inside_tree()?tabFocus(this.get_tree().root,nodeViewport(this)!,this,false):null
  }
  find_prev_valid_focus(this:Control):Control|null{
    return this.is_inside_tree()?tabFocus(this.get_tree().root,nodeViewport(this)!,this,true):null
  }
  find_valid_focus_neighbor(this:Control,side:number):Control|null{
    return this.is_inside_tree()?directionalFocus(nodeViewport(this)!,this,sideIndex(side)):null
  }
  get focus_mode(){return this.#mode}
  set focus_mode(mode:number){
    if(![0,1,2,3].includes(mode))throw RangeError('Invalid focus mode')
    this.#mode=mode
    if(mode===0||mode===3)this.release_focus()
  }
  set_focus_mode(mode:number){this.focus_mode=mode}
  get_focus_mode(){return this.focus_mode}
  grab_focus(hide=false){
    const mode=this.get_focus_mode_with_override()
    if((mode===1||mode===2)&&this.is_visible_in_tree())
      routers.get(nodeViewport(this)!)?.grab(this as unknown as Control,hide)
  }
  release_focus(){if(this.is_inside_tree())nodeViewport(this)?.guiRelease?.(this)}
  has_focus(ignore_hidden_focus=false){
    return this.is_inside_tree()&&!!routers.get(nodeViewport(this)!)?.owns(this as unknown as Control,ignore_hidden_focus)
  }
}
const FocusBase=(typeof GDMINI_GUI_FOCUS==='undefined'||GDMINI_GUI_FOCUS?FocusControl:CanvasItem) as typeof FocusControl
abstract class HoverControl extends FocusBase {
  readonly mouse_entered=new Signal(this)
  readonly mouse_exited=new Signal(this);
  [guiHovered]=false
}
const HoverBase=(typeof GDMINI_MOUSE_INPUT==='undefined'||GDMINI_MOUSE_INPUT?HoverControl:FocusBase) as typeof HoverControl
// A control cursor temporarily overrides the host's default. Release it on
// exit without resetting cursor changes made by Input while hovering.
const cursors=/* @__PURE__ */new WeakMap<WindowState,{prior:number;shape:number}>()
function updateCursor(tree:SceneTree,viewport:GuiViewport,target?:Control|null){
  const state=viewport.display?.windowState??tree.services.cursorWindow
  if(!state?.setCursor)return
  const before=cursors.get(state)
  const shape=target?.get_cursor_shape()??0
  if(shape){
    const prior=before&&before.shape===state.cursor?before.prior:state.cursor??0
    if(shape!==state.cursor)state.setCursor(shape)
    cursors.set(state,{prior,shape})
  }else if(before){
    if(state.cursor===before.shape)state.setCursor(before.prior)
    cursors.delete(state)
  }
}
abstract class CursorControl extends HoverBase {
  #cursor=0
  get mouse_default_cursor_shape(){return this.#cursor}
  set mouse_default_cursor_shape(shape:number){
    if(!Number.isInteger(shape)||shape<0||shape>16)return
    this.#cursor=shape
    this.refreshCursor()
  }
  protected refreshCursor(){
    const viewport=this[guiHovered]&&nodeViewport(this)
    if(viewport&&this.is_inside_tree())updateCursor(this.get_tree(),viewport,this as unknown as Control)
  }
  set_default_cursor_shape(shape:number){this.mouse_default_cursor_shape=shape}
  get_default_cursor_shape(){return this.mouse_default_cursor_shape}
  get_cursor_shape(_at=zero){return this.mouse_default_cursor_shape}
}
const ControlBase=(typeof GDMINI_CONTROL_CURSOR==='undefined'||GDMINI_CONTROL_CURSOR?CursorControl:HoverBase) as typeof CursorControl
declare const GDMINI_UI_COLORS:boolean
declare const GDMINI_UI_STYLEBOX:boolean
declare const GDMINI_UI_THEME:boolean
// Keep the theme helpers on named protected members. A computed method
// next to private fields makes ES2020 emit WeakMap initializers inside
// the key expression, retaining the entire theme class in display-only games.
abstract class ThemeControl extends ControlBase {
  readonly theme_changed=new Signal(this)
  #slots?:ThemeSlots
  get #theme(){
    return this.#slots??=new ThemeSlots(this as unknown as ThemeHost,()=>this.theme_changed.emit())
  }
  begin_bulk_theme_override(){this.#theme.begin()}
  protected get $themeSlots(){return this.#theme}
  protected $boxChanged(){this.#theme.notify()}
  end_bulk_theme_override(){this.#theme.end()}
  get_theme_default_font_size(){return 16}
  get_theme_default_base_scale(){return 1}
  get_theme_color(name:string,kind=''){return this.#theme.color(name,kind)}
  get_theme_font_size(name:string,kind=''){return this.#theme.read('size',name,kind) as number}
  get_theme_constant(name:string,kind=''){return (this.#theme.read('constant',name,kind)??0) as number}
  has_theme_color(name:string,kind=''){return this.#theme.read('color',name,kind)!==undefined}
  has_theme_font_size(name:string,kind=''){return this.#theme.read('size',name,kind)!==undefined}
  has_theme_constant(name:string,kind=''){return this.#theme.read('constant',name,kind)!==undefined}
  has_theme_color_override(name:string){return this.#theme.hasOverride('color',name)}
  has_theme_font_size_override(name:string){return this.#theme.hasOverride('size',name)}
  has_theme_constant_override(name:string){return this.#theme.hasOverride('constant',name)}
  add_theme_color_override(name:string,value:Color){
    if(!(value instanceof Color))throw TypeError('Expected a Color override')
    this.#theme.write('color',name,[value.r,value.g,value.b,value.a])
  }
  add_theme_font_size_override(name:string,value:number){
    if(!Number.isInteger(value)||value<=0)throw RangeError('Expected a positive font size override')
    this.#theme.write('size',name,value)
  }
  add_theme_constant_override(name:string,value:number){
    if(!Number.isInteger(value))throw RangeError('Expected an integer constant override')
    this.#theme.write('constant',name,value)
  }
  remove_theme_color_override(name:string){this.#theme.write('color',name)}
  remove_theme_font_size_override(name:string){this.#theme.write('size',name)}
  remove_theme_constant_override(name:string){this.#theme.write('constant',name)}
}
abstract class StyledControl extends ThemeControl {
  #boxes?:ThemeBoxes
  get #styleboxes(){return this.#boxes??=new ThemeBoxes(this,()=>this.$boxChanged())}
  protected get $themeBoxes(){return this.#styleboxes}
  get gdmini_styleboxes(){return this.#boxes?.bindings??[]}
  set gdmini_styleboxes(rows:ThemeBoxes['bindings']){this.#styleboxes.bindings=rows}
  get_theme_stylebox(name:string,kind=''){return this.#styleboxes.read(name,kind)}
  has_theme_stylebox(name:string,kind=''){return this.#styleboxes.has(name,kind)}
  has_theme_stylebox_override(name:string){return this.#boxes?.hasLocal(name)??false}
  add_theme_stylebox_override(name:string,box:StyleBox){this.#styleboxes.write(name,box)}
  remove_theme_stylebox_override(name:string){this.#boxes?.write(name,null)}
}
abstract class ThemedControl extends StyledControl {
  #ownTheme:Theme|null=null
  #variation=''
  #chain:readonly Theme[]=[]
  #listening=false
  readonly #resourceChanged=()=>{
    const current=this.#ownTheme
    if(!this.is_inside_tree()){this.$refreshTheme(false);return}
    this[defer](()=>{
      if(this[alive]&&this.#ownTheme===current)this.$refreshTheme(true)
    })
  }
  get theme(){return this.#ownTheme}
  set theme(value:Theme|null){
    if(value===this.#ownTheme)return
    if(value!==null&&!(value instanceof Theme))throw TypeError('Expected a Theme')
    this.#ownTheme?.changed.disconnect(this.#resourceChanged)
    this.#ownTheme=value
    if(value){
      if(!this.#listening){
        this.#listening=true
        watchDispose(this,()=>this.#ownTheme?.changed.disconnect(this.#resourceChanged))
      }
      value.changed.connect(this.#resourceChanged)
    }
    this.$refreshTheme(true)
  }
  set_theme(v:Theme|null){this.theme=v}
  get_theme(){return this.theme}
  // The default getters consult the resource directly. Named slots are
  // cached until the deferred theme_changed notification.
  override get_theme_default_font_size(){
    return this.#chain.find(t=>t.has_default_font_size())?.default_font_size??16
  }
  override get_theme_default_base_scale(){
    return this.#chain.find(t=>t.has_default_base_scale())?.default_base_scale??1
  }
  get theme_type_variation(){return this.#variation}
  set theme_type_variation(v:string){
    if(v===this.#variation)return
    this.#variation=v
    this.$refreshTheme(false)
  }
  set_theme_type_variation(v:string){this.theme_type_variation=v}
  get_theme_type_variation(){return this.#variation}
  protected $refreshTheme(recursive:boolean,notify=true,detaching=false){
    const parent=detaching?null:this.get_parent()
    const inherited=parent instanceof ThemedControl?parent.#chain:[]
    const chain=this.#ownTheme?[this.#ownTheme,...inherited]:inherited
    if(chain.length||this.#chain.length){
      const owner=this as unknown as ThemeHost
      const kind=owner.gdmini_ui?.themeType??this.get_class()
      if(!owner.gdmini_ui?.themeType)owner.gdmini_ui={...owner.gdmini_ui,themeType:kind}
      this.#chain=chain
      const values=themeData(chain,kind,this.#variation)
      this.$themeSlots.inherit(values,k=>themeData(chain,k))
      this.$themeBoxes.inherit(values.boxes,k=>themeData(chain,k).boxes)
      if(notify)this.$themeSlots.notify()
    }else if(notify)this.$themeSlots.notify()
    if(recursive)for(const child of childrenOf(this))if(child instanceof ThemedControl)
      child.$refreshTheme(true,notify)
  }
}
const ThemeBase=(typeof GDMINI_UI_THEME==='undefined'||GDMINI_UI_THEME?ThemedControl:
  typeof GDMINI_UI_STYLEBOX==='undefined'||GDMINI_UI_STYLEBOX?StyledControl:
  typeof GDMINI_UI_COLORS==='undefined'||GDMINI_UI_COLORS?ThemeControl:ControlBase) as typeof ThemedControl

declare const GDMINI_GUI_ROUTER:boolean
declare const GDMINI_GESTURE_INPUT:boolean
abstract class RoutedControl extends ThemeBase {
  readonly gui_input=new Signal<[PointerEvent2D|InputEventKey|InputEventGesture]>(this)
  _gui_input(_event:PointerEvent2D|InputEventKey|InputEventGesture):void{}
  declare [guiKey]?:(event:InputEventKey)=>void
  declare [guiFocusLost]?:()=>void
  declare [guiFocusGained]?:()=>void
  declare [guiScrollTouch]?:(event:PointerEvent2D,target:Control)=>boolean
  declare [guiDescendantFocused]?:(control:Control)=>void
  nativeGuiInput(_event:PointerEvent2D):void{}
  #mouseBehavior=0
  get mouse_behavior_recursive(){return this.#mouseBehavior}
  set mouse_behavior_recursive(value:number){
    if(![0,1,2].includes(value))throw RangeError('Invalid mouse behavior')
    this.#mouseBehavior=value
  }
  set_mouse_behavior_recursive(value:number){this.mouse_behavior_recursive=value}
  get_mouse_behavior_recursive(){return this.mouse_behavior_recursive}
  get_mouse_filter_with_override(this:Control){
    for(let at:Node|null=this;at instanceof Control;at=at!.get_parent()){
      if(!at.mouse_behavior_recursive)continue
      if(at.mouse_behavior_recursive===1)return 2
      break
    }
    return this.mouse_filter
  }
  accept_event(){if(this.is_inside_tree())routers.get(nodeViewport(this)!)?.accept()}
  protected connectGui(){
    const tree=this.get_tree()
    const viewport=nodeViewport(this)
    if(!viewport)throw Error('Control requires a 2D viewport')
    let router=routers.get(viewport)
    if(!router){
      router=new GuiRouter(tree,viewport)
      routers.set(viewport,router)
      viewport.guiInput=router.handle.bind(router)
      if(typeof GDMINI_GESTURE_INPUT==='undefined'||GDMINI_GESTURE_INPUT)
        viewport.guiGesture=router.handleGesture.bind(router)
      if(typeof GDMINI_GUI_FOCUS==='undefined'||GDMINI_GUI_FOCUS){
        viewport.guiKey=event=>router!.handleKey(event)
        viewport.guiOwner=()=>router!.owner
        viewport.guiRelease=candidate=>router!.release(candidate)
      }
    }
    router.count++
    for(let p:Node|null=this;p;p=p.get_parent()){
      const b=p as Node&{[guiDescendants]?:number}
      b[guiDescendants]=(b[guiDescendants]??0)+1
    }
  }
  protected disconnectGui(){
    for(let p:Node|null=this;p;p=p.get_parent()){
      const b=p as Node&{[guiDescendants]?:number}
      if(b[guiDescendants])b[guiDescendants]!--
    }
    const viewport=nodeViewport(this)!,router=routers.get(viewport)!
    router.forget(this as unknown as Control)
    if(--router.count===0){
      viewport.guiInput=undefined
      if(typeof GDMINI_GESTURE_INPUT==='undefined'||GDMINI_GESTURE_INPUT)viewport.guiGesture=undefined
      if(typeof GDMINI_GUI_FOCUS==='undefined'||GDMINI_GUI_FOCUS){
        viewport.guiOwner=undefined;viewport.guiRelease=undefined;viewport.guiKey=undefined
      }
      routers.delete(viewport)
    }
  }
}
const RoutedBase=(typeof GDMINI_GUI_ROUTER==='undefined'||GDMINI_GUI_ROUTER?RoutedControl:ThemeBase) as typeof RoutedControl

declare const GDMINI_UI_CONTROL:boolean
const geometry=typeof GDMINI_UI_CONTROL==='undefined'||GDMINI_UI_CONTROL
const changeAnchor=Symbol('changeAnchor')
const parentArea=Symbol('parentArea')
const changeOffsets=Symbol('changeOffsets')
const changeRect=Symbol('changeRect')
const parentPoint=Symbol('parentPoint')
const sizeLimitsChanged=Symbol('sizeLimitsChanged')
const unlimited=new Vector2(-1,-1)
function sideIndex(side:number){
  if(!Number.isInteger(side)||side<0||side>3)throw RangeError('Invalid control side')
  return side
}
function preset(index:number){
  if(!Number.isInteger(index)||!presets[index])throw RangeError('Invalid anchor preset')
  return presets[index]
}
function limits(v:Vector2,min:Vector2,max:Vector2){
  return new Vector2(bounded(v.x,min.x,max.x),bounded(v.y,min.y,max.y))
}
function presetEdges(low:number,high:number,extent:number,length:number,margin:number){
  if(low!==high)return [margin,extent-margin]
  const offset=low===0?margin:low===1?-margin:0
  const start=(extent-length)*low+offset
  return [start,start+length]
}

abstract class GeometryControl extends RoutedBase {
  readonly resized=new Signal(this)
  readonly minimum_size_changed=new Signal(this)
  readonly maximum_size_changed=new Signal(this)
  readonly size_flags_changed=new Signal(this)
  #minQueued=false
  #maxQueued=false
  #maximum=unlimited
  #ratio=zero;
  [sizeLimitsChanged](this:Control,minimum:boolean,before:Vector2){
    if(!this.is_inside_tree()||!this.is_visible_in_tree())return
    if(minimum?this.#minQueued:this.#maxQueued)return
    if(minimum)this.#minQueued=true
    else this.#maxQueued=true
    this.get_tree().defer(()=>{
      if(minimum)this.#minQueued=false
      else this.#maxQueued=false
      if(!this.is_inside_tree())return
      const after=minimum?this.get_combined_minimum_size():this.get_combined_maximum_size()
      if(!after.equals(before)){
        this.get_size()
        if(minimum)this.minimum_size_changed.emit()
        else this.maximum_size_changed.emit()
      }
    })
  }
  get custom_maximum_size(){return this.#maximum}
  set custom_maximum_size(v:Vector2){
    if(!Number.isFinite(v.x)||!Number.isFinite(v.y))throw RangeError('Invalid maximum size')
    const size=new Vector2(v.x<0?-1:v.x,v.y<0?-1:v.y)
    if(size.equals(this.#maximum))return
    const self=this as unknown as Control,old=this.#maximum
    this.#maximum=size
    self[sizeLimitsChanged](false,old)
    self[invalidateMinSize]()
  }
  get_maximum_size(){return unlimited}
  get_combined_maximum_size(){return this.#maximum}
  get_bound_minimum_size(this:Control){
    return limits(zero,this.get_combined_minimum_size(),this.get_combined_maximum_size())
  }
  update_minimum_size(this:Control){this[invalidateMinSize]()}
  update_maximum_size(this:Control){this[invalidateMinSize]()}
  set_custom_maximum_size(v:Vector2){this.custom_maximum_size=v}
  get_custom_maximum_size(){return this.custom_maximum_size}
  set_custom_minimum_size(this:Control,v:Vector2){this.custom_minimum_size=v}
  get_custom_minimum_size(this:Control){return this.custom_minimum_size}
  get_parent_area_size(this:Control){return this[parentArea]()}
  get_parent_control():Control|null{
    const p=this.get_parent()
    return p instanceof Control?p:null
  }
  set_anchor(this:Control,side:number,value:number,keepOffset=false,pushOpposite=true){
    this[changeAnchor](sideIndex(side),value,keepOffset,pushOpposite)
  }
  get_anchor(this:Control,side:number){
    return [this.anchor_left,this.anchor_top,this.anchor_right,this.anchor_bottom][sideIndex(side)]
  }
  set_offset(this:Control,side:number,value:number){
    if(!Number.isFinite(value))throw RangeError('Invalid control offset')
    switch(sideIndex(side)){
      case 0:this.offset_left=value;break
      case 1:this.offset_top=value;break
      case 2:this.offset_right=value;break
      case 3:this.offset_bottom=value;break
    }
  }
  get_offset(this:Control,side:number){
    return [this.offset_left,this.offset_top,this.offset_right,this.offset_bottom][sideIndex(side)]
  }
  set_anchor_and_offset(this:Control,side:number,anchor:number,offset:number,pushOpposite=false){
    this.set_anchor(side,anchor,false,pushOpposite)
    this.set_offset(side,offset)
  }
  set_begin(this:Control,v:Vector2){this[changeOffsets](v.x,v.y,this.offset_right,this.offset_bottom)}
  set_end(this:Control,v:Vector2){this[changeOffsets](this.offset_left,this.offset_top,v.x,v.y)}
  get_begin(this:Control){return new Vector2(this.offset_left,this.offset_top)}
  get_end(this:Control){return new Vector2(this.offset_right,this.offset_bottom)}
  set_anchors_preset(this:Control,index:number,keepOffsets=false){
    const values=preset(index)
    for(let i=0;i<4;i++)this[changeAnchor](i,values[i],keepOffsets,true)
  }
  set_offsets_preset(this:Control,index:number,mode=0,margin=0){
    if(!Number.isInteger(mode)||mode<0||mode>3||!Number.isFinite(margin))throw RangeError('Invalid preset mode or margin')
    const [left,top,right,bottom]=preset(index),parent=this[parentArea]()
    const min=this.get_bound_minimum_size(),size=this.size
    const [l,r]=presetEdges(left,right,parent.x,mode&1?size.x:min.x,margin)
    const [t,b]=presetEdges(top,bottom,parent.y,mode&2?size.y:min.y,margin)
    this[changeOffsets](l-parent.x*this.anchor_left,t-parent.y*this.anchor_top,
      r-parent.x*this.anchor_right,b-parent.y*this.anchor_bottom)
  }
  set_anchors_and_offsets_preset(this:Control,index:number,mode=0,margin=0){
    // The combined operation keeps offsets while switching anchors. Its
    // resize mode then acts on the size of that intermediate rectangle.
    this.set_anchors_preset(index,true)
    this.set_offsets_preset(index,mode,margin)
  }
  set_position(this:Control,v:Vector2,keepOffsets=false){this[changeRect](v,this.size,keepOffsets)}
  set_size(this:Control,v:Vector2,keepOffsets=false){this[changeRect](this.position,v,keepOffsets)}
  set_global_position(this:Control,v:Vector2,keepOffsets=false){this.set_position(this[parentPoint](v),keepOffsets)}
  get_global_position(this:Control){return this.global_position}
  get_screen_position(this:Control){return this.is_inside_tree()?transformPoint(this.screenMatrix(),zero):zero}
  set_rotation(this:Control,value:number){this.rotation=value}
  get_rotation(this:Control){return this.rotation}
  set_rotation_degrees(this:Control,value:number){this.rotation_degrees=value}
  get_rotation_degrees(this:Control){return this.rotation_degrees}
  set_scale(this:Control,v:Vector2){this.scale=v}
  get_scale(this:Control){return this.scale}
  set_pivot_offset(this:Control,v:Vector2){this.pivot_offset=v}
  get_pivot_offset(this:Control){return this.pivot_offset}
  get pivot_offset_ratio(){return this.#ratio}
  set pivot_offset_ratio(v:Vector2){
    if(this.#ratio.equals(v))return
    this.#ratio=v
    this[invalidateLocalTransform]()
  }
  set_pivot_offset_ratio(v:Vector2){this.pivot_offset_ratio=v}
  get_pivot_offset_ratio(){return this.pivot_offset_ratio}
  get_combined_pivot_offset(this:Control){
    const ratio=this.#ratio
    if(!ratio.x&&!ratio.y)return this.pivot_offset
    const s=this.size,p=this.pivot_offset
    return new Vector2(p.x+s.x*ratio.x,p.y+s.y*ratio.y)
  }
  set_h_grow_direction(this:Control,v:number){this.grow_horizontal=v}
  get_h_grow_direction(this:Control){return this.grow_horizontal}
  set_v_grow_direction(this:Control,v:number){this.grow_vertical=v}
  get_v_grow_direction(this:Control){return this.grow_vertical}
  set_h_size_flags(this:Control,v:number){this.size_flags_horizontal=v}
  get_h_size_flags(this:Control){return this.size_flags_horizontal}
  set_v_size_flags(this:Control,v:number){this.size_flags_vertical=v}
  get_v_size_flags(this:Control){return this.size_flags_vertical}
  set_stretch_ratio(this:Control,v:number){this.size_flags_stretch_ratio=v}
  get_stretch_ratio(this:Control){return this.size_flags_stretch_ratio}
}
const GeometryBase=(typeof GDMINI_UI_CONTROL==='undefined'||GDMINI_UI_CONTROL?GeometryControl:RoutedBase) as typeof GeometryControl

declare const GDMINI_KEY_INPUT:boolean
abstract class ShortcutControl extends GeometryBase {
  #shortcutContext:Node|null=null
  get shortcut_context(){return this.#shortcutContext?.[alive]?this.#shortcutContext:null}
  set shortcut_context(node:Node|null){this.#shortcutContext=node}
  get_shortcut_context(){return this.shortcut_context}
  set_shortcut_context(node:Node|null){this.shortcut_context=node}
  [shortcutContext](){return this.shortcut_context}
}
const ShortcutBase=(typeof GDMINI_KEY_INPUT==='undefined'||GDMINI_KEY_INPUT?ShortcutControl:GeometryBase) as typeof ShortcutControl

export class Control extends ShortcutBase {
  get [isContainer]():boolean{return false}
  [containerQueueSort]():void{}
  [offsetChanged]():void{}
  #posCache=zero
  #sizeCache=zero
  #minCache=zero
  #minValid=false
  #anchoredDirty=true
  #managed=false
  #dynamicAnchor=false
  #parentW=-1
  #parentH=-1
  #watchedViewport?:GuiViewport
  #onViewportResize=()=>this.#markAnchoredDirty()
  override [dynamicTransform](){return this.#dynamicAnchor}
  [localVisibilityHook](){
    const parent=this.get_parent()
    if(parent instanceof Control&&parent[isContainer]){
      parent[invalidateMinSize]()
      parent[containerQueueSort]?.()
    }
  }
  override [entered](){
    super[entered]()
    if(typeof GDMINI_UI_THEME==='undefined'||GDMINI_UI_THEME)this.$refreshTheme(false,false)
    if(typeof GDMINI_GUI_ROUTER==='undefined'||GDMINI_GUI_ROUTER)super.connectGui()
    this.#minValid=false
    const parent=this.get_parent()
    this.#managed=!!(parent instanceof Control&&parent[isContainer]&&!this.top_level)
    this.#dynamicAnchor=!this.#managed&&(parent instanceof CanvasItem)&&!(parent instanceof Control)
    if(!this.#managed&&!(parent instanceof CanvasItem)){
      const vp=nodeViewport(this)
      if(vp){this.#watchedViewport=vp;vp.watchResize(this.#onViewportResize,true)}
    }
    if(this.#managed){
      const min=this.get_combined_minimum_size()
      this.#applyCachedRect(0,0,Math.max(this.#sizeCache.x,min.x),Math.max(this.#sizeCache.y,min.y))
      ;(parent as Control)[invalidateMinSize]()
      ;(parent as Control)[containerQueueSort]()
    }else{
      this.#anchoredDirty=true
      this.#syncRect()
      if(this[isContainer])this[containerQueueSort]()
    }
  }
  override [leaving](){
    if(typeof GDMINI_UI_THEME==='undefined'||GDMINI_UI_THEME)this.$refreshTheme(false,false,true)
    if(this.#watchedViewport){
      this.#watchedViewport.watchResize(this.#onViewportResize,false)
      this.#watchedViewport=undefined
    }
    const parent=this.get_parent()
    this.#managed=false
    this.#dynamicAnchor=false
    this.#anchoredDirty=true
    if(parent instanceof Control&&parent[isContainer]&&parent.is_inside_tree()){
      parent[invalidateMinSize]()
      parent[containerQueueSort]?.()
    }
    if(typeof GDMINI_GUI_ROUTER==='undefined'||GDMINI_GUI_ROUTER)super.disconnectGui()
    super[leaving]()
  }
  clip_contents=false
  mouse_force_pass_scroll_events=true
  set_force_pass_scroll_events(v:boolean){this.mouse_force_pass_scroll_events=v}
  is_force_pass_scroll_events(){return this.mouse_force_pass_scroll_events}
  set_mouse_filter(v:number){this.mouse_filter=v}
  get_mouse_filter(){return this.mouse_filter}
  set_clip_contents(v:boolean){this.clip_contents=v}
  is_clipping_contents(){return this.clip_contents}
  get_size(){return this.size}
  get_position(){return this.position}
  #mode=0
  #custom=false
  #anchors=[0,0,0,0]
  get layout_mode(){
    const parent=this.get_parent()
    if(!(parent instanceof Control))return 3
    if(parent[isContainer])return 2
    return this.anchors_preset!==0||this.#mode===1?1:0
  }
  set layout_mode(mode:number){
    if(mode!==0&&mode!==1&&mode!==2&&mode!==3)throw RangeError('Unsupported control layout')
    // Godot stores the editor request. The effective mode is derived from
    // the current parent, including after a Control has been reparented.
    this.#mode=mode
    if(mode===0)this.#applyPreset(0)
  }
  #markAnchoredDirty(defer=false){
    this.#anchoredDirty=true
    // Editing an anchor or invalidating a minimum is not itself a movement.
    // Notify only after solving both the position and size of the new rect.
    if(!defer&&!this.#managed&&this.is_inside_tree()&&(observeRect||geometry&&signalHasConnections(this.resized)))
      this.#syncRect()
    else this[invalidateLocalTransform](false)
  }
  // The editor properties call the C++ overload with keep_offset = true.
  // Script calls to set_anchor() bind the opposite default explicitly.
  [changeAnchor](side:number,value:number,keep=true,push=true){
    if(!Number.isFinite(value))throw RangeError('Invalid control anchor')
    const opposite=(side+2)%4,old=this.#anchors[side],other=this.#anchors[opposite]
    value=Math.fround(value)
    this.#anchors[side]=value
    if(side<2?value>other:value<other){
      if(push)this.#anchors[opposite]=value
      else this.#anchors[side]=other
    }
    if(!keep&&this.is_inside_tree()){
      const size=this[parentArea](),extent=side%2?size.y:size.x
      const offsets=[this.#offsetL,this.#offsetT,this.#offsetR,this.#offsetB]
      offsets[side]=edge(extent,old,offsets[side])-Math.fround(this.#anchors[side]*extent)
      offsets[opposite]=edge(extent,other,offsets[opposite])-Math.fround(this.#anchors[opposite]*extent)
      this[changeOffsets](offsets[0],offsets[1],offsets[2],offsets[3])
    }else{
      this.#markAnchoredDirty()
      if(side%2===0)this[offsetChanged]()
    }
  }
  get anchor_left(){return this.#anchors[0]}
  set anchor_left(v:number){this[changeAnchor](0,v)}
  get anchor_top(){return this.#anchors[1]}
  set anchor_top(v:number){this[changeAnchor](1,v)}
  get anchor_right(){return this.#anchors[2]}
  set anchor_right(v:number){this[changeAnchor](2,v)}
  get anchor_bottom(){return this.#anchors[3]}
  set anchor_bottom(v:number){this[changeAnchor](3,v)}
  #offsetL=0
  #offsetT=0
  #offsetR=0
  #offsetB=0
  get offset_left(){return this.#offsetL}
  set offset_left(v:number){if(this.#offsetL===v)return;this.#offsetL=v;this.#markAnchoredDirty();this[offsetChanged]?.()}
  get offset_top(){return this.#offsetT}
  set offset_top(v:number){if(this.#offsetT===v)return;this.#offsetT=v;this.#markAnchoredDirty()}
  get offset_right(){return this.#offsetR}
  set offset_right(v:number){if(this.#offsetR===v)return;this.#offsetR=v;this.#markAnchoredDirty();this[offsetChanged]?.()}
  get offset_bottom(){return this.#offsetB}
  set offset_bottom(v:number){if(this.#offsetB===v)return;this.#offsetB=v;this.#markAnchoredDirty()}
  #growH=1
  #growV=1
  get grow_horizontal(){return this.#growH}
  set grow_horizontal(v:number){if(this.#growH===v)return;this.#growH=v;this.#markAnchoredDirty()}
  get grow_vertical(){return this.#growV}
  set grow_vertical(v:number){if(this.#growV===v)return;this.#growV=v;this.#markAnchoredDirty()}
  #customMin=zero
  get custom_minimum_size(){return this.#customMin}
  set custom_minimum_size(v:Vector2){
    if(this.#customMin===v||(this.#customMin.x===v.x&&this.#customMin.y===v.y))return
    this.#customMin=v
    this[invalidateMinSize]()
  }
  #flagsH=1
  #flagsV=1
  #stretchRatio=1
  #notifyContainerSort(){
    if(geometry)this.size_flags_changed.emit()
    const parent=this.get_parent()
    if(parent instanceof Control&&parent[isContainer])parent[containerQueueSort]?.()
  }
  get size_flags_horizontal(){return this.#flagsH}
  set size_flags_horizontal(v:number){if(this.#flagsH===v)return;this.#flagsH=v;this.#notifyContainerSort()}
  get size_flags_vertical(){return this.#flagsV}
  set size_flags_vertical(v:number){if(this.#flagsV===v)return;this.#flagsV=v;this.#notifyContainerSort()}
  get size_flags_stretch_ratio(){return this.#stretchRatio}
  set size_flags_stretch_ratio(v:number){if(this.#stretchRatio===v)return;this.#stretchRatio=v;this.#notifyContainerSort()}
  get_minimum_size():Vector2{return zero}
  reset_size(){this.size=zero}
  [invalidateMinSize](){
    if(geometry&&this.#minValid)this[sizeLimitsChanged](true,this.#minCache)
    this.#minValid=false
    if(!this.#managed)this.#markAnchoredDirty(true)
    const parent=this.get_parent()
    if(parent instanceof Control&&parent[isContainer]){
      parent[invalidateMinSize]()
      parent[containerQueueSort]?.()
    }
  }
  get_combined_minimum_size():Vector2{
    if(!this.#minValid){
      const min=this.get_minimum_size(),custom=this.#customMin
      this.#minCache=new Vector2(Math.max(min.x,custom.x),Math.max(min.y,custom.y))
      this.#minValid=true
    }
    return this.#minCache
  }
  #rot=0
  #scale=unitScale
  #pivot=zero
  get rotation(){return this.#rot}
  set rotation(v:number){if(this.#rot===v)return;this.#rot=v;this[invalidateLocalTransform]()}
  get rotation_degrees(){return this.#rot*180/Math.PI}
  set rotation_degrees(angle:number){this.rotation=angle*Math.PI/180}
  get scale(){return this.#scale}
  set scale(v:Vector2){
    if(this.#scale===v||(this.#scale.x===v.x&&this.#scale.y===v.y))return
    this.#scale=v
    this[invalidateLocalTransform]()
  }
  get pivot_offset(){return this.#pivot}
  set pivot_offset(v:Vector2){
    if(this.#pivot===v||(this.#pivot.x===v.x&&this.#pivot.y===v.y))return
    this.#pivot=v
    this[invalidateLocalTransform]()
  }
  #filter=0
  get mouse_filter(){return this.#filter}
  set mouse_filter(v:number){
    if(![0,1,2].includes(v))throw RangeError('Invalid mouse filter')
    this.#filter=v
  }
  get anchors_preset(){
    if(this.#mode===0||this.#mode===2)return 0
    if(this.#custom)return -1
    return presets.findIndex(p=>p.every((a,i)=>a===this.#anchors[i]))
  }
  set anchors_preset(v:number){
    if(v===-1){this.#custom=true;return}
    if(!presets[v])throw RangeError('Unsupported anchor preset')
    if(this.#mode!==0)this.#applyPreset(v)
  }
  #applyPreset(v:number){
    // Corner and centered presets keep the old size. Wide presets take
    // minimum size on the constrained axis and span the other dimension.
    const size=v<9?this.size:geometry?this.get_bound_minimum_size():this.get_combined_minimum_size()
    const [l,t,r,b]=presets[v]
    this.#anchors=[l,t,r,b]
    this.#custom=false
    this.#offsetL=l===r?-l*size.x:0
    this.#offsetT=t===b?-t*size.y:0
    this.#offsetR=l===r?(1-r)*size.x:0
    this.#offsetB=t===b?(1-b)*size.y:0
    this.#growH=l===r&&l!==.5?1-l:2
    this.#growV=t===b&&t!==.5?1-t:2
    this.#markAnchoredDirty()
    this[offsetChanged]?.()
  }
  [parentArea]():Vector2{
    if(!this.is_inside_tree())return zero
    const parent=this.get_parent()
    if(parent instanceof Control)return parent.size
    if(parent instanceof CanvasItem)return parent.anchorRect().size
    return this.get_viewport_rect().size
  }
  // A wrapping control can be queried while its own size is being solved.
  // Use anchors or the last container allocation, never recurse into size.
  [layoutWidth](){
    const diff=this.#anchors[2]-this.#anchors[0]
    const request=this.#managed?this.#sizeCache.x:
      this.#offsetR-this.#offsetL+(diff?diff*this[parentArea]().x:0)
    const width=Math.max(request,this.#customMin.x)
    const max=geometry?this.get_combined_maximum_size().x:-1
    return max>0?width>0?Math.min(width,max):max:width
  }
  #applyCachedRect(x:number,y:number,w:number,h:number){
    const pos=this.#posCache
    const posChanged=x!==pos.x||y!==pos.y
    const before=this.#sizeCache
    const sizeChanged=w!==before.x||h!==before.y
    if(!posChanged&&!sizeChanged)return
    if(posChanged)this.#posCache=new Vector2(x,y)
    if(sizeChanged)this.#sizeCache=new Vector2(w,h)
    const resized=sizeChanged&&(Math.abs(w-before.x)>Math.max(1,Math.abs(w))*1e-5||
      Math.abs(h-before.y)>Math.max(1,Math.abs(h))*1e-5)
    const moved=posChanged&&(Math.abs(x-pos.x)>Math.max(1,Math.abs(x))*1e-5||
      Math.abs(y-pos.y)>Math.max(1,Math.abs(y))*1e-5)
    if(posChanged||(typeof GDMINI_CANVAS_NOTIFICATIONS==='undefined'||GDMINI_CANVAS_NOTIFICATIONS)&&resized||
       geometry&&(this.pivot_offset_ratio.x||this.pivot_offset_ratio.y))
      this[invalidateLocalTransform](moved||resized)
    if((moved||resized)&&this.is_inside_tree())itemRectChanged(this,resized)
    if(sizeChanged){
      if(this.#managed&&before.x!==w){
        const measured=this.#minValid
        this[offsetChanged]()
        // Wrapping text may have been measured before a container allocated
        // its final width. Its new line count needs one more layout pass,
        // even while the parent suppresses ordinary recursive queue_sort().
        const parent=this.get_parent()
        if(measured&&!this.#minValid&&parent instanceof Control&&parent.is_inside_tree())
          parent.get_tree()[queueLayoutSort](parent)
      }
      if(this[isContainer])this[containerQueueSort]?.()
      else{
        const children=childrenOf(this)
        for(let i=0;i<children.length;i++){
          const c=children[i]
          if(c instanceof Control&&!c.#managed)c.#markAnchoredDirty()
        }
      }
      if(resized&&this.is_inside_tree()){
        if(geometry)this.resized.emit()
        if((typeof GDMINI_CANVAS_NOTIFICATIONS==='undefined'||GDMINI_CANVAS_NOTIFICATIONS)&&'_notification' in this)
          this.notification(40)
      }
    }
  }
  [fitChildRect](x:number,y:number,w:number,h:number){
    if(geometry){
      const max=this.get_combined_maximum_size()
      if(max.x>=0)w=Math.min(w,max.x)
      if(max.y>=0)h=Math.min(h,max.y)
    }
    this.#applyCachedRect(x,y,w,h)
  }
  #syncRect(){
    if(this.#managed)return
    const s=this[parentArea]()
    if(!this.#anchoredDirty&&s.x===this.#parentW&&s.y===this.#parentH)return
    if(s.x!==this.#parentW&&this.#anchors[2]!==this.#anchors[0])this[offsetChanged]()
    const min=this.get_combined_minimum_size()
    this.#anchoredDirty=false
    this.#parentW=s.x
    this.#parentH=s.y
    const max=geometry?this.get_combined_maximum_size():unlimited
    const [x,w]=axis(edge(s.x,this.#anchors[0],this.#offsetL),edge(s.x,this.#anchors[2],this.#offsetR),min.x,this.#growH,max.x)
    const [y,h]=axis(edge(s.y,this.#anchors[1],this.#offsetT),edge(s.y,this.#anchors[3],this.#offsetB),min.y,this.#growV,max.y)
    this.#applyCachedRect(x,y,w,h)
  }
  [changeOffsets](l:number,t:number,r:number,b:number){
    if(!Number.isFinite(l+t+r+b))throw RangeError('Invalid control offsets')
    const horizontal=l!==this.#offsetL||r!==this.#offsetR
    this.#offsetL=Math.fround(l);this.#offsetT=Math.fround(t)
    this.#offsetR=Math.fround(r);this.#offsetB=Math.fround(b)
    if(horizontal)this[offsetChanged]?.()
    this.#markAnchoredDirty()
  }
  [changeRect](pos:Vector2,requested:Vector2,keep=false){
    const min=this.get_combined_minimum_size()
    const size=limits(requested,min,geometry?this.get_combined_maximum_size():unlimited)
    let {x,y}=pos
    if(!this.#managed){
      const old=this.size
      x-=(size.x-old.x)*(this.#growH===0?1:this.#growH===2?.5:0)
      y-=(size.y-old.y)*(this.#growV===0?1:this.#growV===2?.5:0)
    }
    const parent=this[parentArea]()
    if(keep){
      if(!parent.x||!parent.y)return
      this.#anchors=[Math.fround((x-this.#offsetL)/parent.x),Math.fround((y-this.#offsetT)/parent.y),
        Math.fround((x+size.x-this.#offsetR)/parent.x),Math.fround((y+size.y-this.#offsetB)/parent.y)]
      this.#markAnchoredDirty()
    }else this[changeOffsets](x-parent.x*this.anchor_left,y-parent.y*this.anchor_top,
      x+size.x-parent.x*this.anchor_right,y+size.y-parent.y*this.anchor_bottom)
    if(this.#managed)this.#applyCachedRect(x,y,size.x,size.y)
    else if(observeRect&&!this.is_inside_tree())this.#syncRect()
  }
  get size():Vector2{this.#syncRect();return this.#sizeCache}
  set size(v:Vector2){this[changeRect](this.position,v)}
  get position():Vector2{this.#syncRect();return this.#posCache}
  set position(v:Vector2){this[changeRect](v,this.size)}
  get global_position():Vector2{return transformPoint(this.globalMatrix(),zero)}
  [reparentPose](){
    if(!nodeGroups)return
    const position=this.global_position
    return ()=>{this.global_position=position}
  }
  [parentPoint](v:Vector2){
    const parent=this.get_parent()
    const point=parent instanceof CanvasItem&&!this.top_level?transformPoint(inverse(parent.globalMatrix()),v):v
    const pivot=geometry?this.get_combined_pivot_offset():this.#pivot
    return point.minus(transformPoint(local(zero,this.#rot,this.#scale,pivot),zero))
  }
  set global_position(v:Vector2){this.position=this[parentPoint](v)}
  [computeLocalMatrixSymbol](){
    return local(this.position,this.#rot,this.#scale,geometry?this.get_combined_pivot_offset():this.#pivot)
  }
  anchorRect(){return new Rect2(zero,this.size)}
  [guiHit](point:Vector2){return this.anchorRect().has_point(point)}
  get_rect(){return rectFrom(this.localMatrix(),this.size)}
  get_global_rect(){return rectFrom(this.globalMatrix(),this.size)}
  clipSize(){return this.clip_contents?this.size:null}
}

function focusNeighbor(root:Node|null,viewport:GuiViewport,owner:Control|null,event:InputEventKey){
  const actions=event.actionMap?.matches(event.physical_keycode,event.keycode,0,event.modifiers,true,true)
  if(!actions||!root)return null
  const back=actions.has('ui_focus_prev')
  if(back||actions.has('ui_focus_next'))return tabFocus(root,viewport,owner,back)
  if(!owner)return null
  const side=actions.has('ui_down')?3:actions.has('ui_right')?2:actions.has('ui_left')?0:actions.has('ui_up')?1:-1
  return side<0?null:directionalFocus(viewport,owner,side)
}
function focusable(item:Control,viewport:GuiViewport,explicit=false){
  const mode=item.get_focus_mode_with_override()
  return (mode===2||explicit&&mode===1)&&item.is_visible_in_tree()&&nodeViewport(item)===viewport
}
function tabFocus(root:Node|null,viewport:GuiViewport,owner:Control|null,back:boolean):Control|null{
  if(!root)return null
  const path=owner&&(back?owner.focus_previous:owner.focus_next)
  if(path){
    const next=owner!.get_node_or_null(path)
    if(!(next instanceof Control))return null
    if(focusable(next,viewport,true))return next
  }
  // Navigation is scoped to a contiguous Control subtree. Do not tab into
  // controls belonging to a nested viewport, hidden branch or top-level panel.
  const order:Control[]=[]
  function visit(node:Node){
    if(node instanceof Control){
      if(!node.is_visible_in_tree()||nodeViewport(node)!==viewport)return
      if(node===owner||node.get_focus_mode_with_override()===2)order.push(node)
    }
    for(const child of childrenOf(node)){
      if(node instanceof Control&&(!(child instanceof Control)||child.top_level))continue
      visit(child)
    }
  }
  let scope:Node=owner??root
  while(scope instanceof Control&&!scope.top_level){
    const parent=scope.get_parent()
    if(!(parent instanceof Control))break
    scope=parent
  }
  visit(scope)
  const i=owner?order.indexOf(owner):back?0:-1
  const next=order[(i+(back?-1:1)+order.length)%order.length]
  return next?.get_focus_mode_with_override()===2?next:null
}

// Score the closest forward contact on each edge. The score is the forward
// projection divided by squared distance. Coincident borders score 1.
function focusScore(point:Vector2,dx:number,dy:number,candidate:Control){
  const m=candidate.globalMatrix(),s=candidate.size
  const corners=[zero,new Vector2(s.x,0),s,new Vector2(0,s.y)].map(p=>transformPoint(m,p))
  let best=0
  for(let i=0;i<4;i++){
    const a=corners[i],b=corners[(i+1)%4]
    const ex=b.x-a.x,ey=b.y-a.y,len=Math.hypot(ex,ey)
    if(!len)continue
    const rx=dx-ey/len,ry=dy+ex/len,det=ex*ry-ey*rx
    if(Math.abs(det)<1e-8)continue
    const t=Math.max(0,Math.min(1,((point.x-a.x)*ry-(point.y-a.y)*rx)/det))
    const x=a.x+ex*t-point.x,y=a.y+ey*t-point.y,d=x*x+y*y
    best=Math.max(best,d<1e-10?1:(x*dx+y*dy)/d)
  }
  return best
}
function directionalFocus(viewport:GuiViewport,origin:Control,side:number):Control|null{
  let owner=origin
  const seen=new Set<Control>()
  while(owner.get_focus_neighbor(side)){
    if(seen.has(owner))return null
    seen.add(owner)
    const target=owner.get_node_or_null(owner.get_focus_neighbor(side))
    if(!(target instanceof Control)||nodeViewport(target)!==viewport)return null
    if(focusable(target,viewport,true))return target
    owner=target
  }
  const dx=side===0?-1:side===2?1:0,dy=side===1?-1:side===3?1:0
  const size=owner.size,mat=owner.globalMatrix()
  const point=transformPoint(mat,new Vector2((1+dx)*size.x/2,(1+dy)*size.y/2))
  const center=transformPoint(mat,size.times(.5))
  const ancestors=new Set<Node>()
  let scope=owner
  while(!scope.top_level){
    const parent=scope.get_parent()
    if(!(parent instanceof Control))break
    ancestors.add(parent)
    scope=parent
  }
  let score=0,deviation=Infinity,result:Control|null=null
  function visit(node:Node,clip?:Rect2){
    if(node instanceof Control){
      if(!node.is_visible_in_tree()||nodeViewport(node)!==viewport||node!==scope&&node.top_level)return
      const rect=node.get_global_rect()
      if(clip&&(clip.position.x>=rect.end.x||rect.position.x>=clip.end.x||
        clip.position.y>=rect.end.y||rect.position.y>=clip.end.y))return
      if(node!==owner&&node.get_focus_mode_with_override()===2&&!(ancestors.has(node)&&node[isContainer])){
        const candidate=focusScore(point,dx,dy,node)
        const dist=Math.abs(dx*(rect.position.y+rect.size.y/2-center.y)-dy*(rect.position.x+rect.size.x/2-center.x))
        if(candidate>score||candidate>0&&candidate===score&&dist<deviation){
          score=candidate;result=node;deviation=dist
        }
      }
      if(node.clip_contents&&!(node as Control&{follow_focus?:boolean}).follow_focus)clip=rect
    }
    for(const child of node.get_children())visit(child,clip)
  }
  visit(scope)
  return result
}

class RouterCore {
  protected accepted=false
  constructor(protected readonly tree:SceneTree,protected readonly viewport:GuiViewport){}
  accept(){this.accepted=true}
}

// Use compile-time class selection so a touch-only game retains neither
// keyboard focus traversal nor the hover chains. A runtime boolean inside
// handleKey cannot remove the rest of that class from the generated bundle.
class KeyboardRouter extends RouterCore {
  owner:Control|null=null
  private hidden=false
  owns(control:Control,visibleOnly:boolean){return this.owner===control&&(!visibleOnly||!this.hidden)}
  release(candidate?:object){
    const old=this.owner
    if(!old||candidate&&candidate!==old)return
    this.owner=null
    old[guiFocusLost]?.()
    old.focus_exited.emit()
  }
  grab(control:Control,hide:boolean){
    if(this.owner===control){this.hidden=hide;return}
    this.release()
    // An exit listener may claim another focus owner or remove the target.
    if(this.owner||!control.is_visible_in_tree()||nodeViewport(control)!==this.viewport)return
    this.owner=control
    this.hidden=hide
    control[guiFocusGained]?.()
    if(this.owner!==control)return
    this.viewport.guiFocusChanged?.(control)
    if(typeof GDMINI_UI_SCROLL==='undefined'||GDMINI_UI_SCROLL)
      for(let n=control.get_parent();this.owner===control&&n;n=n.get_parent())
        if(n instanceof Control)n[guiDescendantFocused]?.(control)
    if(this.owner===control)control.focus_entered.emit()
  }
  handleKey(event:InputEventKey){
    this.tree[flushLayoutSort]()
    if((typeof GDMINI_UI_OPTION==='undefined'||GDMINI_UI_OPTION)&&this.viewport.guiPopup?.key?.(event))return true
    const target=this.owner,saved=this.accepted
    this.accepted=false
    try{
      // Keys are delivered solely to the focus owner. A mouse STOP filter
      // does not consume a key and no ancestor receives a second GUI call.
      if(target&&!target.is_visible_in_tree())this.release(target)
      else if(target?.can_process()){
        const done=()=>this.accepted||this.viewport.is_input_handled()
        target.gui_input.emit(event)
        if(!done()&&target.is_inside_tree())target._gui_input(event)
        if(!done()&&target.is_inside_tree())target[guiKey]?.(event)
        if(done())return true
      }
      if(!event.pressed)return false
      const next=focusNeighbor(this.tree.root,this.viewport,this.owner,event)
      if(next){next.grab_focus();return true}
      return false
    }finally{this.accepted=saved}
  }
}
const KeyboardBase=(typeof GDMINI_GUI_FOCUS==='undefined'||GDMINI_GUI_FOCUS?KeyboardRouter:RouterCore) as typeof KeyboardRouter

class HoverRouter extends KeyboardBase {
  private hover:Control[]=[]
  forgetHover(control:Control){
    if(control[guiHovered]){
      this.hover=this.hover.filter(n=>n!==control)
      control[guiHovered]=false
      control.mouse_exited.emit()
      if(typeof GDMINI_CONTROL_CURSOR==='undefined'||GDMINI_CONTROL_CURSOR)updateCursor(this.tree,this.viewport,this.hover[0])
    }
  }
  hoverTarget(target:Control|null){
    const next:Control[]=[]
    for(let n:Node|null=target;n instanceof CanvasItem;n=n.get_parent()){
      if(n instanceof Control&&n.get_mouse_filter_with_override()!==2){
        next.push(n)
        if(n.get_mouse_filter_with_override()===0)break
      }
    }
    const previous=this.hover
    this.hover=next
    for(const n of previous)if(!next.includes(n)&&n[guiHovered]){
      n[guiHovered]=false
      n.mouse_exited.emit()
    }
    for(let i=next.length-1;i>=0;i--){
      const n=next[i]
      if(!n[guiHovered]&&n.is_inside_tree()&&nodeViewport(n)===this.viewport){
        n[guiHovered]=true
        n.mouse_entered.emit()
      }
    }
    if(typeof GDMINI_CONTROL_CURSOR==='undefined'||GDMINI_CONTROL_CURSOR)updateCursor(this.tree,this.viewport,this.hover[0])
  }
}
const PointerBase=(typeof GDMINI_MOUSE_INPUT==='undefined'||GDMINI_MOUSE_INPUT?HoverRouter:KeyboardBase) as typeof HoverRouter

function transformRelative([a,b,c,d]:Affine,v:Vector2){
  return new Vector2(a*v.x+c*v.y,b*v.x+d*v.y)
}

// GUI picking follows reverse tree order within each canvas. Draw z only affects
// painting. Touch focus is retained by index until release, cancellation or exit.
class GuiRouter extends PointerBase {
  count=0
  #focus=new Map<number,Control>()
  forget(control:Control){
    if(typeof GDMINI_GUI_FOCUS==='undefined'||GDMINI_GUI_FOCUS)this.release(control)
    for(const [id,node] of this.#focus)if(node===control)this.#focus.delete(id)
    if(typeof GDMINI_MOUSE_INPUT==='undefined'||GDMINI_MOUSE_INPUT)this.forgetHover(control)
  }
  #find(point:Vector2){
    const root=this.tree.root
    const viewport=this.viewport
    if(!root||!viewport.rect.has_point(point))return null
    let match:Control|null=null,level=-Infinity
    function visit(node:Node,layer:number,clipped:boolean){
      if(!((node as Node&{[guiDescendants]?:number})[guiDescendants]))return
      const canvas=layerOf(node)
      if(canvas)layer=canvas.layer
      // Ordinary world sprites cannot be GUI targets. Only calculate
      // geometry at controls, preserving inherited clipping across Node2D.
      if(!(node instanceof CanvasItem))clipped=false
      if(node instanceof Control&&nodeViewport(node)===viewport&&!clipped){
        const matrix=node.screenMatrix()
        if(!node.is_visible_in_tree()||!determinant(matrix))clipped=true
        else{
          const localPoint=transformPoint(inverse(matrix),point)
          if(node.get_mouse_filter_with_override()!==2&&layer>=level&&node[guiHit](localPoint)){level=layer;match=node}
          if(node.clip_contents&&!node.anchorRect().has_point(localPoint))clipped=true
        }
      }
      for(const next of childrenOf(node))visit(next,layer,clipped)
    }
    visit(root,0,false)
    return match as Control|null
  }
  handleGesture(event:InputEventGesture){
    if(typeof GDMINI_GESTURE_INPUT!=='undefined'&&!GDMINI_GESTURE_INPUT)return false
    this.tree[flushLayoutSort]()
    const target=this.#find(event.position)
    if(!target?.can_process())return false
    const saved=this.accepted
    this.accepted=false
    let local=event.withPosition(transformPoint(inverse(target.screenMatrix()),event.position))
    try{
      // Gesture hit testing honors IGNORE, but STOP alone does not consume
      // gestures. No touch capture, focus, hover or mouse button emulation.
      for(let n:Node|null=target;n instanceof CanvasItem;n=n.get_parent()){
        if(n instanceof Control&&n.get_mouse_filter_with_override()!==2){
          n.gui_input.emit(local)
          if(!n.is_inside_tree()||this.accepted||this.viewport.is_input_handled())return true
          n._gui_input(local)
          if(!n.is_inside_tree()||this.accepted||this.viewport.is_input_handled())return true
        }
        if(n.top_level)break
        local=local.withPosition(transformPoint(n.localMatrix(),local.position))
      }
      return false
    }finally{this.accepted=saved}
  }
  handle(event:PointerEvent2D){
    // The paired touch still has its own capture and GUI callbacks. Only
    // native button activation needs to ignore the duplicate input.
    this.tree[flushLayoutSort]()
    const id=event.index
    if((typeof GDMINI_UI_OPTION==='undefined'||GDMINI_UI_OPTION)&&this.viewport.guiPopup?.input(event))return true
    const mouse=mouseInput&&id===-1
    let motion=mouseInput&&'relative' in event
    const hit=mouse||event.pressed&&!motion?this.#find(event.position):null
    if((typeof GDMINI_MOUSE_INPUT==='undefined'||GDMINI_MOUSE_INPUT)&&mouse)this.hoverTarget(hit)
    const key=mouse&&'button_index' in event?-event.button_index:id
    const captured=motion&&mouse?
      this.#focus.get(-1)??this.#focus.get(-2)??this.#focus.get(-3)??this.#focus.get(-8)??this.#focus.get(-9):
      this.#focus.get(id)
    const target=motion?captured??hit:event.pressed?hit:this.#focus.get(key)
    if(!motion)this.#focus.delete(key)
    if(!target||!target.is_inside_tree()||nodeViewport(target)!==this.viewport)return false
    if((typeof GDMINI_UI_SCROLL==='undefined'||GDMINI_UI_SCROLL)&&id>=0&&
       !('emulatesMouse' in event&&event.emulatesMouse)){
      for(let n:Node|null=target;n instanceof CanvasItem;n=n?.get_parent()??null){
        if(!(n instanceof Control)||!n[guiScrollTouch])continue
        const matrix=n.screenMatrix()
        if(!determinant(matrix))break
        const local=inverse(matrix)
        const pos=transformPoint(local,event.position)
        const touch=typeof event.withPosition==='function'?
          event.withPosition(pos,'relative' in event?{relative:transformRelative(local,event.relative)}:undefined):
          new InputEventScreenTouch(pos,id,event.pressed,event.canceled)
        if(n[guiScrollTouch](touch,target)){
          if(!motion||target===n)return true
          // Transfer this finger to the scrolling parent. The previous
          // child still needs a cancelled release to disarm a button.
          this.#focus.set(id,n)
          event=new InputEventScreenTouch(event.position,id,false,true)
          motion=false
        }
        break
      }
    }
    if((typeof GDMINI_GUI_FOCUS==='undefined'||GDMINI_GUI_FOCUS)&&mouse&&!motion&&event.pressed&&'button_index' in event&&event.button_index===1){
      for(let n:Node|null=target;n instanceof CanvasItem;n=n.get_parent()){
        if(!(n instanceof Control)||n.get_mouse_filter_with_override()===2)continue
        const mode=n.get_focus_mode_with_override()
        if(mode===1||mode===2){n.grab_focus(true);break}
        if(n.get_mouse_filter_with_override()===0)break
      }
      if(!target.is_inside_tree()||nodeViewport(target)!==this.viewport)return true
    }
    const transform=target.screenMatrix()
    if(!determinant(transform))return false
    const local=inverse(transform)
    let point=transformPoint(local,event.position)
    let relative=motion&&'relative' in event?transformRelative(local,event.relative):undefined
    if(!motion&&event.pressed)this.#focus.set(key,target)
    const saved=this.accepted
    this.accepted=false
    try{
      for(let n:Node|null=target;n instanceof CanvasItem;n=n.get_parent()){
        if(n instanceof Control&&n.get_mouse_filter_with_override()!==2){
          // P5 embedders may submit the original structural touch record.
          const e=typeof event.withPosition==='function'?event.withPosition(point,relative?{relative}:undefined):
            new InputEventScreenTouch(point,id,event.pressed,event.canceled)
          n.gui_input.emit(e)
          if(!n.is_inside_tree()||this.accepted)return true
          n._gui_input(e)
          if(!n.is_inside_tree()||this.accepted)return true
          n.nativeGuiInput(e)
          const wheel='button_index' in event&&event.button_index>=4&&event.button_index<=7
          if(!n.is_inside_tree()||this.accepted||n.get_mouse_filter_with_override()===0&&!(wheel&&n.mouse_force_pass_scroll_events))return true
        }
        const matrix=n.localMatrix()
        point=transformPoint(matrix,point)
        if(relative)relative=transformRelative(matrix,relative)
      }
      return false
    }finally{this.accepted=saved}
  }
}

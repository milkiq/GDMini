import {CanvasItem,computeLocalMatrixSymbol,dynamicTransform,invalidateLocalTransform,layerOf,localVisibilityHook} from './canvas.js'
import {Color,Rect2,Vector2} from './value.js'
import {Signal} from './object.js'
import {childOrderChanged,childrenOf,entered,flushLayoutSort,leaving,nodeGroups,nodeViewport,queueLayoutSort,reparentPose,canvasViewport,viewportInput,type Node,type SceneTree} from './tree.js'
import {determinant,local,inverse,transformPoint} from './affine.js'
import {InputEventScreenTouch,type InputEventKey,type PointerEvent2D,type Affine} from './ports.js'

export {childOrderChanged,childrenOf,entered,flushLayoutSort,leaving,queueLayoutSort,canvasViewport,viewportInput,Signal}
const zero=new Vector2()
const unitScale=new Vector2(1,1)
export const guiHit=Symbol('guiHit')
export const guiKey=/* @__PURE__ */Symbol('guiKey')
export const guiFocusLost=/* @__PURE__ */Symbol('guiFocusLost')
export const invalidateMinSize=Symbol('invalidateMinSize')
export const offsetChanged=Symbol('offsetChanged')
export const isContainer=Symbol('isContainer')
export const containerQueueSort=Symbol('containerQueueSort')
export const fitChildRect=Symbol('fitChildRect')
const guiDescendants=Symbol('guiDescendants')
declare const GDMINI_MOUSE_INPUT:boolean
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
function axis(start:number,end:number,minimum:number,grow:number){
  const len=Math.max(end-start,minimum)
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
  get focus_mode(){return this.#mode}
  set focus_mode(mode:number){
    if(![0,1,2,3].includes(mode))throw RangeError('Invalid focus mode')
    this.#mode=mode
    if(mode===0||mode===3)this.release_focus()
  }
  set_focus_mode(mode:number){this.focus_mode=mode}
  get_focus_mode(){return this.focus_mode}
  grab_focus(hide=false){
    if((this.#mode===1||this.#mode===2)&&this.is_visible_in_tree())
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
const ControlBase=(typeof GDMINI_MOUSE_INPUT==='undefined'||GDMINI_MOUSE_INPUT?HoverControl:FocusBase) as typeof HoverControl
declare const GDMINI_UI_COLORS:boolean
abstract class ThemeControl extends ControlBase {
  #themeField(name:string){
    if(!['font_color','font_outline_color','font_shadow_color','font_pressed_color','font_disabled_color','font_hover_color','default_color'].includes(name))
      throw RangeError('Unsupported color override '+name)
    return name==='default_color'?'font_color':name
  }
  add_theme_color_override(name:string,value:Color){
    if(!(value instanceof Color))throw TypeError('Expected a Color override')
    // Replace the style to invalidate any cached layout. Never mutate another
    // scene instance sharing the same baked style or font.
    const self=this as unknown as {gdmini_ui?:Record<string,unknown>}
    self.gdmini_ui={...self.gdmini_ui,[this.#themeField(name)]:[value.r,value.g,value.b,value.a]}
  }
  add_theme_font_size_override(name:string,font_size:number){
    if(!Number.isFinite(font_size)||font_size<=0)throw RangeError('Expected a positive font size override')
    const self=this as unknown as {gdmini_ui?:Record<string,unknown>}
    const key=name==='normal_font_size'?'font_size':name
    self.gdmini_ui={...self.gdmini_ui,[key]:Math.trunc(font_size)}
  }
  add_theme_constant_override(name:string,constant:number){
    if(!Number.isFinite(constant))throw RangeError('Expected a finite constant override')
    const self=this as unknown as {gdmini_ui?:Record<string,unknown>}
    const key=name==='line_separation'?'line_spacing':name
    self.gdmini_ui={...self.gdmini_ui,[key]:Math.trunc(constant)}
  }
  has_theme_color_override(name:string){
    const self=this as unknown as {gdmini_ui?:Record<string,unknown>}
    return Object.prototype.hasOwnProperty.call(self.gdmini_ui??{},this.#themeField(name))
  }
  remove_theme_color_override(name:string){
    const self=this as unknown as {gdmini_ui?:Record<string,unknown>}
    const style={...self.gdmini_ui}
    Reflect.deleteProperty(style,this.#themeField(name))
    self.gdmini_ui=style
  }
}
const ThemeBase=(typeof GDMINI_UI_COLORS==='undefined'||GDMINI_UI_COLORS?ThemeControl:ControlBase) as typeof ThemeControl

declare const GDMINI_GUI_ROUTER:boolean
abstract class RoutedControl extends ThemeBase {
  readonly gui_input=new Signal<[PointerEvent2D|InputEventKey]>(this)
  _gui_input(_event:PointerEvent2D|InputEventKey):void{}
  declare [guiKey]?:(event:InputEventKey)=>void
  declare [guiFocusLost]?:()=>void
  nativeGuiInput(_event:PointerEvent2D):void{}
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
      if(typeof GDMINI_GUI_FOCUS==='undefined'||GDMINI_GUI_FOCUS){
        viewport.guiOwner=undefined;viewport.guiRelease=undefined;viewport.guiKey=undefined
      }
      routers.delete(viewport)
    }
  }
}
const RoutedBase=(typeof GDMINI_GUI_ROUTER==='undefined'||GDMINI_GUI_ROUTER?RoutedControl:ThemeBase) as typeof RoutedControl

export class Control extends RoutedBase {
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
    if(typeof GDMINI_GUI_ROUTER==='undefined'||GDMINI_GUI_ROUTER)super.connectGui()
    this.#minValid=false
    const parent=this.get_parent()
    this.#managed=!!(parent instanceof Control&&parent[isContainer])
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
  #markAnchoredDirty(){
    this.#anchoredDirty=true
    this[invalidateLocalTransform]()
  }
  #setAnchor(side:number,value:number){
    if(!Number.isFinite(value))throw RangeError('Invalid control anchor')
    const opposite=(side+2)%4
    this.#anchors[side]=value
    if(side<2?value>this.#anchors[opposite]:value<this.#anchors[opposite])
      this.#anchors[opposite]=value
    this.#markAnchoredDirty()
  }
  get anchor_left(){return this.#anchors[0]}
  set anchor_left(v:number){this.#setAnchor(0,v)}
  get anchor_top(){return this.#anchors[1]}
  set anchor_top(v:number){this.#setAnchor(1,v)}
  get anchor_right(){return this.#anchors[2]}
  set anchor_right(v:number){this.#setAnchor(2,v)}
  get anchor_bottom(){return this.#anchors[3]}
  set anchor_bottom(v:number){this.#setAnchor(3,v)}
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
    this.#minValid=false
    if(!this.#managed)this.#markAnchoredDirty()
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
    const size=v<9?this.size:this.get_combined_minimum_size()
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
  #parentSize():Vector2{
    if(!this.is_inside_tree())return zero
    const parent=this.get_parent()
    if(parent instanceof Control)return parent.size
    if(parent instanceof CanvasItem)return parent.anchorRect().size
    return this.get_viewport_rect().size
  }
  #applyCachedRect(x:number,y:number,w:number,h:number){
    const posChanged=x!==this.#posCache.x||y!==this.#posCache.y
    const sizeChanged=w!==this.#sizeCache.x||h!==this.#sizeCache.y
    if(posChanged){
      this.#posCache=new Vector2(x,y)
      this[invalidateLocalTransform]()
    }
    if(sizeChanged){
      this.#sizeCache=new Vector2(w,h)
      if(this[isContainer])this[containerQueueSort]?.()
      else{
        const children=childrenOf(this)
        for(let i=0;i<children.length;i++){
          const c=children[i]
          if(c instanceof Control&&!c.#managed)c.#markAnchoredDirty()
        }
      }
    }
  }
  [fitChildRect](x:number,y:number,w:number,h:number){
    this.#applyCachedRect(x,y,w,h)
  }
  #syncRect(){
    if(this.#managed)return
    const s=this.#parentSize()
    if(!this.#anchoredDirty&&s.x===this.#parentW&&s.y===this.#parentH)return
    const min=this.get_combined_minimum_size()
    this.#anchoredDirty=false
    this.#parentW=s.x
    this.#parentH=s.y
    const [x,w]=axis(s.x*this.#anchors[0]+this.#offsetL,s.x*this.#anchors[2]+this.#offsetR,min.x,this.#growH)
    const [y,h]=axis(s.y*this.#anchors[1]+this.#offsetT,s.y*this.#anchors[3]+this.#offsetB,min.y,this.#growV)
    this.#applyCachedRect(x,y,w,h)
  }
  #offsets(pos:Vector2,size:Vector2){
    const s=this.#parentSize()
    this.offset_left=pos.x-s.x*this.anchor_left
    this.offset_top=pos.y-s.y*this.anchor_top
    this.offset_right=pos.x+size.x-s.x*this.anchor_right
    this.offset_bottom=pos.y+size.y-s.y*this.anchor_bottom
  }
  get size():Vector2{this.#syncRect();return this.#sizeCache}
  set size(v:Vector2){
    const min=this.get_combined_minimum_size()
    const clamped=new Vector2(Math.max(min.x,v.x),Math.max(min.y,v.y))
    const pos=this.position
    this.#offsets(pos,clamped)
    if(this.#managed)this.#applyCachedRect(pos.x,pos.y,clamped.x,clamped.y)
  }
  get position():Vector2{this.#syncRect();return this.#posCache}
  set position(v:Vector2){
    const sz=this.size
    this.#offsets(v,sz)
    if(this.#managed)this.#applyCachedRect(v.x,v.y,sz.x,sz.y)
  }
  get global_position():Vector2{return transformPoint(this.globalMatrix(),zero)}
  [reparentPose](){
    if(!nodeGroups)return
    const position=this.global_position
    return ()=>{this.global_position=position}
  }
  set global_position(v:Vector2){
    const parent=this.get_parent()
    const point=parent instanceof CanvasItem?transformPoint(inverse(parent.globalMatrix()),v):v
    this.position=point.minus(transformPoint(local(zero,this.#rot,this.#scale,this.#pivot),zero))
  }
  [computeLocalMatrixSymbol](){return local(this.position,this.#rot,this.#scale,this.#pivot)}
  anchorRect(){return new Rect2(zero,this.size)}
  [guiHit](point:Vector2){return this.anchorRect().has_point(point)}
  get_rect(){return rectFrom(this.localMatrix(),this.size)}
  get_global_rect(){return rectFrom(this.globalMatrix(),this.size)}
  clipSize(){return this.clip_contents?this.size:null}
}

function focusNeighbor(root:Node|null,viewport:GuiViewport,owner:Control|null,event:InputEventKey){
  const actions=event.actionMap?.matches(event.physical_keycode,event.keycode,0,event.modifiers,true,true)
  if(!actions||!root)return null
  const back=actions.has('ui_focus_prev'),tab=back||actions.has('ui_focus_next')
  const valid=(item:Node|null):item is Control=>item instanceof Control&&item.focus_mode===2&&
    item.is_visible_in_tree()&&nodeViewport(item)===viewport
  const path=owner&&(actions.has('ui_down')?owner.focus_neighbor_bottom:
    actions.has('ui_right')?owner.focus_neighbor_right:actions.has('ui_left')?owner.focus_neighbor_left:
    actions.has('ui_up')?owner.focus_neighbor_top:back?owner.focus_previous:tab?owner.focus_next:'')
  if(path){
    const node=owner!.get_node_or_null(path)
    if(valid(node))return node
  }
  if(!tab)return null
  // Navigation is scoped to a contiguous Control subtree. Do not tab into
  // controls belonging to a nested viewport, hidden branch or top-level panel.
  const order:Control[]=[]
  function visit(node:Node){
    if(node instanceof Control){
      if(!node.is_visible_in_tree()||nodeViewport(node)!==viewport)return
      if(node===owner||node.focus_mode===2)order.push(node)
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
  return next?.focus_mode===2?next:null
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
    this.viewport.guiFocusChanged?.(control)
    if(this.owner===control)control.focus_entered.emit()
  }
  handleKey(event:InputEventKey){
    this.tree[flushLayoutSort]()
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
    }
  }
  hoverTarget(target:Control|null){
    const next:Control[]=[]
    for(let n:Node|null=target;n instanceof CanvasItem;n=n.get_parent()){
      if(n instanceof Control&&n.mouse_filter!==2){
        next.push(n)
        if(n.mouse_filter===0)break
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
          if(node.mouse_filter!==2&&layer>=level&&node[guiHit](localPoint)){level=layer;match=node}
          if(node.clip_contents&&!node.anchorRect().has_point(localPoint))clipped=true
        }
      }
      for(const next of childrenOf(node))visit(next,layer,clipped)
    }
    visit(root,0,false)
    return match as Control|null
  }
  handle(event:PointerEvent2D){
    // The paired touch still has its own capture and GUI callbacks. Only
    // native button activation needs to ignore the duplicate input.
    this.tree[flushLayoutSort]()
    const id=event.index
    const mouse=mouseInput&&id===-1
    const motion=mouseInput&&'relative' in event
    const hit=mouse||event.pressed&&!motion?this.#find(event.position):null
    if((typeof GDMINI_MOUSE_INPUT==='undefined'||GDMINI_MOUSE_INPUT)&&mouse)this.hoverTarget(hit)
    const key=mouse&&'button_index' in event?-event.button_index:id
    const target=motion?this.#focus.get(id)??hit:event.pressed?hit:this.#focus.get(key)
    if(!motion)this.#focus.delete(key)
    if(!target||!target.is_inside_tree()||nodeViewport(target)!==this.viewport)return false
    if((typeof GDMINI_GUI_FOCUS==='undefined'||GDMINI_GUI_FOCUS)&&mouse&&!motion&&event.pressed&&'button_index' in event&&event.button_index===1){
      for(let n:Node|null=target;n instanceof CanvasItem;n=n.get_parent()){
        if(!(n instanceof Control)||n.mouse_filter===2)continue
        if(n.focus_mode===1||n.focus_mode===2){n.grab_focus(true);break}
        if(n.mouse_filter===0)break
      }
      if(!target.is_inside_tree()||nodeViewport(target)!==this.viewport)return true
    }
    const transform=target.screenMatrix()
    if(!determinant(transform))return false
    const local=inverse(transform)
    let point=transformPoint(local,event.position)
    let relative=motion?transformRelative(local,event.relative):undefined
    if(!motion&&event.pressed)this.#focus.set(key,target)
    const saved=this.accepted
    this.accepted=false
    try{
      for(let n:Node|null=target;n instanceof CanvasItem;n=n.get_parent()){
        if(n instanceof Control&&n.mouse_filter!==2){
          // P5 embedders may submit the original structural touch record.
          const e=typeof event.withPosition==='function'?event.withPosition(point,relative?{relative}:undefined):
            new InputEventScreenTouch(point,id,event.pressed,event.canceled)
          n.gui_input.emit(e)
          if(!n.is_inside_tree()||this.accepted)return true
          n._gui_input(e)
          if(!n.is_inside_tree()||this.accepted)return true
          n.nativeGuiInput(e)
          if(!n.is_inside_tree()||this.accepted||n.mouse_filter===0)return true
        }
        const matrix=n.localMatrix()
        point=transformPoint(matrix,point)
        if(relative)relative=transformRelative(matrix,relative)
      }
      return false
    }finally{this.accepted=saved}
  }
}

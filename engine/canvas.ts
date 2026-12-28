import {Vector2,Rect2,Color} from './value.js'
import {sceneWorld2D} from './world.js'
declare const GDMINI_WORLD_2D:boolean
import {Node,childrenOf,entered,leaving,nodeGroups,nodeViewport,reparentPose,interpolation,samplePose,visibilityMounted,canvasTransforms,canvasViewport} from './tree.js'
import {Signal} from './object.js'
import {CanvasItemMaterial} from './material.js'
import {ShaderMaterial} from './shader.js'
import {compose,compose32,realPose,identity,inverse,local,transformPoint,Transform2D,interpolateAffine,moveLocal,angleToPoint} from './affine.js'
import type {Affine,DrawCommand,InputEvent} from './ports.js'
import {canvasAccess,canvasMaskAccess} from './accessors.js'
declare const GDMINI_CANVAS_ACCESS:boolean
declare const GDMINI_CANVAS_MASK:boolean
import {paintMethods,textMethods,paragraphMethods,styleMethods} from './custom-draw.js'
import {smoothRectangle} from './custom-geometry.js'
import {shapeMethods} from './custom-shapes.js'
import {recording,replayDraw,setDrawTransform,sliceMethods,type DrawBuffer,type DrawTarget} from './custom-replay.js'
export {Font,FontFile,fontStringSize} from './custom-text.js'
export {textureSize} from './custom-draw.js'

export const layerInfo=Symbol('layerInfo')
export type LayerInfo={matrix:Affine;visible:boolean;layer:number}
export function layerOf(n:Node|null,drawSize?:Vector2){
  if(n&&layerInfo in n)return (n as Node & {[layerInfo]:(drawSize?:Vector2)=>LayerInfo})[layerInfo](drawSize)
  return null
}

const white=new Color(1,1,1,1)
// Drop these bindings with their feature for projects that do not use them.
declare const GDMINI_MATERIALS:boolean
declare const GDMINI_SHADERS:boolean
type CanvasMaterial=CanvasItemMaterial|ShaderMaterial
abstract class MaterialOwner extends Node {
  #material:CanvasMaterial|null=null
  get material(){return this.#material}
  set material(value:CanvasMaterial|null){
    if(value!==null&&!(value instanceof CanvasItemMaterial)&&
      !((typeof GDMINI_SHADERS==='undefined'||GDMINI_SHADERS)&&value instanceof ShaderMaterial))
      throw TypeError('Expected CanvasItemMaterial or a supported ShaderMaterial')
    this.#material=value
  }
  use_parent_material=false
  get_material(){return this.material}
  set_material(value:CanvasMaterial|null){this.material=value}
  get_use_parent_material(){return this.use_parent_material}
  set_use_parent_material(value:boolean){this.use_parent_material=value}
}
const MaterialBase=(typeof GDMINI_MATERIALS==='undefined'||GDMINI_MATERIALS
  ?MaterialOwner:Node) as typeof MaterialOwner
declare const GDMINI_TRANSFORM_2D:boolean
const useTransforms=typeof GDMINI_TRANSFORM_2D==='undefined'||GDMINI_TRANSFORM_2D
declare const GDMINI_CANVAS_NOTIFICATIONS:boolean
declare const GDMINI_CANVAS_RECT:boolean
declare const GDMINI_CANVAS_REPEAT:boolean
const globalRead=/* @__PURE__ */Symbol('globalRead')
export const transformRevision=Symbol('transformRevision')
export const invalidateLocalTransform=Symbol('invalidateLocalTransform')
export const invalidateGlobalTransform=Symbol('invalidateGlobalTransform')
export const dynamicTransform=Symbol('dynamicTransform')
export const syncSubtreeVisibility=Symbol('syncSubtreeVisibility')
export const localVisibilityHook=Symbol('localVisibilityHook')
export const computeLocalMatrixSymbol=Symbol('computeLocalMatrix')
const composeGlobal=Symbol('composeGlobal')
abstract class TransformCanvas extends MaterialBase {
  #topLevel=false
  get top_level(){return this.#topLevel}
  set top_level(enabled:boolean){
    if(this.#topLevel===enabled)return
    this.#topLevel=enabled
    ;(this as unknown as CanvasItem)[invalidateLocalTransform]()
  }
  set_as_top_level(enabled:boolean){this.top_level=enabled}
  is_set_as_top_level(){return this.top_level}
  abstract localMatrix():Affine
  abstract globalMatrix():Affine
  abstract canvasMatrix():Affine
  abstract screenMatrix():Affine
  get_transform(){return Transform2D.fromAffine(this.localMatrix())}
  get_global_transform(){return Transform2D.fromAffine(this.globalMatrix())}
  get_canvas_transform(){return Transform2D.fromAffine(this.canvasMatrix())}
  get_global_transform_with_canvas(){return Transform2D.fromAffine(this.screenMatrix())}
  get_viewport_transform(){
    if(!this.is_inside_tree())return new Transform2D()
    return Transform2D.fromAffine(compose(nodeViewport(this)?.display?.matrix??identity,this.canvasMatrix()))
  }
  get_screen_transform(){
    if(!this.is_inside_tree())return new Transform2D()
    return Transform2D.fromAffine(compose(nodeViewport(this)?.display?.matrix??identity,this.screenMatrix()))
  }
  make_input_local(event:InputEvent){
    return this.is_inside_tree()?event.xformed_by(this.get_global_transform_with_canvas().affine_inverse()):event
  }
}
const AffineBase=(typeof GDMINI_TRANSFORM_2D==='undefined'||GDMINI_TRANSFORM_2D?TransformCanvas:MaterialBase) as typeof TransformCanvas
const previous=Symbol('previousLocal')
abstract class InterpolatedCanvas extends AffineBase {
  [previous]?:Affine
  [samplePose](phase:'tick'|'reset'|'pause'){
    if(phase!=='pause')this[previous]=this.localMatrix()
  }
}
declare const GDMINI_INTERPOLATION:boolean
const CanvasBase=(typeof GDMINI_INTERPOLATION==='undefined'||GDMINI_INTERPOLATION?InterpolatedCanvas:AffineBase) as typeof InterpolatedCanvas
declare const GDMINI_Y_SORT:boolean
abstract class YSortableCanvas extends CanvasBase {
  y_sort_enabled=false
  is_y_sort_enabled(){return this.y_sort_enabled}
  set_y_sort_enabled(enabled:boolean){this.y_sort_enabled=enabled}
}
const SortBase=(typeof GDMINI_Y_SORT==='undefined'||GDMINI_Y_SORT?YSortableCanvas:CanvasBase) as typeof YSortableCanvas
declare const GDMINI_MASKS:boolean
abstract class ClippedCanvas extends SortBase {
  #clip:0|1|2=0
  get clip_children():0|1|2{return this.#clip}
  set clip_children(value:number){
    if(value!==0&&value!==1&&value!==2)throw RangeError('Unsupported clip_children mode')
    this.#clip=value
  }
  get_clip_children_mode(){return this.clip_children}
  set_clip_children_mode(mode:number){this.clip_children=mode}
}
const ClipBase=(typeof GDMINI_MASKS==='undefined'||GDMINI_MASKS?ClippedCanvas:SortBase) as typeof ClippedCanvas
export function topLevel(item:CanvasItem){return useTransforms&&item.top_level}
export function renderMatrix(n:CanvasItem):Affine{
  const now=n.localMatrix()
  if(!interpolation||!n.is_physics_interpolated_and_enabled())return now
  const before=n[previous]
  if(!before||before===now||(before[0]===now[0]&&before[1]===now[1]&&before[2]===now[2]&&before[3]===now[3]&&before[4]===now[4]&&before[5]===now[5]))return now
  return interpolateAffine(before,now,n.get_tree().interpolationFraction,true)
}
declare const GDMINI_VISIBILITY:boolean
declare const GDMINI_GUI_FOCUS:boolean
const watchVisibility=typeof GDMINI_VISIBILITY==='undefined'||GDMINI_VISIBILITY
const watchFocus=typeof GDMINI_GUI_FOCUS==='undefined'||GDMINI_GUI_FOCUS
export const parentVisibility=Symbol('parentVisibility')
abstract class PlainVisibility extends ClipBase {
  #shown=true
  declare [localVisibilityHook]?:()=>void
  declare [syncSubtreeVisibility]:(parentVisible:boolean)=>void
  get visible(){return this.#shown}
  set visible(v:boolean){
    if(v===this.#shown)return
    this.#shown=v
    this[localVisibilityHook]?.()
    if(this.is_inside_tree()){
      const p=this.get_parent()
      const pv=p instanceof CanvasItem?p.is_visible_in_tree():layerOf(p)?.visible??true
      if(pv)this[syncSubtreeVisibility](true)
    }
  }
}
declare abstract class VisibilityProfile extends ClipBase {
  visible:boolean
  readonly visibility_changed:Signal
  readonly hidden:Signal
  [localVisibilityHook]?():void
  [syncSubtreeVisibility](parentVisible:boolean):void
  [parentVisibility](visible:boolean):void
  [visibilityMounted]():void
}
function makeVisibilityBase():typeof VisibilityProfile{
  abstract class VisibilityOwner extends ClipBase {
    readonly visibility_changed=new Signal(this)
    readonly hidden=new Signal(this)
    declare [localVisibilityHook]?:()=>void
    declare [syncSubtreeVisibility]:(parentVisible:boolean)=>void
    #shown=true
    get visible(){return this.#shown}
    set visible(v:boolean){
      if(v===this.#shown)return
      this.#shown=v
      this[localVisibilityHook]?.()
      const p=this.get_parent()
      if(!this.is_inside_tree()||!(p instanceof CanvasItem?p.is_visible_in_tree():layerOf(p)?.visible??true)){
        if(watchVisibility)this.visibility_changed.emit()
        return
      }
      this[syncSubtreeVisibility](true)
      this.#notify(v)
    }
    #notify(visible:boolean){
      if(watchVisibility)this.visibility_changed.emit()
      if(!visible){
        if(watchFocus)nodeViewport(this)?.guiRelease?.(this)
        if(watchVisibility)this.hidden.emit()
      }
      for(const child of childrenOf(this))if(child instanceof CanvasItem)child[parentVisibility](visible)
    }
    [parentVisibility](value:boolean){if(this.#shown)this.#notify(value)}
    [visibilityMounted](){
      if((this as unknown as CanvasItem).is_visible_in_tree())this.visibility_changed.emit()
    }
  }
  return VisibilityOwner
}
const VisibilityBase=((typeof GDMINI_VISIBILITY==='undefined'||GDMINI_VISIBILITY)||
  (typeof GDMINI_GUI_FOCUS==='undefined'||GDMINI_GUI_FOCUS)?makeVisibilityBase():PlainVisibility) as typeof VisibilityProfile
declare const GDMINI_CUSTOM_DRAW:boolean
declare const GDMINI_CUSTOM_SLICES:boolean
declare const GDMINI_CUSTOM_SHAPES:boolean
declare const GDMINI_CUSTOM_STYLEBOX:boolean
declare const GDMINI_CUSTOM_PARAGRAPHS:boolean
declare const GDMINI_LINES:boolean
declare const GDMINI_FONTS:boolean
export const customCommands=Symbol('customCommands')
type DrawingProfile=DrawTarget & typeof paintMethods & typeof textMethods & typeof paragraphMethods &
  typeof sliceMethods & typeof shapeMethods & typeof styleMethods & {
  readonly draw:Signal
  _draw():void
  queue_redraw():void
  draw_set_transform(position:Vector2,rotation?:number,scale?:Vector2):void
  draw_set_transform_matrix(xform:Transform2D):void
  draw_rect(rect:Rect2,color:Color,filled?:boolean,width?:number,antialiased?:boolean):void
  [customCommands](transform:Affine,commands:DrawCommand[],time:number,display?:Affine):void
}
type DrawingConstructor=abstract new()=>VisibilityProfile&DrawingProfile
// Keep computed method keys and private storage inside the feature factory.
// Even their initialization must disappear from games with no drawing scripts.
function makeDrawingBase():DrawingConstructor{
  abstract class RecordedCanvas extends VisibilityBase {
    readonly draw=new Signal(this)
    #pending=false
    #drawing?:DrawBuffer
    #cache?:DrawBuffer
    constructor(){
      super()
      // The optional drawing profile requires visible-on-mount events.
      this.visibility_changed.connect(()=>this.queue_redraw())
    }
    _draw():void{}
    queue_redraw(){
      if(this.#pending||!this.is_inside_tree())return
      this.#pending=true
      this.get_tree().defer(()=>{
        try{
          this.#cache=undefined
          if(!(this as unknown as CanvasItem).is_visible_in_tree())return
          this.#drawing=this.#cache={transform:identity,commands:[]}
          if(typeof GDMINI_CANVAS_REPEAT==='undefined'||GDMINI_CANVAS_REPEAT)
            this.#drawing.repeat=repeatInTree(this as unknown as CanvasItem)
          if((typeof GDMINI_CANVAS_NOTIFICATIONS==='undefined'||GDMINI_CANVAS_NOTIFICATIONS)&&'_notification' in this)this.notification(30)
          this.draw.emit()
          this._draw()
        }finally{this.#drawing=undefined;this.#pending=false}
      })
    }
    [recording](){
      if(!this.#drawing)throw Error('Only a draw notification can record canvas commands')
      return this.#drawing
    }
    draw_set_transform(position:Vector2,rotation=0,scale=new Vector2(1,1)){
      setDrawTransform(this[recording](),realPose(position,rotation,scale,0))
    }
    draw_set_transform_matrix(xform:Transform2D){
      setDrawTransform(this[recording](),xform.affine)
    }
    draw_rect(rect:Rect2,color:Color,filled=true,width=-1,antialiased=false){
      const buffer=this[recording]()
      const {commands,transform}=buffer
      const x=Math.min(rect.position.x,rect.position.x+rect.size.x)
      const y=Math.min(rect.position.y,rect.position.y+rect.size.y)
      const w=Math.abs(rect.size.x),h=Math.abs(rect.size.y)
      if(antialiased){
        if(typeof GDMINI_LINES==='undefined'||GDMINI_LINES)return smoothRectangle(buffer,x,y,w,h,color,filled,width)
        throw Error('Antialiased draw_rect requires custom painting')
      }
      const add=(x:number,y:number,width:number,height:number)=>{
        if(width>0&&height>0)commands.push({kind:'rect',transform:compose(transform,[1,0,0,1,x,y]),
          size:new Vector2(width,height),color})
      }
      if(filled){add(x,y,w,h);return}
      const stroke=width<0?1:width,half=stroke/2
      if(stroke>=w||stroke>=h){add(x-half,y-half,w+stroke,h+stroke);return}
      add(x-half,y-half,w+stroke,stroke)
      add(x-half,y+h-half,w+stroke,stroke)
      add(x-half,y+half,stroke,h-stroke)
      add(x+w-half,y+half,stroke,h-stroke)
    }
    [customCommands](transform:Affine,commands:DrawCommand[],time:number,display?:Affine){
      if(this.#cache)replayDraw(this.#cache,transform,commands,time,display)
    }
  }
  if(typeof GDMINI_LINES==='undefined'||GDMINI_LINES)Object.assign(RecordedCanvas.prototype,paintMethods)
  if(typeof GDMINI_CUSTOM_SLICES==='undefined'||GDMINI_CUSTOM_SLICES)Object.assign(RecordedCanvas.prototype,sliceMethods)
  if(typeof GDMINI_CUSTOM_SHAPES==='undefined'||GDMINI_CUSTOM_SHAPES)Object.assign(RecordedCanvas.prototype,shapeMethods)
  if(typeof GDMINI_CUSTOM_STYLEBOX==='undefined'||GDMINI_CUSTOM_STYLEBOX)Object.assign(RecordedCanvas.prototype,styleMethods)
  if(typeof GDMINI_FONTS==='undefined'||GDMINI_FONTS)Object.assign(RecordedCanvas.prototype,textMethods)
  if(typeof GDMINI_CUSTOM_PARAGRAPHS==='undefined'||GDMINI_CUSTOM_PARAGRAPHS)Object.assign(RecordedCanvas.prototype,paragraphMethods)
  return RecordedCanvas as unknown as DrawingConstructor
}
const DrawingBase=(typeof GDMINI_CUSTOM_DRAW==='undefined'||GDMINI_CUSTOM_DRAW?makeDrawingBase():VisibilityBase) as DrawingConstructor
abstract class NotifyingCanvas extends DrawingBase {
  #local=false
  #global=false
  set_notify_local_transform(enable:boolean){this.#local=enable}
  is_local_transform_notification_enabled(){return this.#local}
  set_notify_transform(enable:boolean){
    if(this.#global===enable)return
    this.#global=enable
    // Re-arm an already dirty item when observation begins in the tree.
    if(enable&&this.is_inside_tree())this.globalMatrix()
  }
  is_transform_notification_enabled(){return this.#global}
  force_update_transform(){
    if(!this.is_inside_tree())return
    const view=nodeViewport(this)
    if(this.#global&&Object.is(view?.camera,this))view?.flushTransforms()
    if(this.get_tree()[canvasTransforms]?.delete(this))this.notification(2000)
  }
}
const NotifyBase=(typeof GDMINI_CANVAS_NOTIFICATIONS==='undefined'||GDMINI_CANVAS_NOTIFICATIONS?
  NotifyingCanvas:DrawingBase) as typeof NotifyingCanvas
abstract class RectCanvas extends NotifyBase {
  readonly item_rect_changed=new Signal(this)
}
const RectBase=(typeof GDMINI_CANVAS_RECT==='undefined'||GDMINI_CANVAS_RECT?RectCanvas:NotifyBase) as typeof RectCanvas

function redrawRepeat(item:Node){
  if(item instanceof CanvasItem)item.queue_redraw()
  for(const child of childrenOf(item)){
    const inherits=child instanceof CanvasItem?!child.texture_repeat:
      canvasViewport in child&&nodeViewport(child)?.defaultTextureRepeat===3
    if(inherits)
      redrawRepeat(child)
  }
}
abstract class RepeatingCanvas extends RectBase {
  #repeat=0
  get texture_repeat(){return this.#repeat}
  set texture_repeat(mode:number){
    if(!Number.isInteger(mode)||mode<0||mode>3)throw RangeError('Invalid CanvasItem texture repeat')
    if(mode===this.#repeat)return
    this.#repeat=mode
    if((typeof GDMINI_CUSTOM_DRAW==='undefined'||GDMINI_CUSTOM_DRAW)&&this.is_inside_tree())
      redrawRepeat(this)
  }
  get_texture_repeat(){return this.texture_repeat}
  set_texture_repeat(mode:number){this.texture_repeat=mode}
}
const RepeatBase=(typeof GDMINI_CANVAS_REPEAT==='undefined'||GDMINI_CANVAS_REPEAT?RepeatingCanvas:RectBase) as typeof RepeatingCanvas

// Queries made outside Renderer2D (hit testing or recording a source rect)
// need the same inheritance boundaries as the frame traversal.
function itemRepeat(item:CanvasItem):number{
  for(let n:Node|null=item;n instanceof CanvasItem;n=n.get_parent()){
    if(n.texture_repeat)return n.texture_repeat
    if(topLevel(n))break
  }
  return 0
}
// A viewport using PARENT_NODE only inherits from a direct CanvasItem or
// Viewport parent. A canvas whose own mode is still DEFAULT resolves to clamp.
export function parentRepeat(view:Node):number{
  const p=view.get_parent()
  if(p instanceof CanvasItem)return itemRepeat(p)||1
  if(!p||!(canvasViewport in p))return 1
  const mode=nodeViewport(p)?.defaultTextureRepeat??0
  return mode===3?parentRepeat(p):mode+1
}
export function repeatInTree(item:CanvasItem,viewport=true):number{
  if(typeof GDMINI_CANVAS_REPEAT!=='undefined'&&!GDMINI_CANVAS_REPEAT)return 0
  const own=itemRepeat(item)
  if(own||!viewport)return own
  const mode=nodeViewport(item)?.defaultTextureRepeat
  if(mode===3&&item.is_inside_tree())return parentRepeat(item.get_viewport()!)
  return mode===1||mode===2?mode+1:0
}

export function itemRectChanged(item:CanvasItem,sizeChanged=true){
  if((typeof GDMINI_CUSTOM_DRAW==='undefined'||GDMINI_CUSTOM_DRAW)&&sizeChanged)item.queue_redraw()
  if(typeof GDMINI_CANVAS_RECT==='undefined'||GDMINI_CANVAS_RECT)item.item_rect_changed.emit()
}
function queueTransform(item:CanvasItem){
  if('_notification' in item&&item.is_inside_tree())(item.get_tree()[canvasTransforms]??=new Set()).add(item)
}
// Native classes that need transform information opt in during construction.
export function observeTransform(item:CanvasItem,local=false){
  if(typeof GDMINI_CANVAS_NOTIFICATIONS==='undefined'||GDMINI_CANVAS_NOTIFICATIONS){
    if(local)item.set_notify_local_transform(true)
    else item.set_notify_transform(true)
  }
}

export abstract class CanvasItem extends RepeatBase {
  light_mask=1
  #layers=1
  get visibility_layer(){return this.#layers}
  set visibility_layer(value:number){this.#layers=value>>>0}
  move_to_front(){this.get_parent()?.move_child(this,-1)}
  get_canvas_layer_node(){
    if(this.is_inside_tree())for(let node=this.get_parent();node;node=node.get_parent()){
      if(layerInfo in node)return node
    }
    return null
  }
  get_light_mask(){return this.light_mask}
  set_light_mask(value:number){this.light_mask=value}
  get_world_2d(){
    return (typeof GDMINI_WORLD_2D==='undefined'||GDMINI_WORLD_2D)&&this.is_inside_tree()?
      sceneWorld2D(this.get_tree()):null
  }
  modulate=white
  self_modulate=white
  show_behind_parent=false
  z_as_relative=true
  #z=0
  #filter=0
  #treeVisible=false
  #localCache:Affine|null=null
  #globalCache:Affine|null=null
  // Dynamic anchors do not cache the affine, but reads still clear Godot's
  // global dirty bit. Flushing a notification by itself does not clear it.
  declare [globalRead]?:boolean
  #rev=1
  get [transformRevision](){return this.#rev}
  [dynamicTransform](){return false}
  [composeGlobal](parent:Affine,child:Affine):Affine{return compose(parent,child)}
  abstract [computeLocalMatrixSymbol]():Affine
  [invalidateLocalTransform](notify=true){
    this.#localCache=null
    this[invalidateGlobalTransform](notify)
    if((typeof GDMINI_CANVAS_NOTIFICATIONS==='undefined'||GDMINI_CANVAS_NOTIFICATIONS)&&notify&&this.is_local_transform_notification_enabled()&&
      this.is_inside_tree()&&'_notification' in this)this.notification(35)
  }
  [invalidateGlobalTransform](notify=true){
    this.#rev++
    if((typeof GDMINI_CANVAS_NOTIFICATIONS==='undefined'||GDMINI_CANVAS_NOTIFICATIONS)&&this[globalRead]){
      if(notify){
        this[globalRead]=false
        if(this.is_transform_notification_enabled())queueTransform(this)
      }
    }else if(this.#globalCache===null&&!this[dynamicTransform]())return
    this.#globalCache=null
    const children=childrenOf(this)
    for(let i=0;i<children.length;i++){
      const c=children[i]
      if(c instanceof CanvasItem&&!topLevel(c))c[invalidateGlobalTransform](notify)
    }
  }
  #clearSubtreeGlobal(){
    this.#rev++
    if(typeof GDMINI_CANVAS_NOTIFICATIONS==='undefined'||GDMINI_CANVAS_NOTIFICATIONS)this[globalRead]=false
    this.#globalCache=null
    const children=childrenOf(this)
    for(let i=0;i<children.length;i++){
      const c=children[i]
      if(c instanceof CanvasItem&&!topLevel(c))c.#clearSubtreeGlobal()
    }
  }
  [syncSubtreeVisibility](parentVisible:boolean){
    const next=this.is_inside_tree()&&this.visible&&parentVisible
    if(this.#treeVisible===next)return
    this.#treeVisible=next
    const children=childrenOf(this)
    for(let i=0;i<children.length;i++){
      const c=children[i]
      if(c instanceof CanvasItem)c[syncSubtreeVisibility](next)
    }
  }
  override [entered](){
    super[entered]()
    this.#clearSubtreeGlobal()
    const p=this.get_parent()
    const pv=p instanceof CanvasItem?p.#treeVisible:layerOf(p)?.visible??true
    this.#treeVisible=this.visible&&pv
    // Every CanvasItem receives one initial global notification, even when
    // subsequent transform observation is disabled.
    if(typeof GDMINI_CANVAS_NOTIFICATIONS==='undefined'||GDMINI_CANVAS_NOTIFICATIONS)queueTransform(this)
  }
  override [leaving](){
    if(typeof GDMINI_CANVAS_NOTIFICATIONS==='undefined'||GDMINI_CANVAS_NOTIFICATIONS)this.get_tree()[canvasTransforms]?.delete(this)
    this.#treeVisible=false
    this.#clearSubtreeGlobal()
    super[leaving]()
  }
  get z_index(){return this.#z}
  set z_index(z:number){
    if(!Number.isInteger(z)||z<-4096||z>4096)throw RangeError('CanvasItem z_index')
    this.#z=z
  }
  get texture_filter(){return this.#filter}
  set texture_filter(filter:number){
    if(![0,1,2].includes(filter))throw Error('Unsupported texture filter')
    this.#filter=filter
  }
  show(){this.visible=true}
  hide(){this.visible=false}
  is_visible_in_tree():boolean{return this.#treeVisible}
  localMatrix():Affine{
    if(this[dynamicTransform]())return this[computeLocalMatrixSymbol]()
    return this.#localCache??=this[computeLocalMatrixSymbol]()
  }
  globalMatrix():Affine{
    if(this.#globalCache)return this.#globalCache
    const loc=this.localMatrix()
    if(typeof GDMINI_CANVAS_NOTIFICATIONS==='undefined'||GDMINI_CANVAS_NOTIFICATIONS)this[globalRead]=true
    const parent=this.get_parent()
    if(!topLevel(this)&&parent instanceof CanvasItem){
      const pg=parent.globalMatrix()
      const res=this[composeGlobal](pg,loc)
      return !this[dynamicTransform]()&&parent.#globalCache!==null?(this.#globalCache=res):res
    }
    return !this[dynamicTransform]()?(this.#globalCache=loc):loc
  }
  canvasMatrix():Affine{
    const parent=this.get_parent()
    if(parent instanceof CanvasItem)return parent.canvasMatrix()
    for(let n=parent;n;n=n.get_parent()){
      const layer=layerOf(n)
      if(layer)return layer.matrix
    }
    return nodeViewport(this)?.canvasTransform??identity
  }
  screenMatrix():Affine{return compose(this.canvasMatrix(),this.globalMatrix())}
  make_canvas_position_local(p:Vector2){
    return this.is_inside_tree()?transformPoint(inverse(this.screenMatrix()),p):p
  }
  get_global_mouse_position():Vector2{
    if(!this.is_inside_tree())return new Vector2()
    const v=nodeViewport(this)
    return v?transformPoint(inverse(this.canvasMatrix()),v.mousePosition):new Vector2()
  }
  get_local_mouse_position():Vector2{
    if(!this.is_inside_tree())return new Vector2()
    const v=nodeViewport(this)
    return v?this.make_canvas_position_local(v.mousePosition):new Vector2()
  }
  get_viewport_rect(){
    if(!this.is_inside_tree())return new Rect2()
    const v=nodeViewport(this)
    if(!v)throw Error('No 2D viewport')
    return v.rect
  }
  anchorRect():Rect2{return new Rect2()}
  clipSize():Vector2|null{return null}
  drawCommands(_matrix:Affine,_commands:DrawCommand[],_time?:number):void{}
}

const zeroVec=new Vector2()
const unitVec=new Vector2(1,1)
const assignComponents=/* @__PURE__ */Symbol('assignComponents')
class BasicNode2D extends CanvasItem {
  #pos=zeroVec
  #rot=0
  #scale=unitVec
  get position(){return this.#pos}
  set position(v:Vector2){
    if(typeof GDMINI_CANVAS_NOTIFICATIONS!=='undefined'&&!GDMINI_CANVAS_NOTIFICATIONS&&
       (this.#pos===v||(this.#pos.x===v.x&&this.#pos.y===v.y)))return
    this.#pos=v
    this[invalidateLocalTransform]()
  }
  get rotation(){return this.#rot}
  set rotation(v:number){
    if(typeof GDMINI_CANVAS_NOTIFICATIONS!=='undefined'&&!GDMINI_CANVAS_NOTIFICATIONS&&this.#rot===v)return
    this.#rot=v
    this[invalidateLocalTransform]()
  }
  get scale(){return this.#scale}
  set scale(v:Vector2){
    if(typeof GDMINI_CANVAS_NOTIFICATIONS!=='undefined'&&!GDMINI_CANVAS_NOTIFICATIONS&&
       (this.#scale===v||(this.#scale.x===v.x&&this.#scale.y===v.y)))return
    this.#scale=v
    this[invalidateLocalTransform]()
  }
  get rotation_degrees(){return this.#rot*180/Math.PI}
  set rotation_degrees(angle:number){this.rotation=angle*Math.PI/180}
  [assignComponents](pos:Vector2,rotation:number,scale:Vector2){
    this.#pos=pos;this.#rot=rotation;this.#scale=scale
  }
  get global_position():Vector2{
    const m=this.globalMatrix()
    return new Vector2(m[4],m[5])
  }
  set global_position(value:Vector2){
    const p=this.get_parent()
    this.position=!topLevel(this)&&p instanceof CanvasItem?transformPoint(inverse(p.globalMatrix()),value):value
  }
  [computeLocalMatrixSymbol]():Affine{return local(this.#pos,this.#rot,this.#scale)}
  [reparentPose](parent:Node){
    if(!nodeGroups)return
    const world=this.globalMatrix()
    const [a,b,c,d,x,y]=parent instanceof CanvasItem?compose(inverse(parent.globalMatrix()),world):world
    const w=Math.hypot(a,b),h=Math.hypot(c,d)
    if(!w||!h||Math.abs(a*c+b*d)>1e-5*w*h)throw RangeError('Reparent would require a skewed or singular transform')
    return ()=>{
      this.position=new Vector2(x,y)
      this.rotation=Math.atan2(b,a)
      this.scale=new Vector2(w,Math.sign(a*d-b*c)*h)
    }
  }
  to_local(p:Vector2){return transformPoint(inverse(this.globalMatrix()),p)}
  to_global(p:Vector2){return transformPoint(this.globalMatrix(),p)}
  translate(offset:Vector2){this.position=this.position.plus(offset)}
  rotate(radians:number){this.rotation+=radians}
}
class TransformNode extends BasicNode2D {
  move_local_x(delta:number,scaled=false){this.position=moveLocal(this.transform,0,delta,scaled)}
  move_local_y(delta:number,scaled=false){this.position=moveLocal(this.transform,1,delta,scaled)}
  global_translate(offset:Vector2){this.global_position=this.global_position.plus(offset)}
  apply_scale(ratio:Vector2){this.scale=new Vector2(this.scale.x*ratio.x,this.scale.y*ratio.y)}
  get_angle_to(point:Vector2){return angleToPoint(this.global_transform,this.scale,point)}
  look_at(point:Vector2){this.rotate(this.get_angle_to(point))}
  get_relative_transform_to_parent(parent:Node):Transform2D{
    if(parent===this)return new Transform2D()
    const p=this.get_parent()
    if(!(p instanceof Node2D))return new Transform2D()
    return p===parent?this.transform:p.get_relative_transform_to_parent(parent).times(this.transform)
  }
  #skew=0
  get skew(){return this.#skew}
  set skew(v:number){
    if(typeof GDMINI_CANVAS_NOTIFICATIONS!=='undefined'&&!GDMINI_CANVAS_NOTIFICATIONS&&this.#skew===v)return
    this.#skew=v
    this.#source=undefined
    this[invalidateLocalTransform]()
  }
  // Preserve a matrix assigned by set_transform() until a component is
  // edited. Rebuilding it from the decomposed values on each read would
  // introduce a second round of drift during multiple slides in one tick.
  #source?:{origin:Vector2;angle:number;skew:number;scale:Vector2;affine:Affine}
  override [composeGlobal](parent:Affine,child:Affine):Affine{return compose32(parent,child)}
  override [computeLocalMatrixSymbol]():Affine{
    const raw=this.#source
    if(raw&&this.position===raw.origin&&this.rotation===raw.angle&&this.scale===raw.scale&&this.#skew===raw.skew)
      return raw.affine
    this.#source=undefined
    return realPose(this.position,this.rotation,this.scale,this.#skew)
  }
  get transform(){return this.get_transform()}
  set transform(value:Transform2D){
    // A matrix write is one update. Callbacks must see the final basis and
    // origin together, even when several decomposed components differ.
    this[assignComponents](value.origin,value.get_rotation(),value.get_scale())
    this.#skew=value.get_skew()
    this.#source={origin:this.position,angle:this.rotation,skew:this.#skew,scale:this.scale,affine:value.affine}
    this[invalidateLocalTransform]()
  }
  get global_transform(){return this.get_global_transform()}
  set global_transform(value:Transform2D){this.transform=this.#toLocal(value)}
  #toLocal(value:Transform2D){
    const parent=this.get_parent()
    return !this.top_level&&parent instanceof CanvasItem?parent.get_global_transform().affine_inverse().times(value):value
  }
  get global_rotation(){return this.global_transform.get_rotation()}
  set global_rotation(value:number){
    this.rotation=!this.top_level&&this.get_parent() instanceof CanvasItem?
      this.#toLocal(new Transform2D(value,new Vector2())).get_rotation():value
  }
  get global_rotation_degrees(){return this.global_rotation*180/Math.PI}
  set global_rotation_degrees(value:number){this.global_rotation=value*Math.PI/180}
  get global_scale(){return this.global_transform.get_scale()}
  set global_scale(value:Vector2){
    const current=this.global_transform
    this.scale=this.#toLocal(new Transform2D(current.get_rotation(),value,current.get_skew(),current.origin)).get_scale()
  }
  get global_skew(){return this.global_transform.get_skew()}
  set global_skew(value:number){
    const current=this.global_transform
    this.skew=this.#toLocal(new Transform2D(current.get_rotation(),current.get_scale(),value,current.origin)).get_skew()
  }
  set_global_transform(v:Transform2D){this.global_transform=v}
  set_transform(v:Transform2D){this.transform=v}
  get_global_position(){return this.global_position}
  set_global_position(v:Vector2){this.global_position=v}
  get_global_rotation(){return this.global_rotation}
  set_global_rotation(v:number){this.global_rotation=v}
  get_global_rotation_degrees(){return this.global_rotation_degrees}
  set_global_rotation_degrees(v:number){this.global_rotation_degrees=v}
  get_global_scale(){return this.global_scale}
  set_global_scale(v:Vector2){this.global_scale=v}
  get_global_skew(){return this.global_skew}
  set_global_skew(v:number){this.global_skew=v}
  get_skew(){return this.skew}
  set_skew(v:number){this.skew=v}
  get_position(){return this.position}
  set_position(v:Vector2){this.position=v}
  get_rotation(){return this.rotation}
  set_rotation(v:number){this.rotation=v}
  get_rotation_degrees(){return this.rotation_degrees}
  set_rotation_degrees(v:number){this.rotation_degrees=v}
  get_scale(){return this.scale}
  set_scale(v:Vector2){this.scale=v}
  [reparentPose](parent:Node){
    if(!nodeGroups)return
    const world=this.global_transform
    return ()=>{this.global_transform=world}
  }
}
const SpatialBase=(typeof GDMINI_TRANSFORM_2D==='undefined'||GDMINI_TRANSFORM_2D?TransformNode:BasicNode2D) as typeof TransformNode
if(typeof GDMINI_CANVAS_ACCESS==='undefined'||GDMINI_CANVAS_ACCESS)canvasAccess(CanvasItem)
if(typeof GDMINI_CANVAS_MASK==='undefined'||GDMINI_CANVAS_MASK)canvasMaskAccess(CanvasItem,'visibility_layer')

export class Node2D extends SpatialBase {}

// Render targets are keyed per instance, including when two instances of
// the same scene are visible together or when nodes move between parents.
let nextGroup=0
export class CanvasGroup extends Node2D {
  readonly groupAsset='gdmini:group/'+(++nextGroup)
  clear_margin=10
  fit_margin=10
  use_mipmaps=false
}
// Godot draws the marker cross only in the editor.
export class Marker2D extends Node2D {
  gizmo_extents=10
  get_gizmo_extents(){return this.gizmo_extents}
  set_gizmo_extents(value:number){this.gizmo_extents=value}
}

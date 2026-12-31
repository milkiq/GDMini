import {Color,Vector2,Rect2} from '../value.js'
import {accessors,canvasAccess,canvasMaskAccess} from '../accessors.js'
import {readSpatialCanvas,spatialNotifying,spatialPoseChanged,type SpatialNotifications} from './remote-events.js'
declare const GDMINI_SPATIAL_REMOTE_2D:boolean
declare const GDMINI_CANVAS_ACCESS:boolean
declare const GDMINI_CANVAS_MASK:boolean
import {Node,childrenOf,entered,reparentPose} from '../tree.js'
import {Signal} from '../object.js'
import {Transform2D,local,compose,transformPoint,inverse,identity,bounds,moveLocal,angleToPoint,realPose,compose32} from '../affine.js'
import type {Affine,InputEventGesture,PointerEvent2D} from '../ports.js'
import type {Style,Theme} from './resources.js'
import {SpatialNode,SpatialWindow} from './nodes.js'
import type {World} from './contracts.js'
import {rad} from './math.js'

const white=new Color(1,1,1)
const unit=new Vector2(1,1)
const zero=new Vector2()
const presets=[
  [0,0,0,0],[1,0,1,0],[0,1,0,1],[1,1,1,1],[0,.5,0,.5],[.5,0,.5,0],
  [1,.5,1,.5],[.5,1,.5,1],[.5,.5,.5,.5],[0,0,0,1],[0,0,1,0],
  [1,0,1,1],[0,1,1,1],[.5,0,.5,1],[0,.5,1,.5],[0,0,1,1]]
const boxes=new Set(['HBoxContainer','VBoxContainer','PanelContainer','CenterContainer','GridContainer'])
const max=(a:Vector2,b:Vector2)=>new Vector2(Math.max(a.x,b.x),Math.max(a.y,b.y))
export type DrawOp={name:string,args:any[]}
export function canvasPoseParent(node:Node):Node|null{
  const p=node.get_parent()
  return p instanceof CanvasNode&&p.$kind!=='CanvasLayer'?p:null
}
class PlainCanvasPose extends SpatialNode {
  top_level=false
  scale=unit
  rotation=0
  skew=0
}
// Keep primitive fields on the common spatial UI path. Only mixed projects
// that observe canvas poses need setters or the assigned matrix cache.
interface CanvasPose extends SpatialNotifications {
  scale:Vector2
  rotation:number
  skew:number
  $assignedPose?:Transform2D
  $publishPose(v?:Transform2D):void
}
const CanvasPoseBase=(typeof GDMINI_SPATIAL_REMOTE_2D==='undefined'||GDMINI_SPATIAL_REMOTE_2D?
  /* @__PURE__ */(()=>class ObservedCanvasPose extends spatialNotifying(SpatialNode,35,canvasPoseParent){
    #scale=unit
    #rotation=0
    #skew=0
    declare $assignedPose?:Transform2D
    get scale(){return this.#scale}
    set scale(v:Vector2){this.#scale=v;this.$publishPose()}
    get rotation(){return this.#rotation}
    set rotation(v:number){this.#rotation=v;this.$publishPose()}
    get skew(){return this.#skew}
    set skew(v:number){this.#skew=v;this.$publishPose()}
    $publishPose(v?:Transform2D){
      if(v){
        this.#rotation=v.get_rotation()
        this.#scale=v.get_scale()
        this.#skew=v.get_skew()
      }
      this.$assignedPose=this.$control?undefined:v
      spatialPoseChanged(this,35)
    }
  })():PlainCanvasPose
) as typeof SpatialNode & (new(...args:any[])=>CanvasPose)
export class CanvasNode extends CanvasPoseBase {
  readonly resized=new Signal(this)
  readonly draw=new Signal(this)
  readonly gui_input=new Signal<[PointerEvent2D|InputEventGesture]>(this)
  readonly $ops:DrawOp[]=[]
  readonly $styles:Record<string,Style>=Object.create(null)
  readonly $colors:Record<string,Color>=Object.create(null)
  readonly $constants:Record<string,number>=Object.create(null)
  $dirty=true
  $last=zero
  $pressed=false
  $control:boolean
  layer=1
  mouse_filter=0
  mouse_behavior_recursive=0
  z_index=0
  z_as_relative=true
  show_behind_parent=false
  texture_filter=0
  #layers=1
  get visibility_layer(){return this.#layers}
  set visibility_layer(value:number){this.#layers=value>>>0}
  move_to_front(){this.get_parent()?.move_child(this,-1)}
  get_canvas_layer_node(){
    if(this.is_inside_tree())for(let p=this.get_parent();p&&!(p instanceof SpatialWindow);p=p.get_parent()){
      if(p instanceof SpatialNode&&p.$kind==='CanvasLayer')return p
    }
    return null
  }
  get_canvas_transform(){return Transform2D.fromAffine(this.$world.viewport.canvasTransform)}
  get_global_transform_with_canvas(){return this.get_canvas_transform().times(this.get_global_transform())}
  get_viewport_transform(){
    const view=this.get_viewport()
    if(!view)return new Transform2D()
    const final=view===this.$world.tree.root?this.$world.viewport.display?.matrix:undefined
    return Transform2D.fromAffine(final??identity).times(this.get_canvas_transform())
  }
  get_screen_transform(){return this.is_inside_tree()?this.get_viewport_transform().times(this.get_global_transform()):new Transform2D()}
  pivot_offset=zero
  pivot_offset_ratio=zero
  offset_transform_enabled=false
  offset_transform_position=zero
  offset_transform_pivot_ratio=zero
  offset_transform_scale=unit
  offset_transform_rotation=0
  offset=zero
  custom_minimum_size=zero
  grow_horizontal=1
  grow_vertical=1
  $measured=zero
  size_flags_horizontal=1
  size_flags_vertical=1
  size_flags_stretch_ratio=1
  anchor_left=0
  anchor_top=0
  anchor_right=0
  anchor_bottom=0
  offset_left=0
  offset_top=0
  offset_right=0
  offset_bottom=0
  modulate=white
  self_modulate=white
  color=white
  centered=true
  get texture(){return this.$texture??null}
  set texture(value:any){this.$texture=value}
  material:any=null
  region_rect=new Rect2()
  clip_contents=false
  disabled=false
  theme:Theme|null=null
  text=''
  horizontal_alignment=0
  vertical_alignment=0
  alignment=0
  columns=1
  constructor(world:World,kind:string){
    super(world,kind)
    this.$control=kind==='Control'||world.project.lineage[kind]?.includes('Control')
    if(!this.$control||kind==='Label')this.mouse_filter=2
    else if((boxes.has(kind)&&kind!=='PanelContainer')||kind==='TextureRect'||kind==='SubViewportContainer')
      this.mouse_filter=1
    if(kind==='Label')this.size_flags_vertical=4
    if(kind==='ProgressBar')this.size_flags_vertical=0
    if(kind==='Button'||kind==='TextureButton'){
      this.pressed=new Signal(this);this.button_down=new Signal(this);this.button_up=new Signal(this)
      this.alignment=1;this.horizontal_alignment=1;this.vertical_alignment=1
    }
  }
  [entered](){
    if(typeof GDMINI_SPATIAL_REMOTE_2D==='undefined'||GDMINI_SPATIAL_REMOTE_2D)super[entered]()
    this.$dirty=true
  }
  get_parent_control():CanvasNode|null{
    const p=this.get_parent()
    return p instanceof CanvasNode&&p.$control?p:null
  }
  get $parentSize():Vector2{
    const p=this.get_parent()
    if(p instanceof CanvasNode&&p.$control)return p.size
    for(let v=p;v;v=v.get_parent())if(v instanceof SpatialWindow)return v.size
    return this.is_inside_tree()?this.$world.viewport.size:zero
  }
  get size():Vector2{
    const a=this.anchor_right-this.anchor_left,b=this.anchor_bottom-this.anchor_top
    const parent=a||b?this.$parentSize:zero
    return max(max(this.custom_minimum_size,this.$measured),new Vector2(this.offset_right-this.offset_left+a*parent.x,
      this.offset_bottom-this.offset_top+b*parent.y))
  }
  set size(v:Vector2){
    const a=this.anchor_right-this.anchor_left,b=this.anchor_bottom-this.anchor_top,p=a||b?this.$parentSize:zero
    this.offset_right=this.offset_left+v.x-a*p.x
    this.offset_bottom=this.offset_top+v.y-b*p.y
  }
  get position():Vector2{
    const p=this.anchor_left||this.anchor_top||this.anchor_right||this.anchor_bottom?this.$parentSize:zero
    let x=this.offset_left+this.anchor_left*p.x,y=this.offset_top+this.anchor_top*p.y
    if(this.grow_horizontal!==1||this.grow_vertical!==1){
      const size=this.size
      x-=(size.x+x-this.offset_right-this.anchor_right*p.x)*(this.grow_horizontal===0?1:this.grow_horizontal===2?.5:0)
      y-=(size.y+y-this.offset_bottom-this.anchor_bottom*p.y)*(this.grow_vertical===0?1:this.grow_vertical===2?.5:0)
    }
    return new Vector2(x,y)
  }
  private $setOrigin(v:Vector2){
    const old=this.position
    this.offset_left+=v.x-old.x;this.offset_top+=v.y-old.y
    this.offset_right+=v.x-old.x;this.offset_bottom+=v.y-old.y
  }
  set position(v:Vector2){
    this.$setOrigin(v)
    if(typeof GDMINI_SPATIAL_REMOTE_2D==='undefined'||GDMINI_SPATIAL_REMOTE_2D)this.$publishPose()
  }
  get rotation_degrees(){return this.rotation/rad}
  set rotation_degrees(v:number){this.rotation=v*rad}
  get global_transform(){return this.get_global_transform()}
  set global_transform(t:Transform2D){this.transform=Transform2D.fromAffine(this.$parentMatrix()).affine_inverse().times(t)}
  to_global(point:Vector2){return this.global_transform.times(point)}
  to_local(point:Vector2){return this.global_transform.affine_inverse().times(point)}
  rotate(delta:number){this.rotation=Math.fround(this.rotation+Math.fround(delta))}
  translate(offset:Vector2){this.position=this.position.plus(offset)}
  move_local_x(delta:number,scaled=false){this.position=moveLocal(this.transform,0,delta,scaled)}
  move_local_y(delta:number,scaled=false){this.position=moveLocal(this.transform,1,delta,scaled)}
  global_translate(offset:Vector2){this.global_position=this.global_position.plus(offset)}
  apply_scale(ratio:Vector2){this.scale=new Vector2(this.scale.x*ratio.x,this.scale.y*ratio.y)}
  get_angle_to(point:Vector2){return angleToPoint(this.global_transform,this.scale,point)}
  look_at(point:Vector2){this.rotate(this.get_angle_to(point))}
  get_relative_transform_to_parent(parent:Node):Transform2D{
    if(parent===this)return new Transform2D()
    const p=this.get_parent()
    if(!(p instanceof CanvasNode))return new Transform2D()
    return p===parent?this.transform:p.get_relative_transform_to_parent(parent).times(this.transform)
  }
  get global_position(){return this.get_global_transform().origin}
  set global_position(v:Vector2){this.position=transformPoint(inverse(this.$parentMatrix()),v)}
  get transform(){return this.get_transform()}
  set transform(v:Transform2D){
    this.$setOrigin(v.origin)
    if(typeof GDMINI_SPATIAL_REMOTE_2D==='undefined'||GDMINI_SPATIAL_REMOTE_2D)this.$publishPose(v)
    else{this.rotation=v.get_rotation();this.scale=v.get_scale();this.skew=v.get_skew()}
  }
  $parentMatrix():Affine{
    const p=this.get_parent()
    return !this.top_level&&p instanceof CanvasNode&&p.$kind!=='CanvasLayer'?p.get_global_transform().affine:identity
  }
  $local():Affine{
    if((typeof GDMINI_SPATIAL_REMOTE_2D==='undefined'||GDMINI_SPATIAL_REMOTE_2D)&&this.$assignedPose)
      return this.$assignedPose.affine
    if(this.skew!==0)return realPose(this.position,this.rotation,this.scale,this.skew)
    const ratio=this.pivot_offset_ratio,sz=this.size
    const pivot=this.pivot_offset.plus(new Vector2(sz.x*ratio.x,sz.y*ratio.y))
    const base=local(this.position,this.rotation,this.scale,pivot)
    if(!this.offset_transform_enabled)return base
    const anchor=this.offset_transform_pivot_ratio
    return compose(base,local(this.offset_transform_position,this.offset_transform_rotation,this.offset_transform_scale,
      new Vector2(sz.x*anchor.x,sz.y*anchor.y)))
  }
  get_transform(){return Transform2D.fromAffine(this.$local())}
  get_global_transform():Transform2D{
    if(typeof GDMINI_SPATIAL_REMOTE_2D==='undefined'||GDMINI_SPATIAL_REMOTE_2D)readSpatialCanvas(this)
    return Transform2D.fromAffine(compose32(this.$parentMatrix(),this.$local()))
  }
  [reparentPose](){
    if((typeof GDMINI_SPATIAL_REMOTE_2D==='undefined'||GDMINI_SPATIAL_REMOTE_2D)&&!this.$control){
      const pose=this.global_transform
      return ()=>{this.global_transform=pose}
    }
    const origin=this.global_position
    return ()=>{this.global_position=origin}
  }
  get_global_rect(){
    const [x,y,w,h]=bounds(this.get_global_transform().affine,this.size)
    return new Rect2(new Vector2(x,y),new Vector2(w,h))
  }
  get_rect(){return new Rect2(this.position,this.size)}
  set_anchors_preset(preset:number,keepOffsets=false){
    const anchor=presets[preset]
    if(!anchor)throw RangeError('Unknown anchor preset '+preset)
    const pos=this.position,size=this.size
    ;[this.anchor_left,this.anchor_top,this.anchor_right,this.anchor_bottom]=anchor
    if(!keepOffsets){this.position=pos;this.size=size}
  }
  set_anchors_and_offsets_preset(preset:number,mode=0,margin=0){
    const old=this.size
    this.set_anchors_preset(preset)
    const min=this.$minimum(),w=(mode&1)?old.x:min.x,h=(mode&2)?old.y:min.y
    this.offset_left=this.anchor_left===.5?-w/2:this.anchor_left?-(w+margin):margin
    this.offset_top=this.anchor_top===.5?-h/2:this.anchor_top?-(h+margin):margin
    this.offset_right=this.anchor_right===this.anchor_left?this.offset_left+w:-margin
    this.offset_bottom=this.anchor_bottom===this.anchor_top?this.offset_top+h:-margin
  }
  set_texture(t:any){this.texture=t}
  set_position(p:Vector2){this.position=p}
  set_size(s:Vector2){this.size=s}
  set_scale(s:Vector2){this.scale=s}
  get_combined_minimum_size(){return this.$minimum()}
  reset_size(){this.size=this.$minimum()}
  queue_redraw(){this.$dirty=true}
  get_canvas_item(){return this}
  accept_event(){this.set_input_as_handled()}
  make_input_local(e:PointerEvent2D|InputEventGesture){return e.withPosition(this.$world.inputLocal(this,e.position))}
  add_theme_constant_override(k:string,v:number){this.$constants[k]=v}
  add_theme_color_override(k:string,v:Color){this.$colors[k]=v}
  add_theme_font_size_override(k:string,v:number){this.$constants[k]=v}
  add_theme_stylebox_override(k:string,v:Style){this.$styles[k]=v}
  get_theme_stylebox(k:string){return this.$styles[k]??this.$world.makeNative('StyleBoxEmpty')}
  $redraw(){
    if(!this.$dirty)return
    this.$dirty=false;this.$ops.length=0
    this._draw?.()
    this.draw.emit()
  }
  $children(){return childrenOf(this).filter((n):n is CanvasNode=>n instanceof CanvasNode&&n.$control&&n.visible)}
  $margins(){
    const style=this.$styles.panel
    return ['left','top','right','bottom'].map(k=>Math.max(0,style?.['content_margin_'+k]??0))
  }
  $minimum(measured=false):Vector2{
    let size=this.custom_minimum_size
    if(this.$kind==='Label'||this.$kind==='Button'){
      const fs=this.$constants.font_size??this.maximum_font_size??16, lines=this.$displayText(this.text).split('\n')
      const w=Math.max(0,...lines.map(t=>this.$world.host.measure?.(t,fs)??t.length*fs*.63))
      size=max(size,new Vector2(this.resize_font_to_fit||this.autowrap_mode||this.clip_text?0:w,fs*1.2*lines.length))
    }else if(this.$kind==='TextureRect'&&!this.expand_mode&&this.texture)size=max(size,this.texture.get_size())
    if(this.$kind==='SubViewportContainer'&&!this.stretch){
      for(const v of childrenOf(this))if(v instanceof SpatialWindow&&v.$kind==='SubViewport')size=max(size,v.size)
    }
    if(!boxes.has(this.$kind))return size
    const list=this.$children().map(n=>measured?n.$measured:n.$minimum()),gap=this.$constants.separation??4
    if(!list.length)return size
    const largest=list.reduce(max,zero)
    if(this.$kind==='HBoxContainer'||this.$kind==='VBoxContainer'){
      const x=this.$kind==='HBoxContainer'
      const total=list.reduce((n,s)=>n+(x?s.x:s.y),0)+gap*(list.length-1)
      return max(size,x?new Vector2(total,largest.y):new Vector2(largest.x,total))
    }
    if(this.$kind==='GridContainer')return max(size,new Vector2((largest.x+gap)*this.columns-gap,
      (largest.y+gap)*Math.ceil(list.length/this.columns)-gap))
    const [l,t,r,b]=this.$margins()
    return max(size,largest.plus(new Vector2(l+r,t+b)))
  }
  $layout(){
    if(!this.$control)return
    const size=this.size
    if(!this.$last.equals(size)){
      this.$last=size;this.$dirty=true;this.resized.emit()
    }
    if(this.$kind==='SubViewportContainer'&&this.stretch){
      for(const v of childrenOf(this))if(v instanceof SpatialWindow&&!v.size.equals(size))v.size=size
    }
    if(!boxes.has(this.$kind))return
    const list=this.$children(),sizes=list.map(n=>n.$measured)
    const gap=this.$constants.separation??4
    const horizontal=this.$kind==='HBoxContainer'
    const primary=horizontal?'x':'y',other=horizontal?'y':'x'
    const flags=(n:CanvasNode)=>horizontal?n.size_flags_horizontal:n.size_flags_vertical
    const extra=Math.max(0,size[primary]-sizes.reduce((n,s)=>n+s[primary],0)-gap*(list.length-1))
    const weight=list.reduce((n,c)=>n+(flags(c)&2?c.size_flags_stretch_ratio:0),0)
    let pos=weight?0:extra*this.alignment*.5
    const [l,t,r,b]=this.$margins()
    const biggest=sizes.reduce(max,zero)
    for(let i=0;i<list.length;i++){
      const node=list[i],min=sizes[i]
      let origin=zero,side=size
      if(this.$kind==='CenterContainer'){side=min;origin=size.minus(min).times(.5)}
      else if(this.$kind==='PanelContainer'){origin=new Vector2(l,t);side=size.minus(new Vector2(l+r,t+b))}
      else if(this.$kind==='GridContainer'){
        side=biggest
        origin=new Vector2((i%this.columns)*(side.x+(this.$constants.h_separation??gap)),
          Math.floor(i/this.columns)*(side.y+(this.$constants.v_separation??gap)))
      }else{
        const length=min[primary]+(weight&&(flags(node)&2)?extra*node.size_flags_stretch_ratio/weight:0)
        origin=horizontal?new Vector2(pos,0):new Vector2(0,pos)
        side=horizontal?new Vector2(length,size[other]):new Vector2(size[other],length)
        pos+=length+gap
      }
      const fit=(flag:number,amount:number)=>flag&1?0:flag&8?amount:flag&4?amount/2:0
      const x=node.size_flags_horizontal,y=node.size_flags_vertical
      node.position=origin.plus(new Vector2(fit(x,side.x-min.x),fit(y,side.y-min.y)))
      node.size=new Vector2(x&1?side.x:min.x,y&1?side.y:min.y)
    }
  }
}
function measure(root:Node){
  for(const child of childrenOf(root))measure(child)
  if(root instanceof CanvasNode&&root.$control)root.$measured=root.$minimum(true)
}
function arrange(root:Node){
  if(root instanceof CanvasNode)root.$layout()
  for(const child of childrenOf(root))arrange(child)
}
export function layout(root:Node){
  measure(root)
  arrange(root)
}
if(typeof GDMINI_CANVAS_ACCESS==='undefined'||GDMINI_CANVAS_ACCESS)canvasAccess(CanvasNode)
if(typeof GDMINI_SPATIAL_REMOTE_2D==='undefined'||GDMINI_SPATIAL_REMOTE_2D)
  accessors(CanvasNode,'position global_position transform global_transform rotation rotation_degrees scale skew top_level:is_set_as_top_level:set_as_top_level')
if(typeof GDMINI_CANVAS_MASK==='undefined'||GDMINI_CANVAS_MASK){
  canvasMaskAccess(CanvasNode,'visibility_layer')
  canvasMaskAccess(SpatialWindow,'canvas_cull_mask')
}

import {Control,childOrderChanged,childrenOf,containerQueueSort,entered,fitChildRect,flushLayoutSort,invalidateMinSize,isContainer,leaving,queueLayoutSort,canvasViewport,viewportInput,Signal} from './control.js'
import {Color,Rect2,Vector2,Vector2i} from './value.js'
import {compose} from './affine.js'
import {cropSprite,tileTexture} from './sprite-region.js'
import type {Affine,DrawCommand,PointerEvent2D,Services,Texture} from './ports.js'

import {drawBox,type FlatBox} from './ui-box.js'
export {drawBox,type FlatBox} from './ui-box.js'

type PanelBox=FlatBox&{
  slice?:readonly [number,number,number,number]
  region?:readonly [number,number,number,number]
  tint?:readonly [number,number,number,number]
  center?:boolean
}
// Split just the middle of each axis. TILE crops a partial last repeat,
// TILE_FIT distributes the available space over the nearest whole tile count.
function patchAxis(origin:number,length:number,before:number,after:number,total:number,mode:number){
  const scale=Math.min(1,total/(before+after))
  const start=before*scale,end=total-after*scale,source=length-before-after
  const parts=[{offset:0,size:start,src:origin,length:before,middle:false}]
  if(source>0&&end>start){
    const ratio=(end-start)/source
    const count=mode===1?Math.ceil(ratio):mode===2?Math.max(1,Math.round(ratio)):1
    const stride=mode===1?source:(end-start)/count
    for(let i=0;i<count;i++){
      const offset=start+i*stride
      const size=(i===count-1?end:start+(i+1)*stride)-offset
      parts.push({offset,size,src:origin+before,length:mode===1?Math.min(size,source):source,middle:true})
    }
  }
  parts.push({offset:end,size:total-end,src:origin+length-after,length:after,middle:false})
  return parts
}
function drawPanel(out:DrawCommand[],m:Affine,size:Vector2,box:PanelBox|undefined,texture:Texture|null,
                   horizontal=0,vertical=0){
  if(!box?.slice){
    drawBox(out,m,size,box??{color:[.1,.1,.1,.6],margins:[0,0,0,0],radius:3,smooth:true})
    return
  }
  if(!texture||size.x<=0||size.y<=0)return
  const [u,v,w,h]=box.region!
  const [l,t,r,b]=box.slice
  const xs=patchAxis(u,w,l,r,size.x,horizontal),ys=patchAxis(v,h,t,b,size.y,vertical)
  const tint=box.tint?new Color(...box.tint):undefined
  const middle=box.center?xs:[xs[0],xs[xs.length-1]]
  for(const y of ys){
    if(y.length<=0||y.size<=0)continue
    for(const x of y.middle?middle:xs){
      if(x.length<=0||x.size<=0)continue
      out.push({kind:'image',texture:cropSprite(texture,x.src,y.src,x.length,y.length,true),
        transform:m,offset:new Vector2(x.offset,y.offset),size:new Vector2(x.size,y.size),tint})
    }
  }
}

export class Panel extends Control {
  gdmini_ui:{panel?:PanelBox}={}
  gdmini_panel_texture:Texture|null=null
  drawCommands(m:Affine,out:DrawCommand[]){
    drawPanel(out,m,this.size,this.gdmini_ui.panel,this.gdmini_panel_texture)
  }
}

export class TextureRect extends Control {
  #texture:Texture|null=null
  get texture(){return this.#texture}
  set texture(value:Texture|null){
    if(this.#texture===value)return
    this.#texture=value
    this[invalidateMinSize]()
  }
  flip_h=false
  flip_v=false
  #expand=0
  #stretch=0
  constructor(){super();this.mouse_filter=1}
  set_texture(texture:Texture|null){this.texture=texture}
  get_texture(){return this.#texture}
  set_flip_h(v:boolean){this.flip_h=v}
  is_flipped_h(){return this.flip_h}
  set_flip_v(v:boolean){this.flip_v=v}
  is_flipped_v(){return this.flip_v}
  get expand_mode(){return this.#expand}
  set expand_mode(v:number){
    if(v!==0&&v!==1&&v!==2)throw RangeError('Unsupported TextureRect expand mode')
    if(this.#expand===v)return
    this.#expand=v
    this[invalidateMinSize]()
  }
  set_expand_mode(v:number){this.expand_mode=v}
  get_expand_mode(){return this.expand_mode}
  get stretch_mode(){return this.#stretch}
  set stretch_mode(v:number){
    if(!Number.isInteger(v)||v<0||v>6)throw RangeError('Unsupported TextureRect stretch mode')
    this.#stretch=v
  }
  set_stretch_mode(v:number){this.stretch_mode=v}
  get_stretch_mode(){return this.stretch_mode}
  get_minimum_size(){
    return this.texture&&!this.expand_mode?new Vector2(this.texture.width,this.texture.height):new Vector2()
  }
  drawCommands(transform:Affine,out:DrawCommand[]){
    let texture=this.texture
    if(!texture||!(texture.width>0&&texture.height>0))return
    const box=this.size
    if(box.x<=0||box.y<=0)return
    const {width:w,height:h}=texture
    let size=box,offset=new Vector2()
    switch(this.stretch_mode){
      case 1:
        return tileTexture(out,{kind:'image',texture,transform,size,offset,flipH:this.flip_h,flipV:this.flip_v})
      case 2:case 3:
        size=new Vector2(w,h)
        if(this.stretch_mode===3)offset=box.minus(size).times(.5)
        break
      case 4:case 5:{
        let x=Math.trunc(w*box.y/h),y=Math.trunc(box.y)
        if(x>box.x){x=Math.trunc(box.x);y=Math.trunc(h*x/w)}
        size=new Vector2(x,y)
        if(this.stretch_mode===5)offset=box.minus(size).times(.5)
        break
      }
      case 6:{
        const ratio=Math.max(box.x/w,box.y/h)
        const x=Math.min(w,box.x/ratio),y=Math.min(h,box.y/ratio)
        texture=cropSprite(texture,(w-x)/2,(h-y)/2,x,y,false)
        break
      }
    }
    out.push({kind:'image',texture,transform,size,offset,flipH:this.flip_h,flipV:this.flip_v})
  }
}

export const sortContainerChildren=Symbol('sortContainerChildren')
export abstract class Container extends Control {
  #pendingSort=false
  readonly pre_sort_children=new Signal(this)
  readonly sort_children=new Signal(this)
  constructor(){super();this.mouse_filter=1}
  override get [isContainer]():boolean{return true}
  abstract [sortContainerChildren]():void
  queue_sort(){this[containerQueueSort]()}
  fit_child_in_rect(child:Control,rect:Rect2){
    if(child.get_parent()!==this)return
    fitControl(child,rect.position.x,rect.position.y,rect.size.x,rect.size.y)
  }
  override [containerQueueSort](){
    if(!this.is_inside_tree()||this.#pendingSort)return
    this.#pendingSort=true
    this.get_tree()[queueLayoutSort](this)
  }
  [flushLayoutSort](){
    try{
      if(!this.is_inside_tree())return
      this.pre_sort_children.emit()
      if(this.is_inside_tree())this[sortContainerChildren]()
      if(this.is_inside_tree())this.sort_children.emit()
    }finally{this.#pendingSort=false}
  }
  override [childOrderChanged](){
    this[invalidateMinSize]()
    this[containerQueueSort]()
  }
  override [leaving](){
    this.#pendingSort=false
    super[leaving]()
  }
}

function align(slot:number,min:number,flags:number){
  return flags&1?[0,slot]:[flags&8?slot-min:flags&4?Math.floor((slot-min)/2):0,min]
}
export function fitControl(node:Control,left:number,top:number,width:number,height:number){
  const min=node.get_combined_minimum_size()
  const [x,w]=align(width,min.x,node.size_flags_horizontal)
  const [y,h]=align(height,min.y,node.size_flags_vertical)
  node[fitChildRect](left+x,top+y,Math.max(min.x,w),Math.max(min.y,h))
  node.rotation=0
  if(node.scale.x!==1||node.scale.y!==1)node.scale=new Vector2(1,1)
}

type Margins=readonly [number,number,number,number]
function insetMinimum(container:Container,[l,t,r,b]:Margins){
  let w=0,h=0
  for(const node of childrenOf(container)){
    if(!(node instanceof Control)||!node.visible||node.top_level)continue
    const min=node.get_combined_minimum_size()
    w=Math.max(w,min.x);h=Math.max(h,min.y)
  }
  return new Vector2(w+l+r,h+t+b)
}
function sortInset(container:Container,[l,t,r,b]:Margins){
  const size=container.size
  for(const node of childrenOf(container)){
    if(!(node instanceof Control)||!node.visible||node.top_level)continue
    fitControl(node,l,t,size.x-l-r,size.y-t-b)
  }
}
type MarginStyle={margin_left?:number;margin_top?:number;margin_right?:number;margin_bottom?:number}
export class MarginContainer extends Container {
  #style:MarginStyle={}
  get gdmini_ui(){return this.#style}
  set gdmini_ui(v:MarginStyle){
    this.#style=v
    this[invalidateMinSize]()
    this[containerQueueSort]()
  }
  #margins():Margins{
    const style=this.#style
    return [style.margin_left??0,style.margin_top??0,style.margin_right??0,style.margin_bottom??0]
  }
  get_minimum_size(){return insetMinimum(this,this.#margins())}
  [sortContainerChildren](){sortInset(this,this.#margins())}
}

export class PanelContainer extends Container {
  #style:{panel?:PanelBox}={}
  get gdmini_ui(){return this.#style}
  set gdmini_ui(v:{panel?:PanelBox}){
    this.#style=v
    this[invalidateMinSize]()
    this[containerQueueSort]()
  }
  gdmini_panel_texture:Texture|null=null
  constructor(){super();this.mouse_filter=0}
  get_minimum_size(){
    return insetMinimum(this,this.#style.panel?.margins??[0,0,0,0])
  }
  [sortContainerChildren](){
    sortInset(this,this.#style.panel?.margins??[0,0,0,0])
  }
  drawCommands(m:Affine,out:DrawCommand[]){
    drawPanel(out,m,this.size,this.#style.panel,this.gdmini_panel_texture)
  }
}

export abstract class BoxContainer extends Container {
  #style:{separation?:number}={}
  get gdmini_ui(){return this.#style}
  set gdmini_ui(v:{separation?:number}){
    this.#style=v
    this[invalidateMinSize]()
    this[containerQueueSort]()
  }
  #alignment=0
  #reverse=false
  constructor(private readonly vertical=false){super()}
  get alignment(){return this.#alignment}
  set alignment(v:number){
    if(![0,1,2].includes(v))throw RangeError('Unsupported box alignment')
    if(this.#alignment===v)return
    this.#alignment=v
    this[containerQueueSort]()
  }
  get reverse_sort(){return this.#reverse}
  set reverse_sort(v:boolean){
    if(this.#reverse===v)return
    this.#reverse=v
    this[containerQueueSort]()
  }
  set_alignment(v:number){this.alignment=v}
  get_alignment(){return this.alignment}
  set_reverse_sort(v:boolean){this.reverse_sort=v}
  is_reverse_sort(){return this.#reverse}
  is_vertical(){return this.vertical}
  #children(){
    const out:Control[]=[]
    for(const c of childrenOf(this))if(c instanceof Control&&c.visible&&!c.top_level)out.push(c)
    return out
  }
  get_minimum_size(){
    const children=this.#children()
    let main=(this.#style.separation??4)*Math.max(0,children.length-1),cross=0
    for(const child of children){
      const {x,y}=child.get_combined_minimum_size()
      main+=Math.ceil(this.vertical?y:x)
      cross=Math.max(cross,Math.ceil(this.vertical?x:y))
    }
    return this.vertical?new Vector2(cross,main):new Vector2(main,cross)
  }
  [sortContainerChildren](){
    const children=this.#children()
    if(!children.length)return
    const size=this.size
    const gap=this.#style.separation??4
    const length=Math.trunc(this.vertical?size.y:size.x)
    const available=length-gap*(children.length-1)
    const entries=children.map(c=>{
      const min=c.get_combined_minimum_size()
      const fixed=Math.ceil(this.vertical?min.y:min.x)
      const flags=this.vertical?c.size_flags_vertical:c.size_flags_horizontal
      const ratio=flags&2?Math.fround(c.size_flags_stretch_ratio):0
      if(!Number.isFinite(ratio)||ratio<0)throw RangeError('Invalid box stretch ratio')
      return {c,min,fixed,ratio,len:fixed}
    })
    let room=available-entries.reduce((s,e)=>s+(e.ratio?0:e.fixed),0)
    let total=entries.reduce((s,e)=>Math.fround(s+e.ratio),0)
    // Freeze an expanding child at its minimum if a weighted share is too
    // small. Start a new pass so the other shares use the remaining space.
    while(total>0){
      let error=0,done=true
      for(const e of entries){
        if(!e.ratio)continue
        const share=Math.fround(Math.fround(room*e.ratio)/total)
        let n=Math.trunc(share)
        error=Math.fround(error+(share-n))
        if(error>=1){n++;error--}
        if(n<e.fixed){
          total=Math.fround(total-e.ratio)
          e.len=e.fixed;e.ratio=0;room-=e.fixed;done=false;break
        }
        e.len=n
      }
      if(done)break
    }
    const extra=available-entries.reduce((s,e)=>s+e.len,0)
    let cursor=Math.floor(Math.max(0,extra)*this.#alignment/2)
    if(this.#reverse)entries.reverse()
    const truncX=Math.trunc(size.x),truncY=Math.trunc(size.y)
    for(let i=0;i<entries.length;i++){
      const {c,min,ratio,len}=entries[i]
      const part=ratio&&i===entries.length-1?length-cursor:len
      // BoxContainer::_resort converts both dimensions to Size2i before
      // allocating slots. The child's own minimum remains a Vector2.
      const [x,w]=align(this.vertical?truncX:part,min.x,c.size_flags_horizontal)
      const [y,h]=align(this.vertical?part:truncY,min.y,c.size_flags_vertical)
      c[fitChildRect](x+(this.vertical?0:cursor),y+(this.vertical?cursor:0),w,h)
      cursor+=len+gap
    }
  }
}

export class HBoxContainer extends BoxContainer {constructor(){super(false)}}
export class VBoxContainer extends BoxContainer {constructor(){super(true)}}

function patchMode(v:number){
  if(v!==0&&v!==1&&v!==2)throw RangeError('Unsupported NinePatchRect axis stretch mode')
  return v
}
export class NinePatchRect extends Control {
  #texture:Texture|null=null
  draw_center=true
  region_rect=new Rect2()
  patch_margin_left=0
  patch_margin_top=0
  patch_margin_right=0
  patch_margin_bottom=0
  #horizontal=0
  #vertical=0
  get axis_stretch_horizontal(){return this.#horizontal}
  set axis_stretch_horizontal(v:number){this.#horizontal=patchMode(v)}
  get axis_stretch_vertical(){return this.#vertical}
  set axis_stretch_vertical(v:number){this.#vertical=patchMode(v)}
  constructor(){super();this.mouse_filter=2}
  get texture(){return this.#texture}
  set texture(v:Texture|null){
    if(this.#texture===v)return
    this.#texture=v
    this[invalidateMinSize]()
  }
  get_minimum_size(){
    return new Vector2(this.patch_margin_left+this.patch_margin_right,this.patch_margin_top+this.patch_margin_bottom)
  }
  drawCommands(m:Affine,out:DrawCommand[]){
    const tex=this.#texture
    if(!tex||!(tex.width>0&&tex.height>0))return
    const r=this.region_rect
    const hasRegion=r.size.x>0&&r.size.y>0
    const box:PanelBox={
      margins:[0,0,0,0],
      slice:[this.patch_margin_left,this.patch_margin_top,this.patch_margin_right,this.patch_margin_bottom],
      region:hasRegion?[r.position.x,r.position.y,r.size.x,r.size.y]:[0,0,tex.width,tex.height],
      center:this.draw_center,
    }
    drawPanel(out,m,this.size,box,tex,this.#horizontal,this.#vertical)
  }
}

// Range snaps decimal inputs relative to the minimum. Match the precision
// used before Godot's fixed-point division so 0.15 / 0.1 lands on the tie.
export function snapRange(value:number,step:number){
  if((Number.isSafeInteger(value)&&Number.isSafeInteger(step))||Math.abs(value)>1e18*step)
    return Math.round(value/step)*step
  const scale=10**Math.min(18,14-Math.floor(Math.log10(Math.max(Math.abs(value),step))))
  const ticks=Number((step*scale).toPrecision(15))
  const scaled=Number((value*scale).toPrecision(15))
  return Math.round(scaled/ticks)*ticks/scale
}
// Keep the same base conversion on both paths, including the zero-minimum
// convention (an exponent of zero corresponds to a value of one).
function rangeExponent(value:number){return Math.log(value)/Math.LN2}

export const startRangeDrag=/* @__PURE__ */Symbol('startRangeDrag')
export class Range extends Control {
  readonly value_changed=new Signal<[number]>(this)
  readonly changed=new Signal(this)
  // Shared ranges keep a common state object. Only mounted nodes subscribe.
  // A detached node still observes edits through its getters.
  #state={min:0,max:100,step:1,page:0,value:0,exponential:false,greater:false,lesser:false,owners:new Set<Range>()}
  rounded=false;
  [entered](){
    this.#state.owners.add(this)
    super[entered]()
  }
  [leaving](){
    this.#state.owners.delete(this)
    super[leaving]()
  }
  #changed(){
    for(const node of [...this.#state.owners])if(node.#state===this.#state&&node.is_inside_tree())node.changed.emit()
  }
  _value_changed(_value:number):void{}
  #notify(signal:boolean){
    const state=this.#state
    for(const node of [...state.owners]){
      if(node.#state!==state||!node.is_inside_tree())continue
      node._value_changed(node.value)
      if(signal)node.value_changed.emit(node.value)
    }
  }
  share(other:Range){
    if(!(other instanceof Range))return
    other.#state.owners.delete(other)
    other.#state=this.#state
    if(other.is_inside_tree())this.#state.owners.add(other)
    other.changed.emit()
    other._value_changed(other.value)
    other.value_changed.emit(other.value)
  }
  unshare(){
    this.#state.owners.delete(this)
    this.#state={...this.#state,owners:new Set<Range>()}
    if(this.is_inside_tree())this.#state.owners.add(this)
  }
  get min_value(){return this.#state.min}
  set min_value(v:number){
    if(v===this.min_value)return
    this.#state.min=v
    this.#state.max=Math.max(this.max_value,v)
    this.#state.page=Math.min(this.page,this.max_value-v)
    this.value=this.value
    this.#changed()
  }
  get max_value(){return this.#state.max}
  set max_value(v:number){
    v=Math.max(v,this.min_value)
    if(v===this.max_value)return
    this.#state.max=v
    this.#state.page=Math.min(this.page,v-this.min_value)
    this.value=this.value
    this.#changed()
  }
  get step(){return this.#state.step}
  set step(v:number){
    if(this.step===v)return
    this.#state.step=v
    this.#changed()
  }
  get page(){return this.#state.page}
  set page(v:number){
    v=Math.max(0,Math.min(v,this.max_value-this.min_value))
    if(this.page===v)return
    this.#state.page=v
    this.value=this.value
    this.#changed()
  }
  get exp_edit(){return this.#state.exponential}
  set exp_edit(v:boolean){
    if(v===this.exp_edit)return
    this.#state.exponential=v
    this.#notify(false)
  }
  get allow_greater(){return this.#state.greater}
  set allow_greater(v:boolean){this.#state.greater=v}
  get allow_lesser(){return this.#state.lesser}
  set allow_lesser(v:boolean){this.#state.lesser=v}
  get value(){return this.#state.value}
  set value(v:number){
    const previous=this.value
    this.#assign(v)
    if(previous!==this.value&&!(Number.isNaN(previous)&&Number.isNaN(this.value)))this.#notify(true)
  }
  set_value_no_signal(v:number){
    const previous=this.value
    this.#assign(v)
    if(previous!==this.value)this.#notify(false)
  }
  #assign(v:number){
    const {min,max,step,page}=this.#state
    if(step>0&&Number.isFinite(v)){
      const base=Math.abs(min)>step*1e14?0:min
      v=base+snapRange(v-base,step)
    }
    // Step ties go up, but integer rounding takes negative ties away from zero.
    if(this.rounded)v=v<0?-Math.round(-v):Math.round(v)
    if(!this.allow_greater&&v>max-page)v=max-page
    if(!this.allow_lesser&&v<min)v=min
    this.#state.value=v
  }
  get ratio(){
    const {min,max,value}=this.#state,span=max-min
    if(span<1e-5*Math.max(1,Math.abs(max)))return 1
    const v=Math.max(min,Math.min(max,value))
    if(this.exp_edit&&min>=0){
      const low=min===0?0:rangeExponent(min)
      return Math.max(0,Math.min(1,(rangeExponent(v)-low)/(rangeExponent(max)-low)))
    }
    return (v-min)/span
  }
  set ratio(r:number){this.value=this.#fromRatio(r)}
  #fromRatio(r:number){
    const {min,max,step}=this.#state
    let v:number
    if(this.exp_edit&&min>=0){
      const low=min===0?0:rangeExponent(min)
      v=2**(low+(rangeExponent(max)-low)*r)
    }else{
      const offset=(max-min)*r
      v=min+(step>0?Math.round(offset/step)*step:offset)
    }
    return Math.max(min,Math.min(max,v))
  }
  // A slider press reports its snapped value even when it did not move.
  [startRangeDrag](ratio:number){
    this.#assign(this.#fromRatio(ratio))
    this.#notify(true)
  }
  set_as_ratio(r:number){this.ratio=r}
  get_as_ratio(){return this.ratio}
  get_value(){return this.value}
  set_value(v:number){this.value=v}
  get_min(){return this.min_value}
  set_min(v:number){this.min_value=v}
  get_max(){return this.max_value}
  set_max(v:number){this.max_value=v}
  get_step(){return this.step}
  set_step(v:number){this.step=v}
  get_page(){return this.page}
  set_page(v:number){this.page=v}
  set_use_rounded_values(v:boolean){this.rounded=v}
  is_using_rounded_values(){return this.rounded}
  set_exp_ratio(v:boolean){this.exp_edit=v}
  is_ratio_exp(){return this.exp_edit}
  set_allow_greater(v:boolean){this.allow_greater=v}
  is_greater_allowed(){return this.allow_greater}
  set_allow_lesser(v:boolean){this.allow_lesser=v}
  is_lesser_allowed(){return this.allow_lesser}
}

// Angles run clockwise from twelve o'clock in the unit texture rectangle.
// Only the two rays and the corners between them are needed for the fan.
function radialProgress(out:DrawCommand[],transform:Affine,texture:Texture,w:number,h:number,
                        color:Color,mode:number,ratio:number){
  const from=mode===4?0:mode===5?-ratio:-ratio/2,to=from+ratio
  const unit=[new Vector2(.5,.5)]
  function edge(turn:number){
    // Round the direction to real_t before clipping. At a 45-degree corner
    // the two components must agree exactly for pixel-center coverage ties.
    const angle=turn*2*Math.PI,x=Math.fround(Math.sin(angle)),y=-Math.fround(Math.cos(angle))
    const scale=.5/Math.max(Math.abs(x),Math.abs(y))
    unit.push(new Vector2(.5+x*scale,.5+y*scale))
  }
  edge(from)
  for(let corner=Math.floor(from*4+.5)/4+.125;corner<to;corner+=.25)edge(corner)
  edge(to)
  const indices:number[]=[]
  for(let i=2;i<unit.length;i++)indices.push(0,i-1,i)
  const points=unit.map(p=>new Vector2(p.x*w,p.y*h))
  // Mesh UVs refer to the backing image. An AtlasTexture's source already
  // includes all parent crops, even if the atlas itself is another view.
  let image:Texture&{atlas?:Texture|null}=texture
  while(image.atlas)image=image.atlas
  const [x,y,sw,sh]=texture.source??[0,0,image.width,image.height]
  const uv=texture.source?unit.map(p=>new Vector2((x+p.x*sw)/image.width,(y+p.y*sh)/image.height)):unit
  out.push({kind:'polygon',transform,color,points,mesh:{texture:image,uv,indices}})
}

export class TextureProgressBar extends Range {
  #mode=0
  get fill_mode(){return this.#mode}
  set fill_mode(v:number){
    if(!Number.isInteger(v)||v<0||v>8)throw RangeError('Unsupported TextureProgressBar fill mode')
    this.#mode=v
  }
  #under:Texture|null=null
  #over:Texture|null=null
  #progress:Texture|null=null
  tint_under=new Color(1,1,1,1)
  tint_over=new Color(1,1,1,1)
  tint_progress=new Color(1,1,1,1)
  #stretch=false
  get nine_patch_stretch(){return this.#stretch}
  set nine_patch_stretch(v:boolean){
    if(this.#stretch===v)return
    this.#stretch=v
    this[invalidateMinSize]()
  }
  get texture_under(){return this.#under}
  set texture_under(v:Texture|null){this.#under=v;this[invalidateMinSize]()}
  get texture_over(){return this.#over}
  set texture_over(v:Texture|null){this.#over=v;this[invalidateMinSize]()}
  get texture_progress(){return this.#progress}
  set texture_progress(v:Texture|null){this.#progress=v;this[invalidateMinSize]()}
  get_minimum_size(){
    const t=this.#under??this.#progress??this.#over
    return t&&!this.nine_patch_stretch?new Vector2(t.width,t.height):new Vector2()
  }
  drawCommands(m:Affine,out:DrawCommand[]){
    const size=this.size
    if(size.x<=0||size.y<=0)return
    if(this.#under&&this.#under.width>0&&this.#under.height>0){
      const s=this.nine_patch_stretch?size:new Vector2(this.#under.width,this.#under.height)
      out.push({kind:'image',texture:this.#under,transform:m,offset:new Vector2(),size:s,tint:this.tint_under})
    }
    const r=this.ratio
    if(this.#progress&&this.#progress.width>0&&this.#progress.height>0&&r>0){
      const tw=this.#progress.width,th=this.#progress.height
      const dw=this.nine_patch_stretch?size.x:tw,dh=this.nine_patch_stretch?size.y:th
      const mode=this.#mode
      if((mode===4||mode===5||mode===8)&&r<1){
        radialProgress(out,m,this.#progress,dw,dh,this.tint_progress,mode,r)
      }else{
        const vertical=mode===2||mode===3||mode===7
        const anchor=mode===1||mode===3?1:mode===6||mode===7?0.5:0
        const cw=vertical?tw:tw*r,ch=vertical?th*r:th
        const width=vertical?dw:dw*r,height=vertical?dh*r:dh
        const texture=cropSprite(this.#progress,(tw-cw)*anchor,(th-ch)*anchor,cw,ch,false)
        out.push({kind:'image',texture,transform:m,offset:new Vector2((dw-width)*anchor,(dh-height)*anchor),
          size:new Vector2(width,height),tint:this.tint_progress})
      }
    }
    if(this.#over&&this.#over.width>0&&this.#over.height>0){
      const s=this.nine_patch_stretch?size:new Vector2(this.#over.width,this.#over.height)
      out.push({kind:'image',texture:this.#over,transform:m,offset:new Vector2(),size:s,tint:this.tint_over})
    }
  }
}

type ChildSubViewport={
  [canvasViewport]:NonNullable<Services['viewport']>
  handle_input_locally:boolean
  get_texture():Texture
  set_size(size:Vector2i):void
  size:Vector2i
}
function isChildSubViewport(node:object):node is ChildSubViewport{
  return canvasViewport in node&&'get_texture' in node
}
export class SubViewportContainer extends Container {
  #stretch=false
  #shrink=1
  mouse_target=false
  override [entered](){
    super[entered]()
    // Godot sets this on tree entry. A script can opt back into local handling.
    for(const child of childrenOf(this))if(isChildSubViewport(child))child.handle_input_locally=false
  }
  override nativeGuiInput(event:PointerEvent2D){
    // GUI routing already localized the position and motion to the container.
    // The child viewport also uses this new origin for global mouse positions.
    const scale=this.#stretch?1/this.#shrink:1
    const point=event.position.times(scale)
    const forwarded=event.withPosition(point,{globalPosition:point,
      relative:'relative' in event?event.relative.times(scale):undefined})
    for(const child of childrenOf(this)){
      if(!isChildSubViewport(child))continue
      const view=child[canvasViewport]
      this.get_tree()[viewportInput](forwarded,view)
      if(!this.is_inside_tree())return
      if(!child.handle_input_locally&&view.is_input_handled())this.accept_event()
    }
  }
  get stretch(){return this.#stretch}
  set stretch(v:boolean){if(this.#stretch!==v){this.#stretch=v;this[containerQueueSort]()}}
  set_stretch(v:boolean){this.stretch=v}
  is_stretch_enabled(){return this.#stretch}
  get stretch_shrink(){return this.#shrink}
  set stretch_shrink(v:number){if(v>=1&&this.#shrink!==v){this.#shrink=Math.trunc(v);this[containerQueueSort]()}}
  get_minimum_size(){
    if(this.#stretch)return new Vector2()
    let w=0,h=0
    for(const child of childrenOf(this)){
      if(isChildSubViewport(child)){
        w=Math.max(w,child.size.x);h=Math.max(h,child.size.y)
      }
    }
    return new Vector2(w,h)
  }
  [sortContainerChildren](){
    if(!this.#stretch)return
    const w=Math.max(2,Math.floor(this.size.x/this.#shrink))
    const h=Math.max(2,Math.floor(this.size.y/this.#shrink))
    for(const child of childrenOf(this)){
      if(isChildSubViewport(child)&&(child.size.x!==w||child.size.y!==h))child.set_size(new Vector2i(w,h))
    }
  }
  drawCommands(m:Affine,out:DrawCommand[]){
    for(const child of childrenOf(this)){
      if(isChildSubViewport(child)){
        const tex=child.get_texture()
        const s=this.#stretch?this.size:new Vector2(tex.width,tex.height)
        if(s.x>0&&s.y>0)out.push({kind:'image',texture:tex,transform:m,offset:new Vector2(),size:s})
      }
    }
  }
}

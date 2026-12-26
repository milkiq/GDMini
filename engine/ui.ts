import {Control,childOrderChanged,childrenOf,containerQueueSort,entered,fitChildRect,flushLayoutSort,invalidateMinSize,isContainer,leaving,queueLayoutSort,canvasViewport,viewportInput,Signal} from './control.js'
import {Color,Rect2,Vector2,Vector2i} from './value.js'
import {compose} from './affine.js'
import {cropSprite} from './sprite-region.js'
import type {Affine,DrawCommand,PointerEvent2D,Services,Texture} from './ports.js'

export type FlatBox={
  margins:readonly [number,number,number,number]
  color?:readonly [number,number,number,number]
  radius?:number
  smooth?:boolean
  detail?:number
  border?:number
  edge?:readonly [number,number,number,number]
}

// The stock rounded rectangle uses a polygonal arc with two concentric
// rings. Interpolating alpha normal to each side reproduces the AA ramp.
// Cache only the corner, independent of each control's size, colour or state.
type Arc=readonly {pad:number;fringe:readonly number[]}[]
const corners=new Map<number,Arc>()
function cornerRows(radius:number,detail:number,smooth:boolean):Arc{
  const key=radius*64+detail*2+Number(smooth)
  const cached=corners.get(key)
  if(cached)return cached
  const arc=[]
  const step=Math.PI/(2*detail),unit=Math.cos(step*.5)
  for(let row=0;row<radius;row++){
    const y=radius-row-.5,fringe=[]
    let pad=0
    for(;pad<radius;pad++){
      const x=radius-pad-.5
      const angle=(Math.floor(Math.atan2(y,x)/step)+.5)*step
      const distance=(x*Math.cos(angle)+y*Math.sin(angle))/unit
      const alpha=smooth?radius+.5-distance:Number(distance<=radius)
      if(alpha>=1)break
      if(alpha>0)fringe.push(alpha)
    }
    arc.push({pad,fringe})
  }
  if(corners.size>=128)corners.clear()
  corners.set(key,arc)
  return arc
}

// Non-overlapping strips keep translucent boxes single blended.
export function drawBox(out:DrawCommand[],m:Affine,size:Vector2,box:FlatBox){
  const {x:w,y:h}=size
  const color=new Color(...(box.color??[0,0,0,0]))
  if(box.edge&&box.border){
    const x=Math.min(box.border,w/2),y=Math.min(box.border,h/2)
    const edge=new Color(...box.edge)
    const radius=Math.min(box.radius??0,Math.floor(w/2),Math.floor(h/2))
    if(radius){
      const border=box.border
      if(2*border>=Math.min(w,h)){
        drawBox(out,m,size,{...box,border:0,color:box.edge})
        return
      }
      const outer=cornerRows(radius,box.detail??8,!!box.smooth)
      const inner=cornerRows(Math.max(0,radius-border),box.detail??8,!!box.smooth)
      const band=Math.max(radius,border)
      // Composite edge and center coverage once per texel. Drawing a smaller
      // rounded box on top would bleed a translucent border into its center.
      const span=(row:number,dy:number,dh:number)=>{
        const a=outer[row],left=a?.pad??0
        if(a)for(let i=0;i<a.fringe.length;i++){
          const start=left-a.fringe.length+i
          rect(start,dy,1,dh,a.fringe[i],edge)
          rect(w-start-1,dy,1,dh,a.fringe[i],edge)
        }
        if(row<border){rect(left,dy,w-left*2,dh,1,edge);return}
        const b=inner[row-border],cut=border+(b?.pad??0),end=cut-(b?.fringe.length??0)
        rect(left,dy,end-left,dh,1,edge)
        rect(w-end,dy,end-left,dh,1,edge)
        if(b)for(let i=0;i<b.fringe.length;i++){
          const t=b.fringe[i],e=edge.a*(1-t),v=color.a*t,alpha=e+v
          if(!alpha)continue
          const mix=new Color((edge.r*e+color.r*v)/alpha,(edge.g*e+color.g*v)/alpha,
                              (edge.b*e+color.b*v)/alpha,alpha)
          rect(end+i,dy,1,dh,1,mix)
          rect(w-end-i-1,dy,1,dh,1,mix)
        }
        if(color.a)rect(cut,dy,w-cut*2,dh)
      }
      for(let row=0;row<band;row++){
        span(row,row,1)
        span(row,h-row-1,1)
      }
      span(band,band,h-2*band)
      return
    }
    for(const [dx,dy,width,height] of [[0,0,w,y],[0,h-y,w,y],[0,y,x,h-y*2],[w-x,y,x,h-y*2]]){
      if(width>0&&height>0)out.push({kind:'rect',color:edge,size:new Vector2(width,height),transform:compose(m,[1,0,0,1,dx,dy])})
    }
    if(color.a)rect(x,y,w-2*x,h-2*y)
    return
  }
  if(!color.a)return
  function rect(x:number,y:number,width:number,height:number,alpha=1,paint=color){
    if(width<=0||height<=0||alpha<=0)return
    const fill=alpha===1?paint:new Color(paint.r,paint.g,paint.b,paint.a*alpha)
    out.push({kind:'rect',color:fill,size:new Vector2(width,height),transform:compose(m,[1,0,0,1,x,y])})
  }
  const r=Math.min(box.radius??0,Math.floor(w/2),Math.floor(h/2))
  rect(0,r,w,h-r*2)
  if(!r)return
  const arc=cornerRows(r,box.detail??8,!!box.smooth)
  for(let y=0;y<r;y++){
    const {pad,fringe}=arc[y]
    for(const row of [y,h-1-y]){
      rect(pad,row,w-2*pad,1)
      for(let i=0;i<fringe.length;i++){
        const left=pad-fringe.length+i
        rect(left,row,1,1,fringe[i])
        rect(w-1-left,row,1,1,fringe[i])
      }
    }
  }
}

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
    if(![0,2,3,4,5,6].includes(v))throw RangeError('Unsupported TextureRect stretch mode')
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

const sortContainerChildren=Symbol('sortContainerChildren')
export abstract class Container extends Control {
  #pendingSort=false
  constructor(){super();this.mouse_filter=1}
  override get [isContainer]():boolean{return true}
  abstract [sortContainerChildren]():void
  override [containerQueueSort](){
    if(!this.is_inside_tree()||this.#pendingSort)return
    this.#pendingSort=true
    this.get_tree()[queueLayoutSort](this)
  }
  [flushLayoutSort](){
    this.#pendingSort=false
    if(!this.is_inside_tree())return
    this[sortContainerChildren]()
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

type Margins=readonly [number,number,number,number]
function insetMinimum(container:Container,[l,t,r,b]:Margins){
  let w=0,h=0
  for(const node of childrenOf(container)){
    if(!(node instanceof Control)||!node.visible)continue
    const min=node.get_combined_minimum_size()
    w=Math.max(w,min.x);h=Math.max(h,min.y)
  }
  return new Vector2(w+l+r,h+t+b)
}
function sortInset(container:Container,[l,t,r,b]:Margins){
  const size=container.size
  for(const node of childrenOf(container)){
    if(!(node instanceof Control)||!node.visible)continue
    const min=node.get_combined_minimum_size()
    const [x,w]=align(size.x-l-r,min.x,node.size_flags_horizontal)
    const [y,h]=align(size.y-t-b,min.y,node.size_flags_vertical)
    node[fitChildRect](l+x,t+y,w,h)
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
    for(const c of childrenOf(this))if(c instanceof Control&&c.visible)out.push(c)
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
function snapRange(value:number,step:number){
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

export class Range extends Control {
  readonly value_changed=new Signal<[number]>(this)
  #min=0
  #max=100
  #step=1
  #value=0
  exp_edit=false
  rounded=false
  allow_greater=false
  allow_lesser=false
  get min_value(){return this.#min}
  set min_value(v:number){
    if(v===this.#min)return
    this.#min=v
    this.#max=Math.max(this.#max,v)
    this.value=this.#value
  }
  get max_value(){return this.#max}
  set max_value(v:number){
    v=Math.max(v,this.#min)
    if(v===this.#max)return
    this.#max=v
    this.value=this.#value
  }
  get step(){return this.#step}
  set step(v:number){this.#step=v}
  get value(){return this.#value}
  set value(v:number){
    const previous=this.#value
    this.set_value_no_signal(v)
    if(this.is_inside_tree()&&previous!==this.#value&&!(Number.isNaN(previous)&&Number.isNaN(this.#value)))
      this.value_changed.emit(this.#value)
  }
  set_value_no_signal(v:number){
    if(this.#step>0&&Number.isFinite(v)){
      const base=Math.abs(this.#min)>this.#step*1e14?0:this.#min
      v=base+snapRange(v-base,this.#step)
    }
    // Step ties go up, but integer rounding takes negative ties away from zero.
    if(this.rounded)v=v<0?-Math.round(-v):Math.round(v)
    if(!this.allow_greater&&v>this.#max)v=this.#max
    if(!this.allow_lesser&&v<this.#min)v=this.#min
    this.#value=v
  }
  get ratio(){
    const span=this.#max-this.#min
    if(span<1e-5*Math.max(1,Math.abs(this.#max)))return 1
    const v=Math.max(this.#min,Math.min(this.#max,this.#value))
    if(this.exp_edit&&this.#min>=0){
      const low=this.#min===0?0:rangeExponent(this.#min)
      return Math.max(0,Math.min(1,(rangeExponent(v)-low)/(rangeExponent(this.#max)-low)))
    }
    return (v-this.#min)/span
  }
  set ratio(r:number){
    let v:number
    if(this.exp_edit&&this.#min>=0){
      const low=this.#min===0?0:rangeExponent(this.#min)
      v=2**(low+(rangeExponent(this.#max)-low)*r)
    }else{
      const offset=(this.#max-this.#min)*r
      v=this.#min+(this.#step>0?Math.round(offset/this.#step)*this.#step:offset)
    }
    this.value=Math.max(this.#min,Math.min(this.#max,v))
  }
  set_as_ratio(r:number){this.ratio=r}
  get_as_ratio(){return this.ratio}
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

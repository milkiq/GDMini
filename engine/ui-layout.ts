import {Control,childrenOf,containerQueueSort,invalidateMinSize} from './control.js'
import {Container,drawBox,fitControl,sortContainerChildren,type FlatBox} from './ui.js'
import {Vector2} from './value.js'
import {compose} from './affine.js'
import type {Affine,DrawCommand} from './ports.js'

function content(parent:Container){
  const nodes:Control[]=[]
  for(const n of childrenOf(parent))if(n instanceof Control&&n.visible&&!n.top_level)nodes.push(n)
  return nodes
}
function minimum(parent:Container){
  let w=0,h=0
  for(const node of content(parent)){
    const size=node.get_combined_minimum_size()
    w=Math.max(w,size.x)
    h=Math.max(h,size.y)
  }
  return new Vector2(w,h)
}
function layoutChanged(container:Container){
  container[invalidateMinSize]()
  container[containerQueueSort]()
}
function mode(value:number,last=2){
  if(!Number.isInteger(value)||value<0||value>last)throw RangeError('Invalid container mode')
  return value
}

export class CenterContainer extends Container {
  #topLeft=false
  get use_top_left(){return this.#topLeft}
  set use_top_left(v:boolean){
    if(this.#topLeft===v)return
    this.#topLeft=v
    layoutChanged(this)
  }
  set_use_top_left(v:boolean){this.use_top_left=v}
  is_using_top_left(){return this.use_top_left}
  get_minimum_size(){return this.#topLeft?new Vector2():minimum(this)}
  [sortContainerChildren](){
    const size=this.#topLeft?new Vector2():this.size
    for(const node of content(this)){
      const min=node.get_combined_minimum_size()
      fitControl(node,Math.floor((size.x-min.x)/2),Math.floor((size.y-min.y)/2),min.x,min.y)
    }
  }
}

export class AspectRatioContainer extends Container {
  #ratio=1
  #stretch=2
  #horizontal=1
  #vertical=1
  get ratio(){return this.#ratio}
  set ratio(v:number){
    if(!(v>0&&Number.isFinite(v)))throw RangeError('AspectRatioContainer requires a positive finite ratio')
    this.#ratio=Math.fround(v)
    this[containerQueueSort]()
  }
  get stretch_mode(){return this.#stretch}
  set stretch_mode(v:number){this.#stretch=mode(v,3);this[containerQueueSort]()}
  get alignment_horizontal(){return this.#horizontal}
  set alignment_horizontal(v:number){this.#horizontal=mode(v);this[containerQueueSort]()}
  get alignment_vertical(){return this.#vertical}
  set alignment_vertical(v:number){this.#vertical=mode(v);this[containerQueueSort]()}
  set_ratio(v:number){this.ratio=v}
  get_ratio(){return this.ratio}
  set_stretch_mode(v:number){this.stretch_mode=v}
  get_stretch_mode(){return this.stretch_mode}
  set_alignment_horizontal(v:number){this.alignment_horizontal=v}
  get_alignment_horizontal(){return this.alignment_horizontal}
  set_alignment_vertical(v:number){this.alignment_vertical=v}
  get_alignment_vertical(){return this.alignment_vertical}
  get_minimum_size(){return minimum(this)}
  [sortContainerChildren](){
    const size=this.size,fromWidth=Math.fround(size.x/this.#ratio)
    const scale=[fromWidth,size.y,Math.min(fromWidth,size.y),Math.max(fromWidth,size.y)][this.#stretch]
    for(const node of content(this)){
      const min=node.get_combined_minimum_size()
      const w=Math.max(min.x,Math.fround(scale*this.#ratio)),h=Math.max(min.y,scale)
      fitControl(node,(size.x-w)*this.#horizontal/2,(size.y-h)*this.#vertical/2,w,h)
    }
  }
}

type Gaps={h_separation?:number;v_separation?:number}
abstract class SpacedContainer extends Container {
  #style:Gaps={}
  get gdmini_ui(){return this.#style}
  set gdmini_ui(style:Gaps){this.#style=style;layoutChanged(this)}
}

type Track={min:number;expand:boolean;offset:number;size:number}
function measure(tracks:Track[],index:number,min:number,flags:number){
  const track=tracks[index]??={min:0,expand:false,offset:0,size:0}
  track.min=Math.max(track.min,min)
  if(flags&2)track.expand=true
}
function total(tracks:Track[],gap:number){
  return tracks.reduce((sum,t)=>sum+Math.trunc(t.min),gap*Math.max(0,tracks.length-1))
}
// Empty trailing columns participate in expansion, but do not add gaps.
// Pin oversized tracks first so each remaining flexible track gets the same
// width. Hand any spare pixels to the first expanding tracks.
function distribute(tracks:Track[],length:number,gap:number,empty=0){
  let available=Math.trunc(length)-gap*Math.max(0,tracks.length-1)
  const expanding:Track[]=[]
  for(const t of tracks){
    t.size=Math.ceil(t.min)
    if(t.expand)expanding.push(t)
    else available-=t.size
  }
  expanding.sort((a,b)=>b.size-a.size)
  let count=empty+expanding.length
  for(const t of expanding){
    if(t.size<=available/count)break
    available-=t.size
    t.expand=false
    count--
  }
  const share=count?Math.trunc(available/count):0
  let spare=available-share*count,offset=0
  for(const t of tracks){
    t.offset=offset
    if(t.expand)t.size=share+Number(spare-- > 0)
    offset+=t.size+gap
  }
}

export class GridContainer extends SpacedContainer {
  #columns=1
  get columns(){return this.#columns}
  set columns(v:number){
    if(!Number.isSafeInteger(v)||v<1)throw RangeError('GridContainer columns must be a positive integer')
    if(v===this.#columns)return
    this.#columns=v
    layoutChanged(this)
  }
  set_columns(v:number){this.columns=v}
  get_columns(){return this.columns}
  #tracks(){
    const nodes=content(this),columns:Track[]=[],rows:Track[]=[]
    nodes.forEach((node,i)=>{
      const min=node.get_combined_minimum_size()
      measure(columns,i%this.#columns,min.x,node.size_flags_horizontal)
      measure(rows,Math.floor(i/this.#columns),min.y,node.size_flags_vertical)
    })
    return {nodes,columns,rows,h:this.gdmini_ui.h_separation??4,v:this.gdmini_ui.v_separation??4}
  }
  get_minimum_size(){
    const {columns,rows,h,v}=this.#tracks()
    return new Vector2(total(columns,h),total(rows,v))
  }
  [sortContainerChildren](){
    const {nodes,columns,rows,h,v}=this.#tracks()
    distribute(columns,this.size.x,h,this.#columns-columns.length)
    distribute(rows,this.size.y,v)
    nodes.forEach((node,i)=>{
      const col=columns[i%this.#columns],row=rows[Math.floor(i/this.#columns)]
      fitControl(node,col.offset,row.offset,col.size,row.size)
    })
  }
}

type Entry={node:Control;length:number;thickness:number;weight:number}
type Line={entries:Entry[];length:number;thickness:number;weight:number}
function line():Line{return {entries:[],length:0,thickness:0,weight:0}}

export class FlowContainer extends SpacedContainer {
  #alignment=0
  #last=0
  #reverse=false
  #count=0
  #extent=0
  #vertical=false
  constructor(vertical=false,private readonly fixed=false){super();this.#vertical=vertical}
  get alignment(){return this.#alignment}
  set alignment(v:number){this.#alignment=mode(v);this[containerQueueSort]()}
  get last_wrap_alignment(){return this.#last}
  set last_wrap_alignment(v:number){this.#last=mode(v,3);this[containerQueueSort]()}
  get reverse_fill(){return this.#reverse}
  set reverse_fill(v:boolean){this.#reverse=v;this[containerQueueSort]()}
  get vertical(){return this.#vertical}
  set vertical(v:boolean){
    if(this.fixed||v===this.#vertical)return
    this.#vertical=v
    this.#extent=0
    layoutChanged(this)
  }
  set_vertical(v:boolean){this.vertical=v}
  is_vertical(){return this.vertical}
  set_alignment(v:number){this.alignment=v}
  get_alignment(){return this.alignment}
  set_last_wrap_alignment(v:number){this.last_wrap_alignment=v}
  get_last_wrap_alignment(){return this.last_wrap_alignment}
  set_reverse_fill(v:boolean){this.reverse_fill=v}
  is_reverse_fill(){return this.reverse_fill}
  get_line_count(){return this.#count}
  get_minimum_size(){
    const min=minimum(this)
    return this.vertical?new Vector2(this.#extent,min.y):new Vector2(min.x,this.#extent)
  }
  [sortContainerChildren](){
    const vertical=this.vertical,size=this.size
    const length=Math.trunc(vertical?size.y:size.x),depth=vertical?size.x:size.y
    const h=this.gdmini_ui.h_separation??4,v=this.gdmini_ui.v_separation??4
    const gap=vertical?v:h,lineGap=vertical?h:v
    let row=line()
    const lines=[row]
    for(const node of content(this)){
      const min=node.get_combined_minimum_size()
      const width=Math.trunc(vertical?min.y:min.x),height=Math.trunc(vertical?min.x:min.y)
      const flags=vertical?node.size_flags_vertical:node.size_flags_horizontal
      const weight=flags&2?node.size_flags_stretch_ratio:0
      if(row.entries.length&&row.length+gap+width>length){row=line();lines.push(row)}
      if(row.entries.length)row.length+=gap
      row.entries.push({node,length:width,thickness:height,weight})
      row.length+=width
      row.weight+=weight
      row.thickness=Math.max(row.thickness,height)
    }
    let cross=0,prior=0
    for(const row of lines){
      const extra=Math.max(0,length-row.length)
      let remaining=extra
      if(row.weight>0)for(const e of row.entries){
        const delta=Math.trunc(extra*e.weight/row.weight)
        e.length+=delta
        remaining-=delta
      }
      const last=row.entries[row.entries.length-1]
      // A partially filled final line aligns relative to the preceding line.
      let main=remaining*this.#alignment/2
      if(this.#last&&row!==lines[0]&&row===lines[lines.length-1]&&last&&last.length+row.length<=length)
        main=prior*this.#alignment/2+(remaining-prior)*(this.#last-1)/2
      main=Math.trunc(main)
      for(const e of row.entries){
        const flags=vertical?e.node.size_flags_horizontal:e.node.size_flags_vertical
        const thickness=flags&(1|4|8)?row.thickness:e.thickness
        const off=this.#reverse?depth-cross-thickness:cross
        if(vertical)fitControl(e.node,off,main,thickness,e.length)
        else fitControl(e.node,main,off,e.length,thickness)
        main+=e.length+gap
      }
      prior=remaining
      cross+=row.thickness+lineGap
    }
    this.#count=lines.length
    const extent=cross-lineGap
    if(extent!==this.#extent){this.#extent=extent;this[invalidateMinSize]()}
  }
}
export class HFlowContainer extends FlowContainer {constructor(){super(false,true)}}
export class VFlowContainer extends FlowContainer {constructor(){super(true,true)}}

type SeparatorStyle={separation?:number;separator?:FlatBox;themeType?:string}
export abstract class Separator extends Control {
  #style:SeparatorStyle
  constructor(private readonly vertical=false){
    super()
    this.#style={themeType:vertical?'VSeparator':'HSeparator'}
  }
  get gdmini_ui(){return this.#style}
  set gdmini_ui(style:SeparatorStyle){
    this.#style={themeType:this.#style.themeType,...style}
    this[invalidateMinSize]()
  }
  get_minimum_size(){
    const gap=this.#style.separation??4
    return this.vertical?new Vector2(gap,3):new Vector2(3,gap)
  }
  drawCommands(transform:Affine,out:DrawCommand[]){
    const {x:w,y:h}=this.size
    const style=this.#style.separator
    const [l,t,r,b]=style?.margins??[0,0,0,0]
    const width=this.vertical?Math.max(1,l+r):w,height=this.vertical?h:Math.max(1,t+b)
    const m=compose(transform,[1,0,0,1,Math.trunc((w-width)/2),Math.trunc((h-height)/2)])
    if(style)drawBox(out,m,new Vector2(width,height),style)
    else{
      // The default Theme uses a 1 px StyleBoxLine with both ends grown by 1.
      const size=this.vertical?new Vector2(1,Math.trunc(h)+2):new Vector2(Math.trunc(w)+2,1)
      drawBox(out,compose(m,[1,0,0,1,this.vertical?0:-1,this.vertical?-1:0]),size,
        {margins:[0,0,0,0],color:[.5,.5,.5,1]})
    }
  }
}
export class HSeparator extends Separator {constructor(){super(false)}}
export class VSeparator extends Separator {constructor(){super(true)}}

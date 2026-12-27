import {Resource,cloneResourceInfo} from './resource.js'
import {Color,Vector2} from './value.js'
import {hostFont,paintRun,type FontData,type FontRun,type RGBA,type TextStyle} from './font.js'
import type {Affine,DrawCommand} from './ports.js'

type Font=Resource&{readonly tables:readonly FontData[]}
type Offset=readonly [number,number]
type Outline={size:number;color:RGBA}
type Shadow=Outline&{offset:Offset}
type Values={
  line_spacing:number;paragraph_spacing:number;font_size:number;font_color:RGBA
  outline_size:number;outline_color:RGBA;shadow_size:number;shadow_color:RGBA;shadow_offset:Offset
  outlines:Outline[];shadows:Shadow[]
}
export type LabelFonts=readonly (readonly [path:string,table:FontData])[]
type Layer={color:RGBA;outline:number;x:number;y:number;font?:FontData}
export const resolveLabel=/* @__PURE__ */Symbol('resolve label settings')
const black:RGBA=[0,0,0,1]
const white:RGBA=[1,1,1,1]
function newOutline():Outline{return {size:0,color:black}}
function newShadow():Shadow{return {size:0,color:black,offset:[1,1]}}
function resize<T>(items:T[],count:number,create:()=>T){
  if(count===items.length||count<0||!Number.isSafeInteger(count))return false
  while(items.length<count)items.push(create())
  items.length=count
  return true
}
function move<T>(items:T[],from:number,to:number){
  if(!items[from]||to<0||to>items.length)return false
  // Godot takes an insertion position in the original array.
  items.splice(to,0,items[from])
  items.splice(to<from?from+1:from,1)
  return true
}
function same(a:readonly number[],b:readonly number[]){return a.every((x,i)=>b[i]===x)}
function rgba(c:Color):RGBA{return [c.r,c.g,c.b,c.a]}

export class LabelSettings extends Resource {
  readonly #v:Values
  #font:Font|null=null
  readonly #fontChanged=()=>this.emit_changed()
  constructor(path='',values?:Values,font:Font|null=null){
    super(path)
    this.#v=values??{line_spacing:3,paragraph_spacing:0,font_size:16,font_color:white,
      outline_size:0,outline_color:white,shadow_size:1,shadow_color:[0,0,0,0],shadow_offset:[1,1],
      outlines:[],shadows:[]}
    this.font=font
  }
  override duplicate(_deep=false){
    const v=this.#v,copy=new LabelSettings('',{...v,outlines:v.outlines.map(x=>({...x})),shadows:v.shadows.map(x=>({...x}))},this.#font)
    cloneResourceInfo(this,copy)
    return copy
  }
  #assign<K extends Exclude<keyof Values,'outlines'|'shadows'>>(key:K,value:Values[K]){
    const old=this.#v[key]
    if(old===value||typeof old!=='number'&&typeof value!=='number'&&same(old,value))return
    this.#v[key]=value
    this.emit_changed()
  }
  get line_spacing(){return this.#v.line_spacing}
  set line_spacing(v:number){this.#assign('line_spacing',Math.fround(v))}
  get paragraph_spacing(){return this.#v.paragraph_spacing}
  set paragraph_spacing(v:number){this.#assign('paragraph_spacing',Math.fround(v))}
  get font(){return this.#font}
  set font(v:Font|null){
    if(v===this.#font)return
    this.#font?.changed.disconnect(this.#fontChanged)
    this.#font=v
    v?.changed.connect(this.#fontChanged)
    this.emit_changed()
  }
  get font_size(){return this.#v.font_size}
  set font_size(v:number){this.#assign('font_size',Math.trunc(v))}
  get font_color(){return new Color(...this.#v.font_color)}
  set font_color(c:Color){this.#assign('font_color',rgba(c))}
  get outline_size(){return this.#v.outline_size}
  set outline_size(v:number){this.#assign('outline_size',Math.trunc(v))}
  get outline_color(){return new Color(...this.#v.outline_color)}
  set outline_color(c:Color){this.#assign('outline_color',rgba(c))}
  get shadow_size(){return this.#v.shadow_size}
  set shadow_size(v:number){this.#assign('shadow_size',Math.trunc(v))}
  get shadow_color(){return new Color(...this.#v.shadow_color)}
  set shadow_color(c:Color){this.#assign('shadow_color',rgba(c))}
  get shadow_offset(){return new Vector2(...this.#v.shadow_offset)}
  set shadow_offset(v:Vector2){this.#assign('shadow_offset',[v.x,v.y])}
  get stacked_outline_count(){return this.#v.outlines.length}
  set stacked_outline_count(v:number){if(resize(this.#v.outlines,v,newOutline))this.emit_changed()}
  get stacked_shadow_count(){return this.#v.shadows.length}
  set stacked_shadow_count(v:number){if(resize(this.#v.shadows,v,newShadow))this.emit_changed()}
  set_line_spacing(v:number){this.line_spacing=v}
  get_line_spacing(){return this.line_spacing}
  set_paragraph_spacing(v:number){this.paragraph_spacing=v}
  get_paragraph_spacing(){return this.paragraph_spacing}
  set_font(v:Font|null){this.font=v}
  get_font(){return this.font}
  set_font_size(v:number){this.font_size=v}
  get_font_size(){return this.font_size}
  set_font_color(v:Color){this.font_color=v}
  get_font_color(){return this.font_color}
  set_outline_size(v:number){this.outline_size=v}
  get_outline_size(){return this.outline_size}
  set_outline_color(v:Color){this.outline_color=v}
  get_outline_color(){return this.outline_color}
  set_shadow_size(v:number){this.shadow_size=v}
  get_shadow_size(){return this.shadow_size}
  set_shadow_color(v:Color){this.shadow_color=v}
  get_shadow_color(){return this.shadow_color}
  set_shadow_offset(v:Vector2){this.shadow_offset=v}
  get_shadow_offset(){return this.shadow_offset}
  set_stacked_outline_count(v:number){this.stacked_outline_count=v}
  get_stacked_outline_count(){return this.stacked_outline_count}
  set_stacked_shadow_count(v:number){this.stacked_shadow_count=v}
  get_stacked_shadow_count(){return this.stacked_shadow_count}
  add_stacked_outline(index=-1){
    const items=this.#v.outlines
    if(index<=items.length){items.splice(index<0?items.length:index,0,newOutline());this.emit_changed()}
  }
  add_stacked_shadow(index=-1){
    const items=this.#v.shadows
    if(index<=items.length){items.splice(index<0?items.length:index,0,newShadow());this.emit_changed()}
  }
  move_stacked_outline(from:number,to:number){if(move(this.#v.outlines,from,to))this.emit_changed()}
  move_stacked_shadow(from:number,to:number){if(move(this.#v.shadows,from,to))this.emit_changed()}
  remove_stacked_outline(index:number){if(index>=0&&this.#v.outlines.splice(index,1).length)this.emit_changed()}
  remove_stacked_shadow(index:number){if(index>=0&&this.#v.shadows.splice(index,1).length)this.emit_changed()}
  #width(item:Outline|undefined,value:number){
    if(item&&item.size!==value){item.size=Math.trunc(value);this.emit_changed()}
  }
  #color(item:Outline|undefined,value:Color){
    const c=rgba(value)
    if(item&&!same(item.color,c)){item.color=c;this.emit_changed()}
  }
  set_stacked_outline_size(index:number,size:number){this.#width(this.#v.outlines[index],size)}
  get_stacked_outline_size(index:number){return this.#v.outlines[index]?.size??0}
  set_stacked_outline_color(index:number,color:Color){this.#color(this.#v.outlines[index],color)}
  get_stacked_outline_color(index:number){return new Color(...this.#v.outlines[index]?.color??black)}
  set_stacked_shadow_outline_size(index:number,size:number){this.#width(this.#v.shadows[index],size)}
  get_stacked_shadow_outline_size(index:number){return this.#v.shadows[index]?.size??0}
  set_stacked_shadow_color(index:number,color:Color){this.#color(this.#v.shadows[index],color)}
  get_stacked_shadow_color(index:number){return new Color(...this.#v.shadows[index]?.color??black)}
  set_stacked_shadow_offset(index:number,offset:Vector2){
    const item=this.#v.shadows[index],next:Offset=[offset.x,offset.y]
    if(item&&!same(item.offset,next)){item.offset=next;this.emit_changed()}
  }
  get_stacked_shadow_offset(index:number){return new Vector2(...this.#v.shadows[index]?.offset??[0,0])}
  [resolveLabel](style:TextStyle&{labelFonts?:LabelFonts}){
    const v=this.#v,size=v.font_size,path=this.#font?.resource_path??''
    const tables=style.labelFonts?.filter(([p])=>p===path).map(([,t])=>t)??[]
    if(this.#font)tables.push(...this.#font.tables)
    else if(style.font)tables.push(style.font)
    const font=tables.find(t=>t.size===size)??tables[0]??hostFont
    const layers:Layer[]=[]
    function layer(color:RGBA,outline:number,x=0,y=0){
      if(!color[3])return
      const table=outline>0?tables.find(t=>t.size===size&&t.outlineSize===outline&&t.outline):font
      layers.push({color,outline,x,y,font:table})
    }
    function shadow(color:RGBA,size:number,[x,y]:Offset){
      if(size>0)layer(color,size,x,y)
      layer(color,0,x,y)
    }
    shadow(v.shadow_color,v.shadow_size,v.shadow_offset)
    for(let i=v.shadows.length-1;i>=0;i--){
      const s=v.shadows[i]
      shadow(s.color,s.size,s.offset)
    }
    let stroke=v.outlines.reduce((n,s)=>n+Math.max(0,s.size),v.outline_size)
    for(let i=v.outlines.length-1;i>=0;i--){
      const s=v.outlines[i]
      if(s.size>0){layer(s.color,stroke);stroke-=s.size}
    }
    if(v.outline_size>0)layer(v.outline_color,v.outline_size)
    return {...style,font,font_size:size,font_color:v.font_color,
      line_spacing:Math.trunc(v.line_spacing),paragraph_spacing:Math.trunc(v.paragraph_spacing),layers}
  }
}

export function paintLabelLayers(layers:readonly Layer[],out:DrawCommand[],matrix:Affine,font:FontData,run:FontRun,
  x:number,y:number,count:number,size:number){
  for(const layer of layers){
    const {color,outline}=layer,left=x+layer.x,top=y+layer.y
    if(layer.font||run[2][0]?.[0]<0){
      paintRun(out,matrix,layer.font??font,run,left,top,color,outline>0,count,size,outline)
      continue
    }
    // A runtime-only radius has no TextServer mask. Approximate its stroke
    // using the baked fill at evenly spaced offsets, including strict exports.
    const radius=Math.min(32,outline),steps=Math.max(8,Math.ceil(radius*Math.PI*2))
    for(let i=0;i<steps;i++){
      const angle=i*Math.PI*2/steps
      paintRun(out,matrix,font,run,left+Math.round(Math.cos(angle)*radius),top+Math.round(Math.sin(angle)*radius),color,false,count,size)
    }
  }
}

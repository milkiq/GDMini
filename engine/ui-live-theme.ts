import {Color,markPacked} from './value.js'
import {Resource} from './resource.js'
import {StyleBox,StyleBoxFlat} from './ui-stylebox.js'

type Item=Color|number|StyleBox
type Fields=Map<string,Item>
type Table=Map<string,Fields>
type Entry=[category:number,kind:string,name:string,value:number|[number,number,number,number]|StyleBox]
type Source={scale:number;size:number;entries:Entry[];variations:[string,string][]}
const categories=[5,3,0,1] as const
const names=(values:Iterable<string>)=>markPacked(Array.from(values),34)
const check=(group:number)=>
  {if(!categories.includes(group as typeof categories[number]))throw RangeError('Expected a color, constant, font size or style box')}
const copyData=/* @__PURE__ */Symbol('copy theme data')
export const collectTheme=/* @__PURE__ */Symbol('collect theme items')
export type ThemeData={
  values:Map<string,number|readonly [number,number,number,number]>
  boxes:Map<string,StyleBox>
  size:number
  scale:number
}

export class Theme extends Resource {
  #items=new Map<number,Table>()
  #variants=new Map<string,string>()
  #added=new Set<string>()
  #styles=new Map<StyleBox,number>()
  #size=-1
  #scale=0
  #missing?:StyleBoxFlat
  readonly #boxChanged=()=>this.emit_changed()
  constructor(path='',source?:Source){
    super(path)
    for(const i of categories)this.#items.set(i,new Map())
    if(source){
      this.#scale=source.scale
      this.#size=source.size
      for(const [name,base] of source.variations)this.#variants.set(name,base)
      for(const [group,kind,name,value] of source.entries)
        this.#put(group,kind,name,Array.isArray(value)?new Color(...value):value)
    }
  }
  get default_base_scale(){return this.#scale}
  set default_base_scale(v:number){this.#scale=Math.fround(v);this.emit_changed()}
  set_default_base_scale(v:number){this.default_base_scale=v}
  get_default_base_scale(){return this.#scale}
  has_default_base_scale(){return this.#scale>0}
  get default_font_size(){return this.#size}
  set default_font_size(v:number){this.#size=Math.trunc(v);this.emit_changed()}
  set_default_font_size(v:number){this.default_font_size=v}
  get_default_font_size(){return this.#size}
  has_default_font_size(){return this.#size>0}
  #retain(box:StyleBox){
    const n=this.#styles.get(box)??0
    if(!n)box.changed.connect(this.#boxChanged)
    this.#styles.set(box,n+1)
  }
  #release(box:StyleBox){
    const n=this.#styles.get(box)??0
    if(n>1)this.#styles.set(box,n-1)
    else{this.#styles.delete(box);box.changed.disconnect(this.#boxChanged)}
  }
  #put(group:number,kind:string,name:string,value:Item){
    check(group)
    if(group===0?!(value instanceof Color):group===5?!(value instanceof StyleBox):!Number.isInteger(value))
      throw TypeError('Invalid theme item type')
    const table=this.#items.get(group)!
    let row=table.get(kind)
    if(!row)table.set(kind,row=new Map())
    const old=row.get(name)
    if(value instanceof StyleBox)this.#retain(value)
    if(old instanceof StyleBox)this.#release(old)
    row.set(name,value)
  }
  set_theme_item(group:number,name:string,kind:string,value:Item){
    this.#put(group,kind,name,value)
    this.emit_changed()
  }
  get_theme_item(group:number,name:string,kind:string):Item{
    check(group)
    const value=this.#items.get(group)?.get(kind)?.get(name)
    if(value!==undefined&&(group!==3||Number(value)>0))return value
    if(group===0)return new Color()
    if(group===3)return this.#size>0?this.#size:16
    if(group===5)return this.#missing??=new StyleBoxFlat('',{content:[4,4,4,4],widths:[2,2,2,2],
      fill:[1,.365,.365,1],center:false,detail:1})
    return 0
  }
  has_theme_item(group:number,name:string,kind:string){
    check(group)
    const value=this.#items.get(group)?.get(kind)?.get(name)
    return group===3?this.#size>0||Number(value)>0:value!==undefined
  }
  rename_theme_item(group:number,from:string,to:string,kind:string){
    check(group)
    const row=this.#items.get(group)?.get(kind)
    if(!row||!row.has(from)||row.has(to))return
    row.set(to,row.get(from)!)
    row.delete(from)
    this.emit_changed()
  }
  clear_theme_item(group:number,name:string,kind:string){
    check(group)
    const row=this.#items.get(group)?.get(kind),value=row?.get(name)
    if(!row||value===undefined)return
    if(value instanceof StyleBox)this.#release(value)
    row.delete(name)
    this.emit_changed()
  }
  get_theme_item_list(group:number,kind:string){
    check(group)
    return names(this.#items.get(group)?.get(kind)?.keys()??[])
  }
  get_theme_item_type_list(group:number){
    check(group)
    return names(this.#items.get(group)!.keys())
  }
  set_color(name:string,kind:string,value:Color){this.set_theme_item(0,name,kind,value)}
  get_color(name:string,kind:string){return this.get_theme_item(0,name,kind) as Color}
  has_color(name:string,kind:string){return this.has_theme_item(0,name,kind)}
  rename_color(from:string,to:string,kind:string){this.rename_theme_item(0,from,to,kind)}
  clear_color(name:string,kind:string){this.clear_theme_item(0,name,kind)}
  get_color_list(kind:string){return this.get_theme_item_list(0,kind)}
  get_color_type_list(){return this.get_theme_item_type_list(0)}
  set_constant(name:string,kind:string,value:number){this.set_theme_item(1,name,kind,value)}
  get_constant(name:string,kind:string){return this.get_theme_item(1,name,kind) as number}
  has_constant(name:string,kind:string){return this.has_theme_item(1,name,kind)}
  rename_constant(from:string,to:string,kind:string){this.rename_theme_item(1,from,to,kind)}
  clear_constant(name:string,kind:string){this.clear_theme_item(1,name,kind)}
  get_constant_list(kind:string){return this.get_theme_item_list(1,kind)}
  get_constant_type_list(){return this.get_theme_item_type_list(1)}
  set_font_size(name:string,kind:string,value:number){this.set_theme_item(3,name,kind,value)}
  get_font_size(name:string,kind:string){return this.get_theme_item(3,name,kind) as number}
  has_font_size(name:string,kind:string){return this.has_theme_item(3,name,kind)}
  rename_font_size(from:string,to:string,kind:string){this.rename_theme_item(3,from,to,kind)}
  clear_font_size(name:string,kind:string){this.clear_theme_item(3,name,kind)}
  get_font_size_list(kind:string){return this.get_theme_item_list(3,kind)}
  get_font_size_type_list(){return this.get_theme_item_type_list(3)}
  set_stylebox(name:string,kind:string,value:StyleBox){this.set_theme_item(5,name,kind,value)}
  get_stylebox(name:string,kind:string){return this.get_theme_item(5,name,kind) as StyleBox}
  has_stylebox(name:string,kind:string){return this.has_theme_item(5,name,kind)}
  rename_stylebox(from:string,to:string,kind:string){this.rename_theme_item(5,from,to,kind)}
  clear_stylebox(name:string,kind:string){this.clear_theme_item(5,name,kind)}
  get_stylebox_list(kind:string){return this.get_theme_item_list(5,kind)}
  get_stylebox_type_list(){return this.get_theme_item_type_list(5)}
  set_type_variation(name:string,base:string){
    if(!name||!base)return
    let ancestor=base
    while(ancestor){
      if(ancestor===name)throw RangeError('Cyclic theme variation')
      ancestor=this.#variants.get(ancestor)??''
    }
    this.#variants.set(name,base)
    this.emit_changed()
  }
  is_type_variation(name:string,base:string){return this.#variants.get(name)===base}
  clear_type_variation(name:string){if(this.#variants.delete(name))this.emit_changed()}
  get_type_variation_base(name:string){return this.#variants.get(name)??''}
  get_type_variation_list(base:string){
    const result:string[]=[]
    for(const name of this.#variants.keys()){
      const seen=new Set<string>()
      for(let key=this.#variants.get(name);key&&!seen.has(key);key=this.#variants.get(key)){
        if(key===base){result.push(name);break}
        seen.add(key)
      }
    }
    return names(result)
  }
  get_type_list(){
    const result=new Set(this.#added)
    for(const items of this.#items.values())for(const kind of items.keys())result.add(kind)
    for(const kind of this.#variants.keys())result.add(kind)
    return names(result)
  }
  add_type(kind:string){
    if(!kind)return
    this.#added.add(kind)
    for(const table of this.#items.values())if(!table.has(kind))table.set(kind,new Map())
    this.emit_changed()
  }
  remove_type(kind:string){
    this.#added.delete(kind)
    for(const table of this.#items.values()){
      for(const item of table.get(kind)?.values()??[])if(item instanceof StyleBox)this.#release(item)
      table.delete(kind)
    }
    this.#variants.delete(kind)
    this.emit_changed()
  }
  rename_type(from:string,to:string){
    if(!to||this.get_type_list().includes(to))return
    if(this.#added.delete(from))this.#added.add(to)
    for(const table of this.#items.values())if(table.has(from)){
      table.set(to,table.get(from)!)
      table.delete(from)
    }
    if(this.#variants.has(from)){
      this.#variants.set(to,this.#variants.get(from)!)
      this.#variants.delete(from)
    }
    for(const [name,base] of this.#variants)if(base===from)this.#variants.set(name,to)
    this.emit_changed()
  }
  clear(){
    for(const box of this.#styles.keys())box.changed.disconnect(this.#boxChanged)
    this.#styles.clear()
    for(const table of this.#items.values())table.clear()
    this.#variants.clear()
    this.#added.clear()
    this.emit_changed()
  }
  [copyData](source:Theme,deep:boolean){
    if(source===this)return
    if(source.has_default_font_size())this.#size=source.#size
    if(source.has_default_base_scale())this.#scale=source.#scale
    const boxes=new Map<StyleBox,StyleBox>()
    for(const [group,table] of source.#items){
      for(const [kind,row] of table){
        if(!this.#items.get(group)!.has(kind))this.#items.get(group)!.set(kind,new Map())
        for(const [name,item] of row){
          if(deep&&item instanceof StyleBox&&(!item.resource_path||item.resource_path.includes('::'))){
            if(!boxes.has(item))boxes.set(item,item.duplicate(true) as StyleBox)
            this.#put(group,kind,name,boxes.get(item)!)
          }else this.#put(group,kind,name,item)
        }
      }
    }
    for(const kind of source.#added)this.#added.add(kind)
    for(const [kind,base] of source.#variants){
      let ancestor=base
      while(ancestor&&ancestor!==kind)ancestor=this.#variants.get(ancestor)??''
      if(!ancestor)this.#variants.set(kind,base)
    }
  }
  merge_with(other:Theme){this[copyData](other,false);this.emit_changed()}
  override duplicate(deep=false){
    const result=new Theme()
    result[copyData](this,deep)
    return result
  }
  [collectTheme](kinds:readonly string[],result:ThemeData){
    if(result.size<=0&&this.#size>0)result.size=this.#size
    if(result.scale<=0&&this.#scale>0)result.scale=this.#scale
    for(const kind of kinds)for(const [group,table] of this.#items){
      const row=table.get(kind)
      if(!row)continue
      for(const [name,item] of row){
        if(item instanceof StyleBox){
          if(!result.boxes.has(name))result.boxes.set(name,item)
          continue
        }
        const key=(group===0?'color:':group===1?'constant:':'size:')+name
        if(!result.values.has(key))result.values.set(key,item instanceof Color?[item.r,item.g,item.b,item.a]:item)
      }
    }
  }
}

const bases:Record<string,string>={
  ColorPicker:'VBoxContainer',ColorPickerButton:'Button',
  CheckButton:'Button',CheckBox:'Button',OptionButton:'Button',MenuButton:'Button',Button:'BaseButton',TextureButton:'BaseButton',
  HBoxContainer:'BoxContainer',VBoxContainer:'BoxContainer',HFlowContainer:'FlowContainer',VFlowContainer:'FlowContainer',
  HSlider:'Slider',VSlider:'Slider',HScrollBar:'ScrollBar',VScrollBar:'ScrollBar',HSeparator:'Separator',VSeparator:'Separator',
  ProgressBar:'Range',TextureProgressBar:'Range',Slider:'Range',ScrollBar:'Range'
}
export function themeData(chain:readonly Theme[],kind:string,variation=''):ThemeData{
  const kinds:string[]=[]
  while(variation&&!kinds.includes(variation)&&variation!==kind){
    kinds.push(variation)
    variation=chain.map(t=>t.get_type_variation_base(variation)).find(Boolean)??''
  }
  let type=kind
  while(type&&!kinds.includes(type)){
    kinds.push(type)
    if(type==='Control')break
    type=Object.prototype.hasOwnProperty.call(bases,type)?bases[type]:
      type!=='Container'&&type.endsWith('Container')?'Container':'Control'
  }
  const result:ThemeData={values:new Map(),boxes:new Map(),size:-1,scale:0}
  for(const theme of chain)theme[collectTheme](kinds,result)
  return result
}

import {GDObject,alive,defer,dispose} from './object.js'
import {typedArray} from './collection-tags.js'
import {Color,Rect2} from './value.js'
import type {Texture} from './ports.js'
import type {Tree} from './ui-tree.js'

export const cells=/* @__PURE__ */Symbol('treeCells')
export const children=/* @__PURE__ */Symbol('treeChildren')
export const resizeCells=/* @__PURE__ */Symbol('resizeTreeCells')
export const dirty=/* @__PURE__ */Symbol('invalidateTree')
export const detach=/* @__PURE__ */Symbol('detachTreeItem')
export const changeSelection=/* @__PURE__ */Symbol('selectTreeCell')
export const collapse=/* @__PURE__ */Symbol('collapseTreeItem')
const white=/* @__PURE__ */new Color(1,1,1)
type CellButton={texture:Texture;id:number;disabled:boolean;tooltip:string;description:string;color:Color}
export type Cell={
  text:string;description:string;suffix:string;tooltip:string;align:number;mode:number;metadata:unknown
  icon:Texture|null;overlay:Texture|null;region:Rect2;maxWidth:number;tint:Color;overrun:number
  checked:boolean;indeterminate:boolean;selectable:boolean;selected:boolean;editable:boolean;expand:boolean
  fg?:Color;bg?:Color;outline?:boolean;buttons:CellButton[]
  min:number;max:number;step:number;expr:boolean;value:number
}
function cell():Cell{
  return {text:'',description:'',suffix:'',tooltip:'',align:0,mode:0,metadata:null,
    icon:null,overlay:null,region:new Rect2(),maxWidth:0,tint:white,overrun:3,
    checked:false,indeterminate:false,selectable:true,selected:false,editable:false,expand:false,
    buttons:[],min:0,max:100,step:1,expr:false,value:0}
}

// TreeItem is an Object owned by its Tree, never a child in the SceneTree.
// A detached subtree remains valid until it is freed or added to another row.
export class TreeItem extends GDObject {
  readonly [cells]:Cell[]=[]
  readonly [children]:TreeItem[]=[]
  #tree:Tree|null
  #parent:TreeItem|null=null
  #collapsed=false
  #visible=true
  #height=0
  #accept=true
  disable_folding=false
  constructor(tree:Tree|null=null){
    super()
    this.#tree=tree
    this[resizeCells](tree?.columns??1)
  }
  override [defer](fn:()=>void){if(this.#tree)this.#tree[defer](fn);else super[defer](fn)}
  [resizeCells](count:number){
    const columns=this[cells]
    while(columns.length<count)columns.push(cell())
    columns.length=count
  }
  #dirty(){this.#tree?.[dirty]()}
  #moveTree(tree:Tree|null){
    if(tree===this.#tree)return
    this.#tree?.[detach](this)
    this.#tree=tree
    if(tree)this[resizeCells](tree.columns)
    for(const child of this[children])child.#moveTree(tree)
  }
  free(){
    if(!this[alive])return
    if(this.#parent)this.#parent.remove_child(this)
    else this.#moveTree(null)
    for(const child of this[children]){child.#parent=null;child.free()}
    this[children].length=0
    this[dispose]()
  }
  get_tree(){return this.#tree}
  get_parent():TreeItem|null{return this.#parent}
  get_child_count(){return this[children].length}
  get_children(){return typedArray(this[children].slice(),'TreeItem')}
  get_first_child():TreeItem|null{return this[children][0]??null}
  get_child(i:number):TreeItem|null{return this[children][i<0?this.get_child_count()+i:i]??null}
  get_index(){return this.#parent?this.#parent[children].indexOf(this):0}
  get_next():TreeItem|null{return this.#parent?.[children][this.get_index()+1]??null}
  get_prev():TreeItem|null{return this.#parent?.[children][this.get_index()-1]??null}
  create_child(index=-1){
    const item=new TreeItem(this.#tree)
    this.#insert(item,index)
    return item
  }
  #insert(child:TreeItem,index:number){
    child.#parent=this
    child.#moveTree(this.#tree)
    this[children].splice(index<0?this.get_child_count():index,0,child)
    this.#dirty()
  }
  #contains(node:TreeItem|null){
    while(node){if(node===this)return true;node=node.#parent}
    return false
  }
  add_child(item:TreeItem){
    if(item&&item[alive]&&!item.#tree&&!item.#parent&&!item.#contains(this))this.#insert(item,-1)
  }
  remove_child(item:TreeItem){
    if(!item||item.#parent!==this)return
    this[children].splice(item.get_index(),1)
    item.#parent=null
    item.#moveTree(null)
    this.#dirty()
  }
  #move(target:TreeItem,after:number){
    const parent=target?.get_parent()
    if(!parent||this===target||this.#tree?.get_root()===this||this.#contains(parent))return
    if(this.#parent){
      this.#parent[children].splice(this.get_index(),1)
      this.#dirty()
    }
    parent.#insert(this,target.get_index()+after)
  }
  move_before(item:TreeItem){this.#move(item,0)}
  move_after(item:TreeItem){this.#move(item,1)}
  #next(wrap:boolean,visible:boolean):TreeItem|null{
    if((!visible||!this.collapsed)&&this.get_child_count())return this.get_first_child()
    for(let n:TreeItem|null=this;n;n=n.get_parent()){
      const next=n.get_next()
      if(next)return next
    }
    return wrap?this.#tree?.get_root()??null:null
  }
  #prev(wrap:boolean,visible:boolean):TreeItem|null{
    let item=this.get_prev()
    if(!item){
      if(this.#parent&&!(this.#tree?.hide_root&&this.#parent===this.#tree.get_root()))return this.#parent
      if(!wrap)return null
      item=this.#tree?.get_root()??null
    }
    while(item&&(!visible||!item.collapsed)&&item.get_child_count())item=item.get_child(-1)
    return item
  }
  get_next_in_tree(wrap=false){return this.#next(wrap,false)}
  get_prev_in_tree(wrap=false){return this.#prev(wrap,false)}
  #visibleNeighbor(forward:boolean,wrap:boolean):TreeItem|null{
    let n:TreeItem|null=this
    do{
      n=forward?n.#next(false,true):n.#prev(false,true)
      if(!n&&wrap){n=forward?this.#tree?.get_root()??null:this.#prev(true,true);wrap=false}
    }while(n&&!n.is_visible_in_tree())
    return n
  }
  get_next_visible(wrap=false){return this.#visibleNeighbor(true,wrap)}
  get_prev_visible(wrap=false){return this.#visibleNeighbor(false,wrap)}
  get collapsed(){return this.#collapsed}
  set collapsed(v:boolean){this.set_collapsed(v)}
  set_collapsed(v:boolean){
    if(!this.#tree||v===this.#collapsed)return
    this.#collapsed=v
    this.#dirty()
    this.#tree[collapse](this,this.#contains(this.#tree.get_selected()))
  }
  is_collapsed(){return this.#collapsed}
  set_collapsed_recursive(v:boolean){
    this.set_collapsed(v)
    for(const child of this[children])child.set_collapsed_recursive(v)
  }
  is_any_collapsed(only_visible=false):boolean{
    if(only_visible&&!this.is_visible_in_tree())return false
    return this[children].some(n=>this.collapsed&&(!only_visible||n.visible)||n.is_any_collapsed(only_visible))
  }
  uncollapse_tree(){for(let p:TreeItem|null=this;p;p=p.#parent)p.collapsed=false}
  get visible(){return this.#visible}
  set visible(v:boolean){this.set_visible(v)}
  is_visible(){return this.visible}
  set_visible(v:boolean){
    if(v===this.#visible)return
    this.#visible=v
    if(!v)this[cells].forEach((c,i)=>{if(c.selected)this.deselect(i)})
    this.#dirty()
  }
  is_visible_in_tree():boolean{
    for(let p:TreeItem|null=this;p;p=p.#parent)if(!p.visible)return false
    return true
  }
  set_disable_folding(v:boolean){this.disable_folding=v}
  is_folding_disabled(){return this.disable_folding}
  set_accept_children(v:boolean){this.#accept=v}
  is_accepting_children(){return this.#accept}
  get custom_minimum_height(){return this.#height}
  set custom_minimum_height(v:number){this.#height=v;this.#dirty()}
  set_custom_minimum_height(v:number){this.custom_minimum_height=v}
  get_custom_minimum_height(){return this.#height}
  #set(i:number,props:Partial<Cell>){
    const c=this[cells][i]
    if(c){Object.assign(c,props);this.#dirty()}
  }
  set_cell_mode(i:number,mode:number){
    if(this.get_cell_mode(i)===mode)return
    this.#set(i,{mode,text:'',icon:null,maxWidth:0,min:0,max:100,step:1,value:0,checked:false})
  }
  get_cell_mode(i:number){return this[cells][i]?.mode??0}
  set_text(i:number,text:string){
    if(this.get_text(i)===text)return
    this.#set(i,{text})
    if(this.get_cell_mode(i)===2){
      const values=text.split(',').map((s,index)=>{const id=s.split(':')[1];return id?parseInt(id,10)||0:index})
      this.#set(i,{min:Math.min(...values),max:Math.max(...values),step:0})
    }
  }
  get_text(i:number){return this[cells][i]?.text??''}
  set_suffix(i:number,suffix:string){this.#set(i,{suffix})}
  get_suffix(i:number){return this[cells][i]?.suffix??''}
  set_description(i:number,description:string){this.#set(i,{description})}
  get_description(i:number){return this[cells][i]?.description??''}
  set_tooltip_text(i:number,tooltip:string){this.#set(i,{tooltip})}
  get_tooltip_text(i:number){return this[cells][i]?.tooltip??''}
  set_metadata(i:number,metadata:unknown){this.#set(i,{metadata})}
  get_metadata(i:number){return this[cells][i]?.metadata??null}
  set_text_alignment(i:number,align:number){this.#set(i,{align})}
  get_text_alignment(i:number){return this[cells][i]?.align??0}
  set_text_overrun_behavior(i:number,overrun:number){this.#set(i,{overrun})}
  get_text_overrun_behavior(i:number){return this[cells][i]?.overrun??3}
  set_expand_right(i:number,expand:boolean){this.#set(i,{expand})}
  get_expand_right(i:number){return !!this[cells][i]?.expand}
  set_icon(i:number,icon:Texture|null){this.#set(i,{icon})}
  get_icon(i:number){return this[cells][i]?.icon??null}
  set_icon_overlay(i:number,overlay:Texture|null){this.#set(i,{overlay})}
  get_icon_overlay(i:number){return this[cells][i]?.overlay??null}
  set_icon_region(i:number,region:Rect2){this.#set(i,{region})}
  get_icon_region(i:number){return this[cells][i]?.region??new Rect2()}
  set_icon_max_width(i:number,maxWidth:number){this.#set(i,{maxWidth})}
  get_icon_max_width(i:number){return this[cells][i]?.maxWidth??0}
  set_icon_modulate(i:number,tint:Color){this.#set(i,{tint})}
  get_icon_modulate(i:number){return this[cells][i]?.tint??white}
  set_custom_color(i:number,fg:Color){this.#set(i,{fg})}
  get_custom_color(i:number){return this[cells][i]?.fg??new Color()}
  clear_custom_color(i:number){this.#set(i,{fg:undefined})}
  set_custom_bg_color(i:number,bg:Color,outline=false){this.#set(i,{bg,outline})}
  get_custom_bg_color(i:number){return this[cells][i]?.bg??new Color()}
  clear_custom_bg_color(i:number){this.#set(i,{bg:undefined})}
  set_range_config(i:number,min:number,max:number,step:number,expr=false){this.#set(i,{min,max,step,expr})}
  get_range_config(i:number){
    const {min,max,step,expr}=this[cells][i]??cell()
    return new Map<string,number|boolean>([['min',min],['max',max],['step',step],['expr',expr]])
  }
  set_range(i:number,v:number){
    const c=this[cells][i]
    if(c)this.#set(i,{value:Math.min(c.max,Math.max(c.min,c.step>0?Math.floor(v/c.step+.5)*c.step:v))})
  }
  get_range(i:number){return this[cells][i]?.value??0}
  set_checked(i:number,checked:boolean){
    if(this.is_checked(i)!==checked)this.#set(i,{checked,indeterminate:false})
  }
  is_checked(i:number){return !!this[cells][i]?.checked}
  set_indeterminate(i:number,indeterminate:boolean){
    if(this.is_indeterminate(i)!==indeterminate)this.#set(i,{indeterminate,checked:false})
  }
  is_indeterminate(i:number){return !!this[cells][i]?.indeterminate}
  propagate_check(i:number,emit=true){
    if(!this[cells][i])return
    const value=this.is_checked(i)
    const notify=(n:TreeItem)=>{if(emit)this.#tree?.check_propagated_to_item.emit(n,i)}
    const descend=(n:TreeItem)=>{
      notify(n)
      for(const child of n[children]){child.set_checked(i,value);descend(child)}
    }
    descend(this)
    for(let p=this.#parent;p;p=p.#parent){
      const any=p[children].some(n=>n.is_checked(i))
      if(p[children].some(n=>n.is_indeterminate(i)||any!==n.is_checked(i)))p.set_indeterminate(i,true)
      else if(!any&&p.is_indeterminate(i))p.set_indeterminate(i,false)
      else p.set_checked(i,any)
      notify(p)
    }
  }
  set_editable(i:number,editable:boolean){this.#set(i,{editable})}
  is_editable(i:number){return !!this[cells][i]?.editable}
  set_selectable(i:number,selectable:boolean){this.#set(i,{selectable})}
  is_selectable(i:number){return !!this[cells][i]?.selectable}
  is_selected(i:number){return this.is_selectable(i)&&this[cells][i].selected}
  select(i:number,cursor=true){if(this[cells][i])this.#tree?.[changeSelection](this,i,true,cursor)}
  deselect(i:number){if(this[cells][i])this.#tree?.[changeSelection](this,i,false,true)}
  clear_buttons(){for(const c of this[cells])c.buttons.length=0;this.#dirty()}
  add_button(i:number,texture:Texture,id=-1,disabled=false,tooltip='',description=''){
    const list=this[cells][i]?.buttons
    if(!list||!texture)return
    list.push({texture,id:id<0?list.length:id,disabled,tooltip,description,color:white})
    this.#dirty()
  }
  get_button_count(i:number){return this[cells][i]?.buttons.length??-1}
  get_button_by_id(i:number,id:number){return this[cells][i]?.buttons.findIndex(b=>b.id===id)??-1}
  get_button_id(i:number,j:number){return this[cells][i]?.buttons[j]?.id??-1}
  get_button(i:number,j:number){return this[cells][i]?.buttons[j]?.texture??null}
  get_button_tooltip_text(i:number,j:number){return this[cells][i]?.buttons[j]?.tooltip??''}
  get_button_color(i:number,j:number){return this[cells][i]?.buttons[j]?.color??white}
  is_button_disabled(i:number,j:number){return !!this[cells][i]?.buttons[j]?.disabled}
  erase_button(i:number,j:number){if(this.get_button(i,j)){this[cells][i].buttons.splice(j,1);this.#dirty()}}
  #button(i:number,j:number,v:Partial<CellButton>){
    const button=this[cells][i]?.buttons[j]
    if(button){Object.assign(button,v);this.#dirty()}
  }
  set_button(i:number,j:number,texture:Texture){if(texture)this.#button(i,j,{texture})}
  set_button_disabled(i:number,j:number,disabled:boolean){this.#button(i,j,{disabled})}
  set_button_tooltip_text(i:number,j:number,tooltip:string){this.#button(i,j,{tooltip})}
  set_button_description(i:number,j:number,description:string){this.#button(i,j,{description})}
  set_button_color(i:number,j:number,color:Color){this.#button(i,j,{color})}
}

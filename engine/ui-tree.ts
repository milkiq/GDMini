import {Control,Signal,displayText,guiFocusLost,guiHovered,guiKey,invalidateMinSize,leaving,translationChanged} from './control.js'
import {watchDispose} from './object.js'
import {HScrollBar,VScrollBar} from './ui-scroll.js'
import {Rect2,Vector2} from './value.js'
import {TreeItem,cells,children,dirty,resizeCells,changeSelection,collapse,detach} from './ui-tree-item.js'
import {column,measureTree,panel,rowAt,span,titleHeight,type Layout,type TreeStyle,type Column} from './ui-tree-layout.js'
import {drawTree} from './ui-tree-draw.js'
import {hostFont} from './font.js'
import type {Affine,DrawCommand,InputEventKey,PointerEvent2D} from './ports.js'

type Hit={item:TreeItem;column:number;index:number;button:number}
const zero=/* @__PURE__ */new Vector2()
export class Tree extends Control {
  readonly item_selected=new Signal(this)
  readonly cell_selected=new Signal(this)
  readonly multi_selected=new Signal<[TreeItem,number,boolean]>(this)
  readonly item_mouse_selected=new Signal<[Vector2,number]>(this)
  readonly empty_clicked=new Signal<[Vector2,number]>(this)
  readonly item_edited=new Signal(this)
  readonly custom_item_clicked=new Signal<[number]>(this)
  readonly item_collapsed=new Signal<[TreeItem]>(this)
  readonly check_propagated_to_item=new Signal<[TreeItem,number]>(this)
  readonly button_clicked=new Signal<[TreeItem,number,number,number]>(this)
  readonly item_activated=new Signal(this)
  readonly item_icon_double_clicked=new Signal(this)
  readonly column_title_clicked=new Signal<[number,number]>(this)
  readonly nothing_selected=new Signal(this)
  readonly #columns:Column[]=[column()]
  readonly #h=new HScrollBar()
  readonly #v=new VScrollBar()
  #style:TreeStyle
  #layout?:Layout
  #root:TreeItem|null=null
  #selected:TreeItem|null=null
  #selectedCol=-1
  #edited:TreeItem|null=null
  #editedCol=-1
  #hover?:Hit
  #pressed?:Hit
  #titleHover=-1
  #titlePress=-1
  #search=''
  #lastKey=0
  #touch?:{index:number;start:Vector2;scroll:Vector2;moved:boolean}
  #titles=false
  #hideRoot=false
  #horizontal=true
  #vertical=true
  select_mode=0
  allow_reselect=false
  allow_rmb_select=false
  allow_search=true
  hide_folding=false
  enable_recursive_folding=true
  auto_tooltip=true
  drop_mode_flags=0
  constructor(style:TreeStyle={font:hostFont}){
    super()
    this.#style=style
    this.focus_mode=2
    this.clip_contents=true
    this.#h.name='_h_scroll'
    this.#v.name='_v_scroll'
    for(const bar of [this.#h,this.#v]){
      bar.focus_mode=0
      bar.visible=false
      this.add_child(bar,false,2)
    }
    this[guiKey]=e=>this.#key(e)
    this[guiFocusLost]=()=>this.#cancel()
    watchDispose(this,()=>this.clear())
  }
  #cancel(){this.#search='';this.#touch=this.#pressed=undefined;this.#titlePress=-1}
  override [leaving](){this.#cancel();super[leaving]()}
  override [translationChanged](){this[dirty]()}
  [dirty](){
    this.#layout=undefined
    if(!this.#vertical||!this.#horizontal)this[invalidateMinSize]()
  }
  get gdmini_ui(){return this.#style}
  set gdmini_ui(s:TreeStyle){this.#style=s;this[dirty]();this[invalidateMinSize]()}
  get columns(){return this.#columns.length}
  set columns(v:number){this.set_columns(v)}
  get_columns(){return this.columns}
  set_columns(v:number){
    if(!Number.isSafeInteger(v)||v<1)throw RangeError('Invalid tree column count')
    if(v===this.columns)return
    while(this.columns<v)this.#columns.push(column())
    this.#columns.length=v
    for(const item of this.#walk())item[resizeCells](v)
    if(this.#selectedCol>=v)this.#selectedCol=v-1
    this[dirty]()
  }
  get column_titles_visible(){return this.#titles}
  set column_titles_visible(v:boolean){this.#titles=v;this[dirty]();this[invalidateMinSize]()}
  set_column_titles_visible(v:boolean){this.column_titles_visible=v}
  are_column_titles_visible(){return this.#titles}
  #column(i:number,v:Partial<Column>){
    if(this.#columns[i]){Object.assign(this.#columns[i],v);this[dirty]()}
  }
  set_column_title(i:number,title:string){this.#column(i,{title})}
  get_column_title(i:number){return this.#columns[i]?.title??''}
  set_column_title_tooltip_text(i:number,tooltip:string){this.#column(i,{tooltip})}
  get_column_title_tooltip_text(i:number){return this.#columns[i]?.tooltip??''}
  set_column_title_alignment(i:number,align:number){this.#column(i,{align})}
  get_column_title_alignment(i:number){return this.#columns[i]?.align??1}
  set_column_custom_minimum_width(i:number,min:number){if(min>=0)this.#column(i,{min})}
  set_column_expand(i:number,expand:boolean){this.#column(i,{expand})}
  is_column_expanding(i:number){return !!this.#columns[i]?.expand}
  set_column_expand_ratio(i:number,ratio:number){if(ratio>0)this.#column(i,{ratio})}
  get_column_expand_ratio(i:number){return this.#columns[i]?.ratio??-1}
  set_column_clip_content(i:number,clip:boolean){this.#column(i,{clip})}
  is_column_clipping_content(i:number){return !!this.#columns[i]?.clip}
  get_column_width(i:number){return this.#arrange().widths[i]??-1}
  get hide_root(){return this.#hideRoot}
  set hide_root(v:boolean){this.#hideRoot=v;this[dirty]()}
  set_hide_root(v:boolean){this.hide_root=v}
  is_root_hidden(){return this.hide_root}
  set_hide_folding(v:boolean){this.hide_folding=v}
  is_folding_hidden(){return this.hide_folding}
  set_enable_recursive_folding(v:boolean){this.enable_recursive_folding=v}
  is_recursive_folding_enabled(){return this.enable_recursive_folding}
  set_drop_mode_flags(v:number){this.drop_mode_flags=v}
  get_drop_mode_flags(){return this.drop_mode_flags}
  set_auto_tooltip(v:boolean){this.auto_tooltip=v}
  is_auto_tooltip_enabled(){return this.auto_tooltip}
  set_select_mode(v:number){this.select_mode=v}
  get_select_mode(){return this.select_mode}
  set_allow_reselect(v:boolean){this.allow_reselect=v}
  get_allow_reselect(){return this.allow_reselect}
  set_allow_rmb_select(v:boolean){this.allow_rmb_select=v}
  get_allow_rmb_select(){return this.allow_rmb_select}
  set_allow_search(v:boolean){this.allow_search=v}
  get_allow_search(){return this.allow_search}
  get scroll_horizontal_enabled(){return this.#horizontal}
  set scroll_horizontal_enabled(v:boolean){this.#horizontal=v;this[dirty]();this[invalidateMinSize]()}
  get scroll_vertical_enabled(){return this.#vertical}
  set scroll_vertical_enabled(v:boolean){this.#vertical=v;this[dirty]();this[invalidateMinSize]()}
  set_h_scroll_enabled(v:boolean){this.scroll_horizontal_enabled=v}
  is_h_scroll_enabled(){return this.#horizontal}
  set_v_scroll_enabled(v:boolean){this.scroll_vertical_enabled=v}
  is_v_scroll_enabled(){return this.#vertical}
  create_item(parent:TreeItem|null=null,index=-1):TreeItem|null{
    if(parent&&parent.get_tree()!==this)return null
    if(this.#root)return (parent??this.#root).create_child(index)
    this.#root=new TreeItem(this)
    this[dirty]()
    return this.#root
  }
  get_root(){return this.#root}
  clear(){
    this.#root?.free()
    this.#root=this.#selected=this.#edited=null
    this.#hover=undefined
    this.#cancel()
    this[dirty]()
  }
  [detach](item:TreeItem){
    if(this.#selected===item){
      for(const c of item[cells])c.selected=false
      this.#selected=null
    }
    if(this.#edited===item)this.#edited=null
    if(this.#root===item)this.#root=null
    if(this.#hover?.item===item)this.#hover=undefined
    if(this.#pressed?.item===item)this.#pressed=undefined
    this[dirty]()
  }
  *#walk(skipHidden=false):Generator<TreeItem>{
    if(!this.#root)return
    const stack=[this.#root]
    while(stack.length){
      const item=stack.pop()!
      if(skipHidden&&!item.visible&&item!==this.#root)continue
      yield item
      for(let i=item[children].length-1;i>=0;i--)stack.push(item[children][i])
    }
  }
  get_selected(){return this.#selected}
  get_selected_column(){return this.#selectedCol}
  get_edited(){return this.#edited}
  get_edited_column(){return this.#editedCol}
  get_pressed_button(){return this.#pressed?.button??-1}
  get_next_selected(from:TreeItem|null):TreeItem|null{
    let item=from?from.get_next_in_tree():this.#root
    while(item&&!item[cells].some(c=>c.selected))item=item.get_next_in_tree()
    return item
  }
  #cursor(item:TreeItem|null,i:number){
    this.#selected=item
    this.#selectedCol=i
  }
  [collapse](item:TreeItem,containsCursor:boolean){
    if(containsCursor){
      if(this.select_mode===2)this.#cursor(item,this.#selectedCol)
      else item.select(this.#selectedCol)
    }
    this.item_collapsed.emit(item)
  }
  [changeSelection](item:TreeItem,i:number,selected:boolean,cursor:boolean){
    const c=item[cells][i]
    if(selected){
      if(this.select_mode!==2){this.set_selected(item,i);return}
      if(!c.selectable)return
      c.selected=true
      if(cursor)this.#cursor(item,i)
    }else{
      if(this.select_mode===1)for(const cell of item[cells])cell.selected=false
      else c.selected=false
      if(this.select_mode===2)this.#cursor(item,i)
      else if(item===this.#selected&&(this.select_mode===1||i===this.#selectedCol))this.#cursor(null,-1)
    }
  }
  set_selected(item:TreeItem,i:number){
    if(item?.get_tree()!==this||!item[cells][i])return
    const row=this.select_mode===1,multi=this.select_mode===2
    for(const n of this.#walk(true)){
      for(let j=0;j<n[cells].length;j++){
        const c=n[cells][j]
        if(!c.selectable)continue
        if(n!==item||(!row&&j!==i)){
          if(c.selected&&multi)this.multi_selected.emit(n,j,false)
          c.selected=false
        }else if(row){
          if(j===i)this.#selectedCol=i
          if(!c.selected||this.allow_reselect){
            c.selected=true
            this.#selected=n
            if(j===i)this.item_selected.emit()
          }
        }else if(!c.selected||this.allow_reselect){
          c.selected=true
          this.#cursor(item,i)
          this.cell_selected.emit()
          if(multi)this.multi_selected.emit(item,i,true)
          else this.item_selected.emit()
        }else if(multi&&(item!==this.#selected||i!==this.#selectedCol)){
          this.#cursor(item,i)
          this.cell_selected.emit()
        }
      }
    }
  }
  deselect_all(){
    for(const n of this.#walk())for(const c of n[cells])c.selected=false
    this.#cursor(null,-1)
  }
  get_minimum_size(){
    const [l,t,r,b]=(this.#style.panel??panel).margins
    const sw=this.#v.get_minimum_size().x,sh=this.#h.get_minimum_size().y
    const layout=this.#vertical&&this.#horizontal?undefined:measureTree(this,this.#columns,zero,sw,sh)
    return new Vector2(l+r+(this.#vertical?sw:0)+(this.#horizontal?0:layout!.width),
      t+b+titleHeight(this)+(this.#horizontal?sh:0)+(this.#vertical?0:layout!.height))
  }
  #arrange(){
    const view=this.size
    if(this.#layout?.view.equals(view))return this.#layout
    const h=this.#h,v=this.#v,sw=v.get_minimum_size().x,sh=h.get_minimum_size().y
    const layout=this.#layout=measureTree(this,this.#columns,view,sw,sh)
    const {body,title,hbar,vbar,width,height}=layout,left=body.position.x,top=body.position.y-title
    h.visible=hbar
    v.visible=vbar
    h.max_value=Math.max(body.size.x,width)
    v.max_value=Math.max(body.size.y,height)
    h.page=body.size.x
    v.page=body.size.y
    if(!hbar)h.value=0
    if(!vbar)v.value=0
    h.position=new Vector2(left,body.end.y)
    v.position=new Vector2(body.end.x,top)
    h.size=new Vector2(body.size.x,sh)
    v.size=new Vector2(sw,body.size.y+title)
    return layout
  }
  get_scroll(){this.#arrange();return new Vector2(this.#h.value,this.#v.value)}
  get_item_area_rect(item:TreeItem,column=-1,button=-1){
    const layout=this.#arrange(),index=layout.indices.get(item)
    if(index===undefined||column>=this.columns||column< -1)return new Rect2()
    const {body,x,widths,rows}=layout,row=rows[index]
    const y=body.position.y+row.y-Math.trunc(this.#v.value)
    if(column===-1)return new Rect2(new Vector2(0,y),new Vector2(layout.view.x,row.height))
    let left=body.position.x+x[column]-Math.trunc(this.#h.value),width=widths[column]
    if(button>=0){
      const buttons=item[cells][column].buttons
      if(!buttons[button])return new Rect2()
      left=Math.min(left+width,body.end.x)
      for(let j=buttons.length-1;j>=button;j--){
        width=buttons[j].texture.width+8
        left-=width+(j===button?0:this.#style.button_margin??4)
      }
    }
    return new Rect2(new Vector2(left,y),new Vector2(width,row.height))
  }
  #hit(p:Vector2):Hit|undefined{
    const {body,rows,x,widths}=this.#arrange()
    if(!body.has_point(p))return
    const px=p.x-body.position.x+this.#h.value,py=p.y-body.position.y+this.#v.value
    const index=rowAt(rows,py),row=rows[index]
    if(!row)return
    const item=row.item
    for(let i=0;i<widths.length;i++){
      if(px>=x[i]+span(item,i,widths))continue
      const button=item[cells][i].buttons.findIndex((_,j)=>this.get_item_area_rect(item,i,j).has_point(p))
      return {item,index,column:i,button}
    }
  }
  get_item_at_position(p:Vector2){return this.#hit(p)?.item??null}
  get_column_at_position(p:Vector2){return this.#hit(p)?.column??-1}
  get_button_id_at_position(p:Vector2){
    const hit=this.#hit(p)
    return hit?hit.item.get_button_id(hit.column,hit.button):-1
  }
  get_drop_section_at_position(p:Vector2){
    const hit=this.#hit(p)
    if(!hit||!this.drop_mode_flags)return -100
    const {item}=hit,r=this.get_item_area_rect(item),relative=(p.y-r.position.y)/r.size.y
    const sibling=item.get_parent()?.is_accepting_children(),child=item.is_accepting_children()
    if(this.drop_mode_flags===1)return child?0:-100
    if(this.drop_mode_flags===2||!child)return sibling?(relative<.5?-1:1):-100
    if(relative<.25&&item!==this.#root)return sibling?-1:-100
    if(relative>=.75)return item.get_child_count()?2:sibling?1:-100
    return 0
  }
  scroll_to_item(item:TreeItem,center=false){
    const {rows,indices}=this.#arrange(),index=indices.get(item)
    if(index===undefined)return
    const {y,height}=rows[index],bar=this.#v
    if(center)bar.value=y+(height-bar.page)/2
    else if(y<bar.value||height>bar.page)bar.value=y
    else if(y+height>bar.value+bar.page)bar.value=y+height-bar.page
  }
  ensure_cursor_is_visible(){
    if(!this.#selected||this.#selectedCol<0)return
    this.scroll_to_item(this.#selected)
    if(this.select_mode===1)return
    const {x,widths}=this.#arrange(),i=this.#selectedCol,bar=this.#h
    if(x[i]<bar.value||widths[i]>bar.page)bar.value=x[i]
    else if(x[i]+widths[i]>bar.value+bar.page)bar.value=x[i]+widths[i]-bar.page
  }
  #header(p:Vector2,layout:Layout){
    const {body,x,widths,title}=layout
    if(!title||p.y<body.position.y-title||p.y>=body.position.y||p.x<body.position.x||p.x>=body.end.x)return -1
    const at=p.x-body.position.x+this.#h.value
    return widths.findIndex((w,i)=>at>=x[i]&&at<x[i]+w)
  }
  #edit(item:TreeItem,i:number,button=0,delta=1){
    const cell=item[cells][i]
    if(!cell?.editable)return false
    if(cell.mode===1)item.set_checked(i,!cell.checked)
    else if(cell.mode===2){
      let next=cell.value+(cell.step||1)*delta
      if(cell.text){
        const options=cell.text.split(',').map((s,k)=>{const id=s.split(':')[1];return id?parseInt(id,10)||0:k})
        next=options[(options.indexOf(cell.value)+delta+options.length)%options.length]
      }
      item.set_range(i,next)
    }else if(cell.mode!==4)return false
    this.#edited=item
    this.#editedCol=i
    this.item_edited.emit()
    if(button)this.custom_item_clicked.emit(button)
    return true
  }
  edit_selected(_force_edit=false){
    return !!this.#selected&&this.#edit(this.#selected,this.#selectedCol)
  }
  #multiRange(index:number){
    const {rows,indices}=this.#arrange(),start=this.#selected?indices.get(this.#selected):undefined
    if(start===undefined)return
    for(let k=Math.min(start,index);k<=Math.max(start,index);k++){
      const item=rows[k].item
      item[cells].forEach((c,i)=>{
        if(c.selectable&&!c.selected){c.selected=true;this.multi_selected.emit(item,i,true)}
      })
    }
  }
  #click(p:Vector2,button:number,command=false,shift=false,double=false){
    this.#search=''
    this.#pressed=undefined
    const layout=this.#arrange()
    this.#titlePress=this.#header(p,layout)
    if(this.#titlePress>=0)return
    const hit=this.#hit(p)
    if(!hit){
      if(this.#root)this.empty_clicked.emit(p,button)
      if(button===1&&!shift&&!command)this.nothing_selected.emit()
      return
    }
    const {item,column:i,index}=hit,c=item[cells][i]
    const foldZone=p.x-layout.body.position.x+this.#h.value<layout.rows[index].depth*(this.#style.item_margin??16)
    if(!this.hide_folding&&!item.disable_folding&&item.get_child_count()&&(foldZone||!c.editable&&!c.selectable)){
      if(shift&&this.enable_recursive_folding)item.set_collapsed_recursive(!item.collapsed)
      else item.collapsed=!item.collapsed
      return
    }
    if(hit.button>=0){
      if(!item.is_button_disabled(i,hit.button))this.#pressed=hit
      return
    }
    if(button===1||button===2&&this.allow_rmb_select){
      if(double&&(!c.editable||c.mode===4||c.mode===3)){
        this.item_icon_double_clicked.emit()
        this.item_activated.emit()
        return
      }
      if(c.selectable){
        let notify=true
        if(this.select_mode===2&&command){
          const next=button!==1||!c.selected
          if(next)item.select(i)
          else{item.deselect(i);notify=false}
          this.multi_selected.emit(item,i,next)
        }else if(this.select_mode===2&&shift&&this.#selected&&this.#selected!==item)this.#multiRange(index)
        else if(button!==2||!c.selected)this.set_selected(item,i)
        if(notify)this.item_mouse_selected.emit(p,button)
      }
    }
    if(c.editable&&item.get_tree()===this){
      const r=this.get_item_area_rect(item,i)
      this.#edit(item,i,button,p.y<r.position.y+r.size.y/2?1:-1)
    }
  }
  #release(p:Vector2,button:number,canceled:boolean){
    const pressed=this.#pressed,title=this.#titlePress
    this.#pressed=undefined
    this.#titlePress=-1
    if(canceled)return
    if(title>=0&&this.#header(p,this.#arrange())===title)this.column_title_clicked.emit(title,button)
    if(pressed){
      const hit=this.#hit(p)
      if(hit?.item===pressed.item&&hit.column===pressed.column&&hit.button===pressed.button)
        this.button_clicked.emit(hit.item,hit.column,hit.item.get_button_id(hit.column,hit.button),button)
    }
  }
  override nativeGuiInput(e:PointerEvent2D){
    if('emulated' in e?e.emulated:e.emulatesMouse)return
    const p=e.position,layout=this.#arrange()
    if(!('emulated' in e)){
      const drag=this.#touch
      if('relative' in e){
        if(drag?.index!==e.index)return
        const d=drag.start.minus(p)
        if(Math.max(Math.abs(d.x),Math.abs(d.y))>6)drag.moved=true
        if(drag.moved){this.#h.value=drag.scroll.x+d.x;this.#v.value=drag.scroll.y+d.y}
      }else if(e.pressed){
        if(!drag)this.#touch={index:e.index,start:p,scroll:this.get_scroll(),moved:false}
      }else if(drag?.index===e.index){
        this.#touch=undefined
        if(!drag.moved&&!e.canceled){this.#click(p,1);this.#release(p,1,false)}
      }
      this.accept_event()
      return
    }
    if('relative' in e){
      this.#hover=this.#hit(p)
      this.#titleHover=this.#header(p,layout)
      return
    }
    const button=e.button_index
    if(!e.pressed){this.#release(p,button,e.canceled);return}
    if(button>=4&&button<=7){
      const vertical=(button<=5)!==e.shift_pressed
      const bar=vertical&&this.#v.visible||!vertical&&!this.#h.visible?this.#v:this.#h
      const prev=bar.value
      bar.value+=(button%2?1:-1)*bar.page/8*e.factor
      if(prev!==bar.value)this.accept_event()
      return
    }
    this.#click(p,button,e.is_command_or_control_pressed(),e.shift_pressed,e.double_click)
  }
  #move(n:TreeItem,column:number){
    if(this.select_mode===2){
      this.#cursor(n,column)
      this.cell_selected.emit()
    }else n.select(column)
    this.ensure_cursor_is_visible()
  }
  #key(e:InputEventKey){
    if(!e.pressed)return
    const {rows,indices}=this.#arrange()
    if(!rows.length)return
    const n=this.#selected,key=e.keycode,i=Math.max(0,this.#selectedCol)
    const index=n?indices.get(n)??-1:-1
    if(key===32&&this.select_mode===2){
      if(n&&n.is_selectable(i)){
        const selected=!n.is_selected(i)
        if(selected)n.select(i)
        else n.deselect(i)
        this.multi_selected.emit(n,i,selected)
      }
    }else if(key===4194309||key===4194310||e.is_action('ui_accept')){
      if(n&&!this.edit_selected())this.item_activated.emit()
    }else if(key===4194319||key===4194321){
      if(!n)return
      const left=key===4194319
      if(!this.hide_folding&&!n.disable_folding&&n.get_child_count()&&n.collapsed!==left){
        if(e.shift_pressed&&this.enable_recursive_folding)n.set_collapsed_recursive(left)
        else n.collapsed=left
      }else if(this.select_mode!==1&&n.is_selectable(i+(left?-1:1)))this.#move(n,i+(left?-1:1))
      else if(left&&n.get_parent()&&indices.has(n.get_parent()!))this.#move(n.get_parent()!,i)
      else if(!left&&rows[index+1]?.item.get_parent()===n)this.#move(rows[index+1].item,i)
    }else if(key>=4194317&&key<=4194324){
      const step=key===4194320||key===4194318||key===4194323?-1:1
      let next=key===4194317?0:key===4194318?rows.length-1:index<0?0:
        Math.max(0,Math.min(rows.length-1,index+step*(key>=4194323?10:1)))
      while(rows[next]&&!rows[next].item.is_selectable(i))next+=step
      if(rows[next])this.#move(rows[next].item,i)
    }else if(this.allow_search&&e.unicode>=32&&!e.is_command_or_control_pressed()&&!e.alt_pressed){
      const tree=this.get_tree(),now=tree.ticks*tree.dt,ch=String.fromCodePoint(e.unicode).toLowerCase()
      if(now-this.#lastKey>2)this.#search=''
      if(this.#search!==ch)this.#search+=ch
      this.#lastKey=now
      for(let step=1;step<=rows.length;step++){
        const item=rows[(index+step)%rows.length].item
        const col=item[cells].findIndex(c=>c.selectable&&displayText(this,c.text).toLowerCase().startsWith(this.#search))
        if(col>=0){this.#move(item,col);break}
      }
    }else return
    if(key>4194304)this.#search=''
    this.accept_event()
  }
  drawCommands(m:Affine,out:DrawCommand[]){
    drawTree(this,m,out,this.#arrange(),this.#columns,this[guiHovered]?this.#hover:undefined,
      this[guiHovered]?this.#titleHover:-1,this.#titlePress)
  }
}

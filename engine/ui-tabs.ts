import {Control,Signal,childOrderChanged,displayText,fitChildRect,guiKey,invalidateMinSize,translationChanged} from './control.js'
import {Container,drawBox,fitControl,sortContainerChildren,type FlatBox} from './ui.js'
import {bounds,compose} from './affine.js'
import {Rect2,Vector2} from './value.js'
import {fontLineHeight,hostFont,paintRun,shape,type FontRun,type RGBA,type TextStyle} from './font.js'
import type {Affine,DrawCommand,PointerEvent2D,Texture} from './ports.js'

type TabStyle=TextStyle&{
  tab_selected?:FlatBox;tab_disabled?:FlatBox;tab_hovered?:FlatBox;tab_unselected?:FlatBox
  font_selected_color?:RGBA;font_disabled_color?:RGBA;font_hovered_color?:RGBA;font_unselected_color?:RGBA
  h_separation?:number;tab_separation?:number;icon_max_width?:number
  panel?:FlatBox;side_margin?:number
}
type Tab={
  title:string;icon:Texture|null;button:Texture|null;max:number;tooltip:string
  disabled:boolean;hidden:boolean;metadata:unknown
}
type Field=[index:number,key:string,value:unknown]
type Entry={index:number;run:FontRun;width:number;icon:Vector2;button:number;close:number}
type Positioned=Entry&{rect:Rect2}
const margins=[10,4,10,4] as const
const normal:FlatBox={margins,color:[.09,.09,.09,.8],radius:3,smooth:true}
const selected:FlatBox={margins,color:[.24,.24,.24,1],radius:3,smooth:true}
const hovered:FlatBox={margins,color:[.18,.18,.18,.9],radius:3,smooth:true}
const disabled:FlatBox={margins,color:[.09,.09,.09,.55],radius:3,smooth:true}
const empty=[0,0,0,0] as const
const panel:FlatBox={margins:empty,color:[.24,.24,.24,1]}
const ink:RGBA=[.94,.94,.94,1]
const faint:RGBA=[.8,.8,.8,.45]
const rect=(x:number,y:number,w:number,h:number)=>new Rect2(new Vector2(x,y),new Vector2(w,h))
const valid=(n:number,max:number)=>Number.isInteger(n)&&n>=0&&n<=max
function makeTab(title='',icon:Texture|null=null):Tab{
  return {title,icon,tooltip:'',button:null,max:0,disabled:false,hidden:false,metadata:null}
}
function indicator(out:DrawCommand[],m:Affine,x:number,y:number,direction:number,color:RGBA){
  for(let i=-3;i<=3;i++)
    drawBox(out,compose(m,[1,0,0,1,x+direction*(1-Math.abs(i)),y+i]),new Vector2(2,1),{margins:empty,color})
}

export class TabBar extends Control {
  readonly tab_selected=new Signal<[number]>(this)
  readonly tab_changed=new Signal<[number]>(this)
  readonly tab_clicked=new Signal<[number]>(this)
  readonly tab_rmb_clicked=new Signal<[number]>(this)
  readonly tab_close_pressed=new Signal<[number]>(this)
  readonly tab_button_pressed=new Signal<[number]>(this)
  readonly tab_hovered=new Signal<[number]>(this)
  readonly #tabs:Tab[]=[]
  #current=-1
  #previous=-1
  #hover=-1
  #offset=0
  #reveal=-1
  #align=0
  #sizing=0
  #clip=true
  #deselect=false
  #close=0
  #maxWidth=0
  #style:TabStyle
  #metrics?:{items:Entry[];max:number;total:number;height:number}
  scrolling_enabled=true
  scroll_to_selected=true
  select_with_rmb=false
  close_with_middle_mouse=false
  constructor(style:TabStyle={font:hostFont}){
    super()
    this.#style=style
    this.focus_mode=2
    this.mouse_exited.connect(()=>{this.#hover=-1})
    this[guiKey]=e=>{
      if(!e.pressed)return
      if(e.is_action('ui_right')||!e.actionMap&&e.keycode===4194321)this.select_next_available()
      else if(e.is_action('ui_left')||!e.actionMap&&e.keycode===4194319)this.select_previous_available()
      else return
      this.accept_event()
    }
  }
  override [translationChanged](){this.#dirty()}
  #dirty(){
    this.#metrics=undefined
    if(this.scroll_to_selected)this.#reveal=this.#current
    this[invalidateMinSize]()
  }
  get gdmini_ui(){return this.#style}
  set gdmini_ui(style:TabStyle){this.#style=style;this.#dirty()}
  get gdmini_items(){
    const fields:Field[]=[]
    this.#tabs.forEach((tab,i)=>{
      for(const key of ['title','tooltip','icon','hidden','disabled','metadata','button','max'] as const)
        fields.push([i,key,tab[key]])
    })
    return fields
  }
  set gdmini_items(fields:Field[]){
    for(const [i,key,v] of fields){
      if(!this.#tabs[i])continue
      if(key==='title')this.set_tab_title(i,v as string)
      else if(key==='tooltip')this.set_tab_tooltip(i,v as string)
      else if(key==='icon')this.set_tab_icon(i,v as Texture|null)
      else if(key==='disabled')this.set_tab_disabled(i,v as boolean)
      else if(key==='hidden')this.set_tab_hidden(i,v as boolean)
      else if(key==='metadata')this.set_tab_metadata(i,v)
      else if(key==='button')this.set_tab_button_icon(i,v as Texture|null)
      else if(key==='max')this.set_tab_icon_max_width(i,v as number)
    }
  }
  get current_tab(){return this.#current}
  set current_tab(index:number){this.set_current_tab(index)}
  get_previous_tab(){return this.#previous}
  get_current_tab(){return this.#current}
  set_current_tab(index:number){
    if(index===-1){
      if(!this.#deselect&&this.#tabs.some(t=>!t.hidden&&!t.disabled))return
    }else if(!this.#tabs[index])return
    const before=this.#current
    this.#previous=before
    this.#current=index
    this.tab_selected.emit(index)
    if(before===index)return
    this.#dirty()
    this.tab_changed.emit(index)
  }
  #select(direction:number){
    for(let i=this.#current+direction;i>=0&&i<this.tab_count;i+=direction){
      if(!this.#tabs[i].hidden&&!this.#tabs[i].disabled){
        this.set_current_tab(i)
        return true
      }
    }
    return false
  }
  select_previous_available(){return this.#select(-1)}
  select_next_available(){return this.#select(1)}
  get tab_count(){return this.#tabs.length}
  set tab_count(value:number){this.set_tab_count(value)}
  get_tab_count(){return this.tab_count}
  set_tab_count(value:number){
    if(!Number.isSafeInteger(value)||value<0)throw RangeError('Invalid tab count')
    if(value===this.tab_count)return
    if(!value){this.clear_tabs();return}
    if(value<this.tab_count)this.#tabs.length=value
    while(this.tab_count<value)this.#tabs.push(makeTab())
    this.#current=Math.min(this.#current,value-1)
    if(this.#current<0&&!this.#deselect)this.#current=0
    this.#offset=Math.min(this.#offset,value-1)
    this.#dirty()
  }
  add_tab(title:string,icon:Texture|null=null){
    this.#tabs.push(makeTab(title,icon))
    if(this.tab_count===1&&!this.#deselect){
      if(this.is_inside_tree())this.set_current_tab(0)
      else this.#current=0
    }
    this.#dirty()
  }
  remove_tab(i:number){
    if(!this.#tabs[i])return
    const selected=i===this.#current
    this.#tabs.splice(i,1)
    if(i<=this.#current&&this.#current>0)this.#current--
    if(i<=this.#previous&&this.#previous>0)this.#previous--
    if(!this.tab_count)this.#current=this.#previous=-1
    if(this.#current>=0&&(this.#tabs[this.#current].disabled||this.#tabs[this.#current].hidden)){
      const available=this.#tabs.map((t,j)=>t.hidden||t.disabled?-1:j).filter(j=>j!==-1)
      this.#current=available.find(j=>j>=this.#current)??available[available.length-1]??-1
    }
    this.#offset=Math.min(this.#offset,Math.max(0,this.tab_count-1))
    this.#dirty()
    if(selected)this.tab_changed.emit(this.#current)
  }
  clear_tabs(){
    this.#tabs.length=0
    this.#current=this.#previous=this.#hover=-1
    this.#offset=0
    this.#dirty()
  }
  move_tab(from:number,to:number){
    if(!this.#tabs[from]||!this.#tabs[to]||from===to)return
    const current=this.#tabs[this.#current],previous=this.#tabs[this.#previous]
    this.#tabs.splice(to,0,this.#tabs.splice(from,1)[0])
    this.#current=this.#tabs.indexOf(current)
    this.#previous=this.#tabs.indexOf(previous)
    this.#dirty()
  }
  set_tab_title(i:number,v:string){if(this.#tabs[i]){this.#tabs[i].title=v;this.#dirty()}}
  get_tab_title(i:number){return this.#tabs[i]?.title??''}
  set_tab_tooltip(i:number,v:string){if(this.#tabs[i])this.#tabs[i].tooltip=v}
  get_tab_tooltip(i:number){return this.#tabs[i]?.tooltip??''}
  set_tab_icon(i:number,v:Texture|null){if(this.#tabs[i]){this.#tabs[i].icon=v;this.#dirty()}}
  get_tab_icon(i:number){return this.#tabs[i]?.icon??null}
  set_tab_button_icon(i:number,v:Texture|null){if(this.#tabs[i]){this.#tabs[i].button=v;this.#dirty()}}
  get_tab_button_icon(i:number){return this.#tabs[i]?.button??null}
  set_tab_icon_max_width(i:number,v:number){if(this.#tabs[i]){this.#tabs[i].max=v;this.#dirty()}}
  get_tab_icon_max_width(i:number){return this.#tabs[i]?.max??0}
  set_tab_disabled(i:number,v:boolean){if(this.#tabs[i]){this.#tabs[i].disabled=v;this.#dirty()}}
  is_tab_disabled(i:number){return this.#tabs[i]?.disabled??false}
  set_tab_hidden(i:number,v:boolean){if(this.#tabs[i]){this.#tabs[i].hidden=v;this.#dirty()}}
  is_tab_hidden(i:number){return this.#tabs[i]?.hidden??false}
  set_tab_metadata(i:number,v:unknown){if(this.#tabs[i])this.#tabs[i].metadata=v}
  get_tab_metadata(i:number){return this.#tabs[i]?.metadata??null}
  get tab_alignment(){return this.#align}
  set tab_alignment(v:number){if(!valid(v,2))throw RangeError('Invalid tab alignment');this.#align=v;this.#dirty()}
  get tab_sizing(){return this.#sizing}
  set tab_sizing(v:number){if(!valid(v,3))throw RangeError('Invalid tab sizing');this.#sizing=v;this.#dirty()}
  get tab_close_display_policy(){return this.#close}
  set tab_close_display_policy(v:number){if(!valid(v,2))throw RangeError('Invalid close policy');this.#close=v;this.#dirty()}
  get max_tab_width(){return this.#maxWidth}
  set max_tab_width(v:number){this.#maxWidth=Math.max(0,v);this.#dirty()}
  get clip_tabs(){return this.#clip}
  set clip_tabs(v:boolean){this.#clip=v;this.#dirty()}
  get deselect_enabled(){return this.#deselect}
  set deselect_enabled(v:boolean){this.#deselect=v;if(!v&&this.#current===-1)this.select_next_available()}
  set_tab_alignment(v:number){this.tab_alignment=v}
  get_tab_alignment(){return this.tab_alignment}
  set_tab_sizing(v:number){this.tab_sizing=v}
  get_tab_sizing(){return this.tab_sizing}
  set_clip_tabs(v:boolean){this.clip_tabs=v}
  get_clip_tabs(){return this.clip_tabs}
  set_tab_close_display_policy(v:number){this.tab_close_display_policy=v}
  get_tab_close_display_policy(){return this.tab_close_display_policy}
  set_close_with_middle_mouse(v:boolean){this.close_with_middle_mouse=v}
  get_close_with_middle_mouse(){return this.close_with_middle_mouse}
  set_max_tab_width(v:number){this.max_tab_width=v}
  get_max_tab_width(){return this.max_tab_width}
  set_scrolling_enabled(v:boolean){this.scrolling_enabled=v}
  get_scrolling_enabled(){return this.scrolling_enabled}
  set_scroll_to_selected(v:boolean){this.scroll_to_selected=v}
  get_scroll_to_selected(){return this.scroll_to_selected}
  set_select_with_rmb(v:boolean){this.select_with_rmb=v}
  get_select_with_rmb(){return this.select_with_rmb}
  set_deselect_enabled(v:boolean){this.deselect_enabled=v}
  get_deselect_enabled(){return this.deselect_enabled}
  #box(index:number,hot=false){
    const s=this.#style
    return this.#tabs[index].disabled?s.tab_disabled??disabled:index===this.#current?s.tab_selected??selected:
      hot?s.tab_hovered??hovered:s.tab_unselected??normal
  }
  #measure(){
    if(this.#metrics)return this.#metrics
    const s=this.#style,font=s.font??hostFont
    const items:Entry[]=[]
    let total=0,height=0,max=0
    for(let i=0;i<this.tab_count;i++){
      const tab=this.#tabs[i]
      if(tab.hidden)continue
      const [l,t,r,b]=this.#box(i).margins
      const run=shape(font,displayText(this,tab.title),s.font_size),limit=tab.max||s.icon_max_width||0
      const tex=tab.icon,scale=tex&&limit>0?Math.min(1,limit/tex.width):1
      const icon=tex?new Vector2(tex.width*scale,tex.height*scale):new Vector2()
      const button=tab.button?.width??0
      const close=this.#close===2||this.#close===1&&i===this.#current?16:0
      const parts=[icon.x,run[0],button,close].filter(Boolean)
      let width=l+r+parts.reduce((sum,v)=>sum+v,0)+Math.max(0,parts.length-1)*(s.h_separation??4)
      if(this.#maxWidth)width=Math.min(width,this.#maxWidth)
      height=Math.max(height,t+b+Math.max(fontLineHeight(font,s.font_size),icon.y,tab.button?.height??0,close))
      max=Math.max(width,max)
      total+=width
      items.push({index:i,run,width,icon,button,close})
    }
    if(this.#sizing===1){total=max*items.length;for(const entry of items)entry.width=max}
    total+=Math.max(0,items.length-1)*(s.tab_separation??0)
    return this.#metrics={items,max,total,height}
  }
  get_minimum_size(){
    const {max,total,height}=this.#measure()
    return new Vector2(this.#clip?max+(this.tab_count>1?32:0):total,height)
  }
  #positions(){
    const {items,total}=this.#measure(),w=this.size.x,h=this.size.y
    const overflow=this.#clip&&total>w
    const available=overflow?Math.max(0,w-32):w,gap=this.#style.tab_separation??0
    const entries:Positioned[]=[]
    let first=overflow?items.findIndex(t=>t.index>=this.#offset):0
    if(first<0)first=0
    if(overflow&&this.#reveal>=0){
      const wanted=items.findIndex(t=>t.index===this.#reveal)
      if(wanted>=0){
        first=Math.min(first,wanted)
        let width=items[wanted].width
        for(let i=wanted-1;i>=first;i--){
          width+=items[i].width+gap
          if(width>available){first=i+1;break}
        }
      }
    }
    this.#reveal=-1
    this.#offset=items[first]?.index??0
    const extra=Math.max(0,available-total)
    const expand=this.#sizing>=2&&!overflow
    let x=expand?0:Math.floor(extra*this.#align/2)
    for(let i=first;i<items.length;i++){
      const e=items[i]
      const size=expand?e.width+Math.floor((i+1)*extra/items.length)-Math.floor(i*extra/items.length):e.width
      if(x+size>available&&entries.length)break
      entries.push({...e,rect:rect(x,0,Math.min(available,size),h)})
      x+=size+gap
    }
    return {entries,available,overflow}
  }
  get_tab_offset(){this.#positions();return this.#offset}
  get_offset_buttons_visible(){return this.#positions().overflow}
  ensure_tab_visible(i:number){if(this.#tabs[i])this.#reveal=i}
  get_tab_rect(i:number){return this.#positions().entries.find(e=>e.index===i)?.rect??new Rect2()}
  get_tab_idx_at_point(point:Vector2){return this.#positions().entries.find(e=>e.rect.has_point(point))?.index??-1}
  override nativeGuiInput(e:PointerEvent2D){
    if('emulated' in e?e.emulated:e.emulatesMouse)return
    const {entries,available,overflow}=this.#positions(),x=e.position.x
    const entry=entries.find(item=>item.rect.has_point(e.position))
    if('relative' in e){
      const old=this.#hover
      this.#hover=entry?.index??-1
      if(this.#hover>=0&&old!==this.#hover)this.tab_hovered.emit(this.#hover)
      return
    }
    if(!e.pressed)return
    const button='button_index' in e?e.button_index:1
    if(button===4||button===5){
      if(this.scrolling_enabled){
        if(button===4)this.select_previous_available()
        else this.select_next_available()
        this.accept_event()
      }
      return
    }
    if(overflow&&x>=available&&button===1){
      const items=this.#measure().items,at=items.findIndex(t=>t.index===this.#offset)
      const direction=x<available+16?-1:1
      if(items[at+direction])this.#offset=items[at+direction].index
      this.accept_event()
      return
    }
    if(!entry)return
    const {index:i,rect:box}=entry
    const tab=this.#tabs[i]
    if(tab.disabled)return
    const right=box.end.x-this.#box(i).margins[2]
    if(button===3&&this.close_with_middle_mouse||button===1&&entry.close&&x>=right-entry.close)
      this.tab_close_pressed.emit(i)
    else if(button===1&&entry.button&&x>=right-entry.close-entry.button)this.tab_button_pressed.emit(i)
    else if(button===1||button===2){
      if(button===1||this.select_with_rmb){
        this.grab_focus(true)
        this.set_current_tab(this.#deselect&&this.#current===i?-1:i)
      }
      if(button===2)this.tab_rmb_clicked.emit(i)
      else this.tab_clicked.emit(i)
    }
  }
  drawCommands(m:Affine,out:DrawCommand[]){
    const s=this.#style,font=s.font??hostFont,h=this.size.y
    const {entries,overflow,available}=this.#positions()
    for(const entry of entries){
      const {index:i,rect:box,icon,run,close,button}=entry
      const tab=this.#tabs[i],hot=this.#hover===i
      const style=this.#box(i,hot),[l,t,r,b]=style.margins
      const color=tab.disabled?s.font_disabled_color??faint:i===this.#current?
        s.font_selected_color??ink:hot?s.font_hovered_color??ink:s.font_unselected_color??[.82,.82,.82,1]
      const left=box.position.x,right=box.end.x,gap=s.h_separation??4
      drawBox(out,compose(m,[1,0,0,1,left,0]),box.size,style)
      let x=left+l,end=right-r
      if(tab.icon){
        out.push({kind:'image',texture:tab.icon,transform:m,offset:new Vector2(x,(h-icon.y)/2),size:icon})
        x+=icon.x+gap
      }
      if(close){
        for(let j=-3;j<=3;j++)for(const direction of [-1,1])
          drawBox(out,compose(m,[1,0,0,1,end-8+j,h/2+direction*j]),new Vector2(2,2),{margins:empty,color})
        end-=close+gap
      }
      if(tab.button){
        out.push({kind:'image',texture:tab.button,transform:m,offset:new Vector2(end-button,(h-tab.button.height)/2),
          size:new Vector2(button,tab.button.height)})
        end-=button+gap
      }
      const at=out.length,y=t+(h-t-b-fontLineHeight(font,s.font_size))/2
      const outline=s.outline_size??font.outlineSize??0
      if(outline)paintRun(out,m,font,run,x,y,s.font_outline_color??[0,0,0,1],true,Infinity,s.font_size,outline)
      paintRun(out,m,font,run,x,y,color,false,Infinity,s.font_size)
      if(end-x<run[1]){
        const clip=bounds(compose(m,[1,0,0,1,x,0]),new Vector2(Math.max(0,end-x),h))
        for(let j=at;j<out.length;j++)out[j].clip=clip
      }
    }
    if(overflow){
      indicator(out,m,available+8,h/2,-1,this.#offset?ink:faint)
      indicator(out,m,available+24,h/2,1,ink)
    }
  }
}

export class TabContainer extends Container {
  readonly tab_selected=new Signal<[number]>(this)
  readonly tab_changed=new Signal<[number]>(this)
  readonly tab_clicked=new Signal<[number]>(this)
  readonly tab_hovered=new Signal<[number]>(this)
  readonly tab_button_pressed=new Signal<[number]>(this)
  readonly #bar:TabBar
  #pages:Control[]=[]
  #pending:Field[]=[]
  #requested?:number
  #bottom=0
  #show=true
  #all=false
  constructor(style:TabStyle={font:hostFont}){
    super()
    const bar=this.#bar=new TabBar(style)
    bar.name='_tab_bar'
    bar.size_flags_horizontal=3
    bar.tab_selected.connect(i=>this.tab_selected.emit(i))
    bar.tab_changed.connect(i=>{this.#sync();this.tab_changed.emit(i)})
    bar.tab_clicked.connect(i=>this.tab_clicked.emit(i))
    bar.tab_hovered.connect(i=>this.tab_hovered.emit(i))
    bar.tab_button_pressed.connect(i=>this.tab_button_pressed.emit(i))
    this.add_child(bar,false,1)
  }
  get gdmini_ui(){return this.#bar.gdmini_ui}
  set gdmini_ui(style:TabStyle){this.#bar.gdmini_ui=style;this.#dirty()}
  get gdmini_items(){return this.#bar.gdmini_items}
  set gdmini_items(fields:Field[]){
    this.#bar.gdmini_items=fields
    this.#pending=fields.filter(([i])=>i>=this.#pages.length)
  }
  #dirty(){this[invalidateMinSize]();this.queue_sort()}
  #sync(){
    this.#pages.forEach((page,i)=>{page.visible=i===this.current_tab})
    this.#dirty()
  }
  override [childOrderChanged](){
    const pages=this.get_children().filter((n):n is Control=>n instanceof Control&&!n.top_level)
    const before=this.#pages.slice()
    this.#pages=pages
    const retained=new Set(pages)
    // Keep runtime titles, icons, metadata and selection attached to their
    // page across child reordering. A newly added page starts from its name.
    for(let i=before.length-1;i>=0;i--)if(!retained.has(before[i])){
      before.splice(i,1)
      this.#bar.remove_tab(i)
    }
    for(let i=0;i<pages.length;i++){
      if(pages[i]===before[i])continue
      let from=before.indexOf(pages[i])
      if(from===-1){
        from=before.length
        before.push(pages[i])
        this.#bar.add_tab(pages[i].name)
      }
      if(from!==i){
        before.splice(i,0,before.splice(from,1)[0])
        this.#bar.move_tab(from,i)
      }
    }
    if(this.#pending.length)this.gdmini_items=this.#pending
    if(this.#requested!==undefined&&this.#requested<pages.length){
      this.#bar.current_tab=this.#requested
      this.#requested=undefined
    }
    this.#sync()
  }
  get_tab_bar(){return this.#bar}
  get_tab_count(){return this.#pages.length}
  get_tab_control(i:number){return this.#pages[i]??null}
  get_current_tab_control(){return this.get_tab_control(this.current_tab)}
  get_tab_idx_from_control(control:Control){return this.#pages.indexOf(control)}
  get_tab_idx_at_point(p:Vector2){return this.#bar.get_tab_idx_at_point(p.minus(this.#bar.position))}
  get current_tab(){return this.#bar.current_tab}
  set current_tab(v:number){
    if(!this.is_inside_tree()&&v>=this.#pages.length)this.#requested=v
    else this.#bar.current_tab=v
  }
  get_current_tab(){return this.current_tab}
  set_current_tab(v:number){this.current_tab=v}
  get_previous_tab(){return this.#bar.get_previous_tab()}
  select_previous_available(){return this.#bar.select_previous_available()}
  select_next_available(){return this.#bar.select_next_available()}
  get tab_alignment(){return this.#bar.tab_alignment}
  set tab_alignment(v:number){this.#bar.tab_alignment=v}
  get tab_sizing(){return this.#bar.tab_sizing}
  set tab_sizing(v:number){this.#bar.tab_sizing=v}
  get clip_tabs(){return this.#bar.clip_tabs}
  set clip_tabs(v:boolean){this.#bar.clip_tabs=v}
  get deselect_enabled(){return this.#bar.deselect_enabled}
  set deselect_enabled(v:boolean){this.#bar.deselect_enabled=v}
  get tab_focus_mode(){return this.#bar.focus_mode}
  set tab_focus_mode(v:number){this.#bar.focus_mode=v}
  get tabs_position(){return this.#bottom}
  set tabs_position(v:number){if(!valid(v,1))throw RangeError('Invalid tab position');this.#bottom=v;this.#dirty()}
  get tabs_visible(){return this.#show}
  set tabs_visible(v:boolean){this.#show=this.#bar.visible=v;this.#dirty()}
  get use_hidden_tabs_for_min_size(){return this.#all}
  set use_hidden_tabs_for_min_size(v:boolean){this.#all=v;this.#dirty()}
  set_tab_alignment(v:number){this.tab_alignment=v}
  get_tab_alignment(){return this.tab_alignment}
  set_tab_sizing(v:number){this.tab_sizing=v}
  get_tab_sizing(){return this.tab_sizing}
  set_clip_tabs(v:boolean){this.clip_tabs=v}
  get_clip_tabs(){return this.clip_tabs}
  set_deselect_enabled(v:boolean){this.deselect_enabled=v}
  get_deselect_enabled(){return this.deselect_enabled}
  set_tab_focus_mode(v:number){this.tab_focus_mode=v}
  get_tab_focus_mode(){return this.tab_focus_mode}
  set_tabs_position(v:number){this.tabs_position=v}
  get_tabs_position(){return this.tabs_position}
  set_tabs_visible(v:boolean){this.tabs_visible=v}
  are_tabs_visible(){return this.tabs_visible}
  set_use_hidden_tabs_for_min_size(v:boolean){this.use_hidden_tabs_for_min_size=v}
  get_use_hidden_tabs_for_min_size(){return this.use_hidden_tabs_for_min_size}
  set_tab_title(i:number,v:string){this.#bar.set_tab_title(i,v)}
  get_tab_title(i:number){return this.#bar.get_tab_title(i)}
  set_tab_icon(i:number,v:Texture|null){this.#bar.set_tab_icon(i,v)}
  get_tab_icon(i:number){return this.#bar.get_tab_icon(i)}
  set_tab_icon_max_width(i:number,v:number){this.#bar.set_tab_icon_max_width(i,v)}
  get_tab_icon_max_width(i:number){return this.#bar.get_tab_icon_max_width(i)}
  set_tab_button_icon(i:number,v:Texture|null){this.#bar.set_tab_button_icon(i,v)}
  get_tab_button_icon(i:number){return this.#bar.get_tab_button_icon(i)}
  set_tab_metadata(i:number,v:unknown){this.#bar.set_tab_metadata(i,v)}
  get_tab_metadata(i:number){return this.#bar.get_tab_metadata(i)}
  set_tab_tooltip(i:number,v:string){this.#bar.set_tab_tooltip(i,v)}
  get_tab_tooltip(i:number){return this.#bar.get_tab_tooltip(i)}
  set_tab_disabled(i:number,v:boolean){this.#bar.set_tab_disabled(i,v)}
  is_tab_disabled(i:number){return this.#bar.is_tab_disabled(i)}
  set_tab_hidden(i:number,v:boolean){this.#bar.set_tab_hidden(i,v)}
  is_tab_hidden(i:number){return this.#bar.is_tab_hidden(i)}
  #side(){return this.tab_alignment===1?0:this.gdmini_ui.side_margin??8}
  get_minimum_size(){
    let x=0,y=0
    for(const page of this.#pages){
      if(!this.#all&&page!==this.get_current_tab_control())continue
      const min=page.get_combined_minimum_size()
      x=Math.max(x,min.x)
      y=Math.max(y,min.y)
    }
    const [l,t,r,b]=(this.gdmini_ui.panel??panel).margins
    const min=this.#show?this.#bar.get_combined_minimum_size():new Vector2()
    return new Vector2(Math.max(x+l+r,this.#show?min.x+this.#side():0),y+t+b+min.y)
  }
  [sortContainerChildren](){
    const {x:w,y:h}=this.size,side=this.#side()
    const height=this.#show?this.#bar.get_combined_minimum_size().y:0
    this.#bar[fitChildRect](this.tab_alignment===2?side:0,this.#bottom?h-height:0,Math.max(0,w-side),height)
    const page=this.get_current_tab_control()
    if(page){
      const [l,t,r,b]=(this.gdmini_ui.panel??panel).margins
      fitControl(page,l,t+(this.#bottom?0:height),w-l-r,h-t-b-height)
    }
  }
  drawCommands(m:Affine,out:DrawCommand[]){
    const height=this.#show?this.#bar.size.y:0
    drawBox(out,compose(m,[1,0,0,1,0,this.#bottom?0:height]),new Vector2(this.size.x,this.size.y-height),
      this.gdmini_ui.panel??panel)
  }
}

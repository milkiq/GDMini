import {Signal,displayText,guiFocusLost,guiKey,invalidateMinSize,leaving,translationChanged} from './control.js'
import {nodeViewport} from './tree.js'
import {Button,buttonAccessory,type ButtonStyle} from './ui-button.js'
import {drawBox,type FlatBox} from './ui.js'
import {Vector2} from './value.js'
import {bounds,compose} from './affine.js'
import {fontLineHeight,hostFont,shape} from './font.js'
import type {Affine,DrawCommand,InputEventKey,Texture} from './ports.js'

import {available,drawPopup,popupGeometry,PopupScroll,popupRow as item,popupMargins as margins,
  popupInk as ink,popupFaint as faint,type PopupRow as Option,type PopupView as View,
  type PopupHandle as Popup,type Field} from './ui-popup-list.js'

const normal:FlatBox={margins:[10,4,10,4],color:[.13,.13,.13,.95],radius:3,smooth:true}
const accessory={width:16,height:12,left:false,alwaysSpace:true,box:normal}
export class OptionButton extends Button {
  readonly item_selected=new Signal<[number]>(this)
  readonly item_focused=new Signal<[number]>(this)
  readonly #items:Option[]=[]
  #selected=-1
  #fit=true
  #popup?:Popup
  #cursor=-1
  readonly #scroll=new PopupScroll()
  #minimum?:{style:ButtonStyle;size:Vector2}
  allow_reselect=false
  constructor(style:ButtonStyle={font:hostFont}){
    super(style)
    this.toggle_mode=true
    this.action_mode=0
    this.alignment=0
    const release=this[guiFocusLost],key=this[guiKey]
    this[guiFocusLost]=()=>{this.#close();release?.()}
    this[guiKey]=event=>{if(this.#popup)this.#key(event);else key?.(event)}
    this.pressed.connect(()=>{if(this.#popup)this.#close();else this.show_popup()})
  }
  override get [buttonAccessory](){return accessory}
  override [translationChanged](){super[translationChanged]();this.#dirty()}
  #dirty(){
    this.#minimum=undefined
    this[invalidateMinSize]()
  }
  #showSelected(){
    const entry=this.#items[this.#selected]
    this.text=entry?.text??''
    this.icon=entry?.icon??null
  }
  get selected(){return this.#selected}
  set selected(i:number){this.select(i)}
  get item_count(){return this.#items.length}
  set item_count(count:number){this.set_item_count(count)}
  get fit_to_longest_item(){return this.#fit}
  set fit_to_longest_item(value:boolean){this.#fit=value;this.#dirty()}
  get gdmini_items(){
    const data:Field[]=[]
    this.#items.forEach((entry,i)=>{
      for(const key of ['text','id','icon','disabled','separator','metadata','tooltip'] as const)
        data.push([i,key,entry[key]])
    })
    return data
  }
  set gdmini_items(data:Field[]){
    for(const [i,key,value] of data){
      const entry=this.#items[i]
      if(!entry)continue
      if(key==='text')entry.text=value as string
      else if(key==='id')entry.id=value as number
      else if(key==='icon')entry.icon=value as Texture|null
      else if(key==='disabled')entry.disabled=value as boolean
      else if(key==='separator')entry.separator=value as boolean
      else if(key==='tooltip')entry.tooltip=value as string
      else if(key==='metadata')entry.metadata=value
    }
    this.#showSelected()
    this.#dirty()
  }
  add_item(text:string,id=-1){this.add_icon_item(null,text,id)}
  add_icon_item(icon:Texture|null,text:string,id=-1){
    const first=!this.has_selectable_items()
    this.#items.push(item(text,id===-1?this.item_count:id,icon))
    if(first)this.select(this.item_count-1)
    this.#dirty()
  }
  add_separator(text=''){
    this.#items.push(item(text,-1,null,true))
    this.#dirty()
  }
  #at(i:number){return this.#items[i<0?this.item_count+i:i]}
  set_item_text(i:number,text:string){
    const entry=this.#at(i)
    if(entry){entry.text=text;if(entry===this.#items[this.#selected])this.text=text;this.#dirty()}
  }
  get_item_text(i:number){return this.#at(i)?.text??''}
  set_item_icon(i:number,icon:Texture|null){
    const entry=this.#at(i)
    if(entry){entry.icon=icon;if(entry===this.#items[this.#selected])this.icon=icon;this.#dirty()}
  }
  get_item_icon(i:number){return this.#at(i)?.icon??null}
  set_item_id(i:number,id:number){const entry=this.#at(i);if(entry)entry.id=id}
  get_item_id(i:number){return this.#at(i)?.id??-1}
  get_item_index(id:number){return this.#items.findIndex(entry=>entry.id===id)}
  set_item_disabled(i:number,v:boolean){const entry=this.#at(i);if(entry)entry.disabled=v}
  is_item_disabled(i:number){return this.#at(i)?.disabled??false}
  is_item_separator(i:number){return this.#at(i)?.separator??false}
  set_item_metadata(i:number,v:unknown){const entry=this.#at(i);if(entry)entry.metadata=v}
  get_item_metadata(i:number){return this.#at(i)?.metadata??null}
  set_item_tooltip(i:number,v:string){const entry=this.#at(i);if(entry)entry.tooltip=v}
  get_item_tooltip(i:number){return this.#at(i)?.tooltip??''}
  get_item_count(){return this.item_count}
  set_item_count(count:number){
    if(!Number.isSafeInteger(count)||count<0)throw RangeError('Invalid option count')
    if(count===this.item_count)return
    if(this.#selected>=count)this.select(count-1)
    if(count<this.item_count)this.#items.length=count
    while(this.item_count<count)this.#items.push(item())
    this.#dirty()
  }
  remove_item(i:number){
    if(!this.#at(i))return
    if(i<0)i+=this.item_count
    this.#items.splice(i,1)
    if(i===this.#selected)this.select(-1)
    this.#dirty()
  }
  clear(){
    this.#close()
    this.#items.length=0
    this.select(-1)
    this.#dirty()
  }
  select(index:number){
    if(index!==-1&&!this.#items[index])return
    this.#selected=index
    this.#showSelected()
  }
  get_selected(){return this.#selected}
  get_selected_id(){return this.#items[this.#selected]?.id??-1}
  get_selected_metadata(){return this.#items[this.#selected]?.metadata??null}
  get_selectable_item(from_last=false){
    for(let i=0;i<this.item_count;i++){
      const index=from_last?this.item_count-1-i:i
      if(available(this.#items[index]))return index
    }
    return -1
  }
  has_selectable_items(){return this.get_selectable_item()!==-1}
  set_fit_to_longest_item(v:boolean){this.fit_to_longest_item=v}
  is_fit_to_longest_item(){return this.#fit}
  set_allow_reselect(v:boolean){this.allow_reselect=v}
  get_allow_reselect(){return this.allow_reselect}
  #longest(){
    const s=this.gdmini_ui
    if(this.#minimum?.style===s)return this.#minimum.size
    const font=s.font??hostFont,[l,t,r,b]=(s.normal??normal).margins,gap=s.h_separation??4
    let w=0,h=accessory.height
    for(const entry of this.#items){
      const width=shape(font,displayText(this,entry.text),s.font_size)[0]
      w=Math.max(w,width+(entry.icon?entry.icon.width+(width?gap:0):0))
      h=Math.max(h,entry.icon?.height??0,entry.text?fontLineHeight(font,s.font_size):0)
    }
    const size=new Vector2(w+l+r+accessory.width+gap,h+t+b)
    this.#minimum={style:s,size}
    return size
  }
  override get_minimum_size(){return this.#fit?this.#longest():super.get_minimum_size()}
  #window(view:View){
    const [left,top,width,height]=bounds(this.screenMatrix(),this.size),s=this.gdmini_ui
    const rect=popupGeometry(view,s,this.item_count,left,top,Math.max(width,this.#longest().x),height)
    this.#scroll.clamp(this.item_count,rect.count)
    return rect
  }
  #focus(index:number,notify:boolean){
    if(!available(this.#items[index]))return
    const view=nodeViewport(this)
    if(!view)return
    const count=this.#window(view).count
    this.#scroll.reveal(index,count)
    if(this.#cursor===index)return
    this.#cursor=index
    if(notify)this.item_focused.emit(index)
  }
  show_popup(){
    const view=nodeViewport(this)
    if(!view||!this.is_visible_in_tree()||this.disabled||!this.item_count){
      this.set_pressed_no_signal(false)
      return
    }
    view.guiPopup?.close()
    this.grab_focus(true)
    this.set_pressed_no_signal(true)
    this.#scroll.reset()
    this.#focus(available(this.#items[this.#selected])?this.#selected:this.get_selectable_item(),false)
    const active:Popup={
      close:()=>{
        if(view.guiPopup===active)view.guiPopup=undefined
        if(this.#popup===active){
          this.#popup=undefined
          this.#cursor=-1
          this.#scroll.reset()
          this.set_pressed_no_signal(false)
        }
      },
      input:e=>this.#scroll.input(e,this.#window(view),this.item_count,i=>this.#focus(i,false),i=>this.#choose(i),()=>this.#close()),
      draw:out=>{
        if(this.disabled||!this.item_count||!this.is_visible_in_tree())active.close()
        else drawPopup(this,out,this.gdmini_ui,this.#items,this.#window(view),this.#scroll.offset,this.#cursor,this.#selected)
      }
    }
    this.#popup=view.guiPopup=active
  }
  #close(){this.#popup?.close()}
  override [leaving](){this.#close();super[leaving]()}
  #choose(index:number){
    if(!available(this.#items[index]))return
    this.#close()
    if(index===this.#selected&&!this.allow_reselect)return
    this.select(index)
    this.item_selected.emit(index)
  }
  #key(e:InputEventKey){
    if(!e.pressed)return
    if(e.keycode===4194306){this.#close();return}
    if(e.keycode===4194305)this.#close()
    else if(e.is_action('ui_accept')||e.keycode===4194309||e.keycode===32){
      if(!e.echo)this.#choose(this.#cursor)
    }else if(e.keycode===4194320||e.keycode===4194322){
      const sign=e.keycode===4194320?-1:1
      for(let step=1;step<=this.item_count;step++){
        const i=(this.#cursor+sign*step+this.item_count)%this.item_count
        if(available(this.#items[i])){this.#focus(i,true);break}
      }
    }else if(e.keycode===4194317||e.keycode===4194318)this.#focus(this.get_selectable_item(e.keycode===4194318),true)
    else return
    this.accept_event()
  }
  override drawCommands(m:Affine,out:DrawCommand[]){
    super.drawCommands(m,out)
    const x=this.size.x-16,y=Math.round(this.size.y/2)
    for(let i=0;i<5;i++)drawBox(out,compose(m,[1,0,0,1,x+i-4,y+i-2]),new Vector2(9-i*2,1),
      {margins,color:this.disabled?faint:ink})
  }
}

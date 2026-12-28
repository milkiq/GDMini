import {displayText} from './control.js'
import {drawBox,type FlatBox} from './ui.js'
import {Vector2,type Color} from './value.js'
import {compose} from './affine.js'
import {fontLineHeight,hostFont,paintRun,shape,type RGBA,type TextStyle} from './font.js'
import type {Node,nodeViewport} from './tree.js'
import type {Affine,DrawCommand,PointerEvent2D,Texture} from './ports.js'

export type PopupRow={
  text:string;id:number;icon:Texture|null;disabled:boolean;separator:boolean;metadata:unknown;tooltip:string
  checkable?:number;checked?:boolean;indeterminate?:boolean;indent?:number;icon_max_width?:number
  icon_modulate?:Color;submenu?:string
}
export type PopupStyle=TextStyle&{panel?:FlatBox;hover?:FlatBox;font_disabled_color?:RGBA;font_hover_color?:RGBA}
export type PopupView=NonNullable<ReturnType<typeof nodeViewport>>
export type PopupHandle=NonNullable<PopupView['guiPopup']>
export type Field=[index:number,key:string,value:unknown]
export const menuAnchor=/* @__PURE__ */Symbol('menuAnchor')
export const popupMargins=[0,0,0,0] as const
const popup:FlatBox={margins:popupMargins,color:[.115,.115,.115,1],radius:3,smooth:true,border:1,edge:[.5,.5,.5,.9]}
const highlight:FlatBox={margins:popupMargins,color:[.26,.37,.55,1]}
export const popupInk:RGBA=[.94,.94,.94,1],popupFaint:RGBA=[.7,.7,.7,.6]
export function available(entry:PopupRow|undefined){return !!entry&&!entry.disabled&&!entry.separator}
export function popupRow(text='',id=-1,icon:Texture|null=null,separator=false):PopupRow{
  return {text,id,icon,separator,disabled:false,tooltip:'',metadata:null}
}
export function popupGeometry(view:PopupView,style:TextStyle,size:number,left:number,top:number,width:number,height:number){
  const row=Math.ceil(fontLineHeight(style.font??hostFont,style.font_size))+8
  const w=Math.min(view.size.x,width)
  const x=Math.max(0,Math.min(view.size.x-w,left))
  const below=Math.max(0,view.size.y-top-height),above=Math.max(0,top)
  const flip=size*row>below&&above>below
  const count=Math.min(size,Math.max(1,Math.floor((flip?above:below)/row)))
  const y=Math.max(0,Math.min(view.size.y-count*row,flip?top-count*row:top+height))
  return {x,y,w,row,count}
}
type Geometry=ReturnType<typeof popupGeometry>
type Gesture={index:number;at:number;offset:number;moved:boolean}

export class PopupScroll {
  offset=0
  #drag?:Gesture
  reset(){this.offset=0;this.#drag=undefined}
  clamp(length:number,count:number){this.offset=Math.min(Math.max(0,this.offset),Math.max(0,length-count))}
  reveal(index:number,count:number){this.offset=Math.max(index-count+1,Math.min(this.offset,index))}
  input(e:PointerEvent2D,rect:Geometry,length:number,focus:(index:number)=>void,choose:(index:number)=>void,
      close:()=>void,hover?:(p:Vector2)=>void){
    if('emulated' in e?e.emulated:e.emulatesMouse)return true
    const {x,y,w,row,count}=rect,p=e.position
    const inside=p.x>=x&&p.x<x+w&&p.y>=y&&p.y<y+count*row
    const index=inside?this.offset+Math.floor((p.y-y)/row):-1
    const drag=this.#drag
    if('relative' in e){
      if(drag?.index===e.index&&e.index>=0&&count<length){
        const delta=drag.at-p.y
        if(Math.abs(delta)>5)drag.moved=true
        if(drag.moved)this.offset=Math.min(length-count,Math.max(0,drag.offset+Math.round(delta/row)))
      }else if(inside)focus(index)
      else if(e.index<0)hover?.(p)
      return true
    }
    if('button_index' in e&&e.button_index!==1){
      if(e.pressed&&(e.button_index===4||e.button_index===5))
        this.offset=Math.min(length-count,Math.max(0,this.offset+(e.button_index===5?1:-1)))
      return true
    }
    if(e.pressed){
      if(!inside){close();return true}
      if(!drag)this.#drag={index:e.index,at:p.y,offset:this.offset,moved:false}
      return true
    }
    // The release of the press which opened a menu belongs to BaseButton.
    if(!drag)return false
    if(drag.index===e.index){
      this.#drag=undefined
      if(!drag.moved&&!e.canceled&&inside)choose(index)
    }
    return true
  }
}

export function drawPopup(owner:Node,out:DrawCommand[],style:PopupStyle,items:readonly PopupRow[],
  {x,y,w,row,count}:Geometry,offset:number,cursor:number,selected=-1){
  const m:Affine=[1,0,0,1,x,y],font=style.font??hostFont
  const margins=popupMargins
  drawBox(out,m,new Vector2(w,row*count),style.panel??popup)
  for(let j=0;j<count;j++){
    const index=offset+j,entry=items[index]
    const top=row*j,center=top+row/2
    const color=entry.disabled||entry.separator?style.font_disabled_color??popupFaint:
      index===cursor?style.font_hover_color??style.font_color??popupInk:style.font_color??popupInk
    if(index===cursor&&available(entry))
      drawBox(out,compose(m,[1,0,0,1,1,top+1]),new Vector2(w-2,row-2),style.hover??highlight)
    const at=out.length
    if(index===selected)drawBox(out,compose(m,[1,0,0,1,7,center-3]),new Vector2(6,6),{margins,color,radius:3})
    let start=18
    if(entry.checkable){
      const radio=entry.checkable===2
      drawBox(out,compose(m,[1,0,0,1,6,center-6]),new Vector2(12,12),{margins,radius:radio?6:2,edge:color,border:1})
      if(entry.indeterminate||entry.checked){
        const height=entry.indeterminate?2:6
        drawBox(out,compose(m,[1,0,0,1,9,center-height/2]),new Vector2(6,height),{margins,color,radius:radio?3:0})
      }
      start+=6
    }
    start+=(entry.indent??0)*10
    if(entry.icon){
      const factor=Math.min(1,(row-6)/entry.icon.height,entry.icon_max_width?entry.icon_max_width/entry.icon.width:1)
      const size=new Vector2(entry.icon.width*factor,entry.icon.height*factor)
      out.push({kind:'image',texture:entry.icon,transform:m,offset:new Vector2(start,center-size.y/2),size,tint:entry.icon_modulate})
      start+=size.x+4
    }
    const run=shape(font,displayText(owner,entry.text),style.font_size)
    paintRun(out,m,font,run,start,center-fontLineHeight(font,style.font_size)/2,color,false,Infinity,style.font_size)
    if(entry.separator&&w>start+run[1]+14)
      drawBox(out,compose(m,[1,0,0,1,start+run[1]+6,center]),new Vector2(w-start-run[1]-14,1),{margins,color})
    if(entry.submenu)for(let i=0;i<5;i++)
      drawBox(out,compose(m,[1,0,0,1,w-12+i,center-4+i]),new Vector2(1,9-2*i),{margins,color})
    for(let i=at;i<out.length;i++)out[i].clip=[x,y+top,w,row]
  }
}

import {displayText} from './control.js'
import {cells,children,type Cell,type TreeItem} from './ui-tree-item.js'
import type {Tree} from './ui-tree.js'
import type {FlatBox} from './ui.js'
import {Vector2,Rect2} from './value.js'
import {fontLineHeight,hostFont,shape,type RGBA,type TextStyle} from './font.js'
import {cropSprite} from './sprite-region.js'

export type TreeStyle=TextStyle&{
  panel?:FlatBox;focus?:FlatBox;selected?:FlatBox;selected_focus?:FlatBox;hovered?:FlatBox
  hovered_selected?:FlatBox;hovered_selected_focus?:FlatBox;cursor?:FlatBox;cursor_unfocused?:FlatBox
  title_button_normal?:FlatBox;title_button_pressed?:FlatBox;title_button_hover?:FlatBox
  title_button_color?:RGBA;font_hovered_color?:RGBA;font_selected_color?:RGBA;font_hovered_selected_color?:RGBA
  font_disabled_color?:RGBA;guide_color?:RGBA;item_margin?:number;h_separation?:number;v_separation?:number
  check_h_separation?:number;icon_h_separation?:number;button_margin?:number
}
export type Column={title:string;tooltip:string;align:number;min:number;ratio:number;expand:boolean;clip:boolean}
export type Row={item:TreeItem;depth:number;y:number;height:number}
export type Layout={
  view:Vector2;rows:Row[];indices:Map<TreeItem,number>;x:number[];widths:number[]
  body:Rect2;title:number;width:number;height:number;vbar:boolean;hbar:boolean
}
export const panel:FlatBox={margins:[4,4,4,5],color:[.1,.1,.1,.6],smooth:true,radius:3}
export const header:FlatBox={margins:[4,4,4,4],color:[0,0,0,.6],smooth:true,radius:3}
export function column():Column{return {title:'',tooltip:'',align:1,min:0,ratio:1,expand:true,clip:false}}
export function rowAt(rows:Row[],y:number){
  let lo=0,hi=rows.length
  while(lo<hi){
    const mid=(lo+hi)>>1,r=rows[mid]
    if(r.y+r.height<=y)lo=mid+1
    else hi=mid
  }
  return lo
}
export function cellText(tree:Tree,c:Cell){
  let text=c.text
  if(c.mode===2){
    if(text){
      text=text.split(',').find((s,i)=>{const id=s.split(':')[1];return (id?parseInt(id,10)||0:i)===c.value})?.split(':')[0]??''
    }else text=String(+c.value.toFixed(8))
  }
  if(!c.editable||c.mode!==0)text=displayText(tree,text)
  return c.suffix?text+' '+displayText(tree,c.suffix):text
}
export function iconSize(c:Cell){
  if(!c.icon)return new Vector2()
  const {x,y}=c.region.size
  const size=x&&y?c.region.size:new Vector2(c.icon.width,c.icon.height)
  return c.maxWidth>0&&c.maxWidth<size.x?size.times(c.maxWidth/size.x):size
}
export function cellIcon(c:Cell){
  const icon=c.icon,{position:p,size:s}=c.region
  return icon&&s.x&&s.y?cropSprite(icon,p.x,p.y,s.x,s.y,true):icon
}
export function span(item:TreeItem,i:number,widths:number[]){
  let width=widths[i]
  if(item[cells][i].expand)for(let k=i+1;k<widths.length;k++){
    const c=item[cells][k]
    if(c.editable||c.mode||c.text||c.icon||c.buttons.length)break
    width+=widths[k]
  }
  return width
}
export function titleHeight(tree:Tree){
  if(!tree.column_titles_visible)return 0
  const s=tree.gdmini_ui,[,t,,b]=(s.title_button_normal??header).margins
  return fontLineHeight(s.font??hostFont,s.font_size)+t+b
}
// The layout snapshot is shared by drawing, keyboard traversal, scrolling and
// pointer hit tests. Scrolling leaves row offsets and column widths unchanged.
export function measureTree(tree:Tree,columns:Column[],view:Vector2,sw:number,sh:number):Layout{
  const s=tree.gdmini_ui,font=s.font??hostFont,line=fontLineHeight(font,s.font_size)
  const [l,t,r,b]=(s.panel??panel).margins,[tl,,tr]=(s.title_button_normal??header).margins
  const sep=s.h_separation??4,indent=s.item_margin??16,title=titleHeight(tree)
  const widths=columns.map(c=>title?Math.max(c.min,Math.trunc(shape(font,displayText(tree,c.title),s.font_size)[0]+tl+tr)):c.min)
  const rows:Row[]=[],indices=new Map<TreeItem,number>()
  let height=0
  function visit(item:TreeItem,depth:number){
    if(!item.visible)return
    if(depth>0){
      let h=Math.max(line,item.custom_minimum_height)
      for(let i=0;i<columns.length;i++){
        const c=item[cells][i]
        let min=i===0?depth*indent:sep
        if(c.mode===1||c.mode===2){min+=16+sep;h=Math.max(h,16)}
        if(c.icon){const size=iconSize(c);min+=size.x+(s.icon_h_separation??4);h=Math.max(h,size.y)}
        for(const btn of c.buttons){min+=btn.texture.width+8+(s.button_margin??4);h=Math.max(h,btn.texture.height)}
        if(!columns[i].clip){
          if(c.overrun===0)min+=shape(font,cellText(tree,c),s.font_size)[0]
          widths[i]=Math.max(widths[i],Math.ceil(min))
        }
      }
      h+=2*(s.v_separation??4)
      indices.set(item,rows.length)
      rows.push({item,depth,y:height,height:h})
      height+=h
    }
    if(!item.collapsed)for(const child of item[children])visit(child,depth+1)
  }
  const root=tree.get_root()
  if(root)visit(root,tree.hide_root?0:1)
  const minimum=widths.reduce((a,v)=>a+v,0),spaceW=view.x-l-r,spaceH=view.y-t-b-title
  let hbar=tree.scroll_horizontal_enabled&&minimum>spaceW,vbar=tree.scroll_vertical_enabled&&height>spaceH
  if(hbar&&tree.scroll_vertical_enabled&&height>spaceH-sh)vbar=true
  if(vbar&&tree.scroll_horizontal_enabled&&minimum>spaceW-sw)hbar=true
  const body=new Rect2(new Vector2(l,t+title),new Vector2(Math.max(0,spaceW-(vbar?sw:0)),Math.max(0,spaceH-(hbar?sh:0))))
  const extra=body.size.x-minimum,total=columns.reduce((sum,c)=>sum+(c.expand?c.ratio:0),0)
  const x:number[]=[]
  let width=0
  for(let i=0;i<widths.length;i++){
    const c=columns[i]
    if(c.expand&&total>0&&extra>=total)widths[i]+=Math.trunc(extra*c.ratio/total)
    x.push(width)
    width+=widths[i]
  }
  return {view,rows,indices,x,widths,body,title,width,height,hbar,vbar}
}

import {displayText} from './control.js'
import {bounds,compose,intersect,type Bounds} from './affine.js'
import {fontLineHeight,hostFont,paintRun,shape,type RGBA} from './font.js'
import {Color,Vector2} from './value.js'
import {drawBox,type FlatBox} from './ui.js'
import {cells,type TreeItem} from './ui-tree-item.js'
import {cellIcon,cellText,header,iconSize,panel,rowAt,span,type Column,type Layout} from './ui-tree-layout.js'
import type {Tree} from './ui-tree.js'
import type {Affine,DrawCommand} from './ports.js'

const margins=[0,0,0,0] as const
const highlight:FlatBox={margins,color:[1,1,1,.3],radius:3,smooth:true}
const hover:FlatBox={margins,color:[1,1,1,.07],radius:3,smooth:true}
const active:FlatBox={...highlight,color:[1,1,1,.4]}
const focus:FlatBox={margins,border:2,edge:[1,1,1,.75],radius:3,smooth:true}
const white:RGBA=[1,1,1,1],normal:RGBA=[.65,.65,.65,1],hot:RGBA=[.95,.95,.95,1]
const at=(m:Affine,x:number,y:number)=>compose(m,[1,0,0,1,x,y])
const rgba=(c:Color):RGBA=>[c.r,c.g,c.b,c.a]
type Hover={item:TreeItem;column:number;button:number}
export function drawTree(tree:Tree,m:Affine,out:DrawCommand[],layout:Layout,columns:Column[],
    hovered:Hover|undefined,hoverTitle:number,pressedTitle:number){
  const {body,rows,x,widths,title,view}=layout,s=tree.gdmini_ui,font=s.font??hostFont
  const line=fontLineHeight(font,s.font_size),focused=tree.has_focus(true)
  const scroll=tree.get_scroll(),left=body.position.x-Math.trunc(scroll.x),top=body.position.y-Math.trunc(scroll.y)
  const clip=bounds(at(m,body.position.x,body.position.y),body.size)
  const box=(x:number,y:number,w:number,h:number,b:FlatBox)=>{
    if(w>0&&h>0)drawBox(out,at(m,x,y),new Vector2(w,h),b)
  }
  const cut=(from:number,rect:Bounds)=>{for(let j=from;j<out.length;j++)out[j].clip=rect}
  const text=(value:string,x:number,y:number,width:number,ink:RGBA,align:number,ellipsis=true)=>{
    if(!value||width<=0)return
    const run=shape(font,value,s.font_size)
    if(ellipsis&&run[1]>width){
      const dots=shape(font,'…',s.font_size)
      if(dots[1]>width)return
      let count=0
      while(count<run[2].length&&run[2][count][1]+dots[1]<=width)count++
      const advance=count?run[2][count-1][1]:0
      if(count>1)paintRun(out,m,font,[advance,advance,run[2].slice(0,count-1)],x,y,ink,false,Infinity,s.font_size)
      paintRun(out,m,font,dots,x+advance,y,ink,false,Infinity,s.font_size)
      return
    }
    if(align===1)x+=Math.max(0,(width-run[1])/2)
    else if(align===2)x+=Math.max(0,width-run[1])
    paintRun(out,m,font,run,x,y,ink,false,Infinity,s.font_size)
  }
  drawBox(out,m,view,s.panel??panel)
  if(title){
    const y=body.position.y-title
    const headerClip=bounds(at(m,body.position.x,y),new Vector2(body.size.x,title))
    for(let i=0;i<columns.length;i++){
      const col=columns[i],a=left+x[i],width=widths[i],start=out.length
      const style=(pressedTitle===i?s.title_button_pressed:hoverTitle===i?s.title_button_hover:undefined)??
        (hoverTitle===i?hover:s.title_button_normal??header)
      box(a,y,width,title,style)
      text(displayText(tree,col.title),a+4,y+(title-line)/2,width-8,s.title_button_color??white,col.align)
      cut(start,intersect(headerClip,bounds(at(m,a,y),new Vector2(width,title))))
    }
  }
  for(let k=rowAt(rows,scroll.y);k<rows.length;k++){
    const row=rows[k],item=row.item,h=row.height,y=top+row.y,mid=y+h/2
    if(y>=body.end.y)break
    const indent=row.depth*(s.item_margin??16),over=hovered?.item===item
    for(let i=0;i<columns.length;i++){
      const c=item[cells][i],a=left+x[i],w=span(item,i,widths)
      if(a+w<=body.position.x||a>=body.end.x||!w)continue
      const start=out.length,hoveredCell=over&&(tree.select_mode===1||hovered.column===i)
      const selected=c.selected&&c.selectable
      const bg=selected?hoveredCell?(focused?s.hovered_selected_focus:s.hovered_selected)??active:
        (focused?s.selected_focus:s.selected)??highlight:hoveredCell?s.hovered??hover:undefined
      if(c.bg)box(a,y,w,h,c.outline?{margins,border:1,edge:rgba(c.bg)}:{margins,color:rgba(c.bg)})
      if(bg)box(a,y,w,h,bg)
      if(k>0)box(a,y,w,1,{margins,color:s.guide_color??[.7,.7,.7,.25]})
      const ink=c.fg?rgba(c.fg):selected?(hoveredCell?s.font_hovered_selected_color:s.font_selected_color)??white:
        hoveredCell?s.font_hovered_color??hot:s.font_color??normal
      let begin=a+(i===0?indent:s.h_separation??4),end=a+w
      if(i===0&&!tree.hide_folding&&!item.disable_folding&&item.get_child_count()){
        for(let j=0;j<5;j++){
          if(item.collapsed)box(begin-10+j,mid-4+j,1,9-j*2,{margins,color:ink})
          else box(begin-12+j,mid-2+j,9-j*2,1,{margins,color:ink})
        }
      }
      if(c.mode===1){
        const color=c.editable?ink:s.font_disabled_color??[.875,.875,.875,.5]
        box(begin+1,mid-7,14,14,{margins,border:1,edge:color,radius:2})
        if(c.indeterminate)box(begin+4,mid-1,8,2,{margins,color})
        else if(c.checked){
          for(let j=0;j<3;j++)box(begin+4+j,mid+j-1,2,2,{margins,color})
          for(let j=0;j<6;j++)box(begin+6+j,mid+1-j,2,2,{margins,color})
        }
        begin+=16+(s.check_h_separation??4)
      }
      if(c.icon){
        const size=iconSize(c),offset=new Vector2(begin,mid-size.y/2)
        out.push({kind:'image',texture:cellIcon(c)!,size,offset,transform:m,tint:c.tint})
        if(c.overlay)out.push({kind:'image',texture:c.overlay,size,offset,transform:m})
        begin+=size.x+(s.icon_h_separation??4)
      }
      if(c.buttons.length){
        for(let j=c.buttons.length-1;j>=0;j--){
          const btn=c.buttons[j],texture=btn.texture,rect=tree.get_item_area_rect(item,i,j)
          end=rect.position.x-(s.button_margin??4)
          if(hoveredCell&&hovered?.button===j&&!btn.disabled)box(rect.position.x,y,rect.size.x,h,highlight)
          const tint=btn.disabled?new Color(btn.color.r,btn.color.g,btn.color.b,btn.color.a*.5):btn.color
          out.push({kind:'image',texture,transform:m,tint,size:new Vector2(texture.width,texture.height),
            offset:new Vector2(rect.position.x+4,mid-texture.height/2)})
        }
      }
      if(c.mode===2&&c.editable){
        for(let j=0;j<4;j++){
          box(end-12+j,mid+2+j,7-j*2,1,{margins,color:ink})
          if(!c.text)box(end-12+j,mid-3-j,7-j*2,1,{margins,color:ink})
        }
        end-=16
      }
      if(c.mode!==3)text(cellText(tree,c),begin,mid-line/2,end-begin-2,ink,c.align,c.overrun>=3)
      if(tree.select_mode===2&&tree.get_selected()===item&&tree.get_selected_column()===i)
        box(a,y,w,h,(focused?s.cursor:s.cursor_unfocused)??focus)
      cut(start,intersect(clip,bounds(at(m,a,y),new Vector2(w,h))))
      if(c.expand)while(i+1<columns.length&&x[i+1]<a-left+w)i++
    }
  }
  if(focused)drawBox(out,m,view,s.focus??focus)
}

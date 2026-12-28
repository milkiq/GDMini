import {Color,Vector2} from './value.js'
import {compose} from './affine.js'
import type {Affine,DrawCommand} from './ports.js'
import {paint,type FlatBox,type StyleBox} from './ui-stylebox-base.js'
import {drawNinePatch} from './ui-nine-patch.js'
export type {FlatBox,StyleBox} from './ui-stylebox-base.js'

declare const GDMINI_UI_STYLEBOX_LINE:boolean
declare const GDMINI_UI_STYLEBOX_TEXTURE:boolean
// Share the Control painter with CanvasItem without depending on Control.
// The drawing list records geometry and colours at the time of the call.
export function drawStyleBox(out:DrawCommand[],matrix:Affine,size:Vector2,style:StyleBox,origin:Vector2){
  drawBox(out,matrix,size,style[paint](),origin)
}

// The stock rounded rectangle uses a polygonal arc with two concentric
// rings. Interpolating alpha normal to each side reproduces the AA ramp.
// Cache only the corner, independent of each control's size, colour or state.
type Arc=readonly {pad:number;fringe:readonly number[]}[]
const corners=new Map<number,Arc>()
function cornerRows(radius:number,detail:number,smooth:boolean):Arc{
  const key=radius*64+detail*2+Number(smooth)
  const cached=corners.get(key)
  if(cached)return cached
  const arc=[]
  const step=Math.PI/(2*detail),unit=Math.cos(step*.5)
  for(let row=0;row<radius;row++){
    const y=radius-row-.5,fringe=[]
    let pad=0
    for(;pad<radius;pad++){
      const x=radius-pad-.5
      const angle=(Math.floor(Math.atan2(y,x)/step)+.5)*step
      const distance=(x*Math.cos(angle)+y*Math.sin(angle))/unit
      const alpha=smooth?radius+.5-distance:Number(distance<=radius)
      if(alpha>=1)break
      if(alpha>0)fringe.push(alpha)
    }
    arc.push({pad,fringe})
  }
  if(corners.size>=128)corners.clear()
  corners.set(key,arc)
  return arc
}

declare const GDMINI_UI_ASYMMETRIC:boolean
type BoxPaint=(x:number,y:number,w:number,h:number,a:number,c:Color)=>void

// Project the two rounded rings onto horizontal spans. Splitting only at
// endpoints and partial-coverage pixels avoids a full-resolution bitmap.
function drawSides(box:FlatBox,w:number,h:number,fill:Color,paint:BoxPaint){
  const edge=new Color(...(box.edge??[0,0,0,0]))
  const widths=box.widths??Array(4).fill(box.border??0)
  const fit=(a:number,b:number,max:number)=>Math.min(1,max/(Math.max(0,a)+Math.max(0,b)||1))
  const [left,top,right,bottom]=widths.map((v,i)=>Math.max(0,v)*fit(v,widths[(i+2)%4],i%2?h:w))
  const radii=box.corners??Array(4).fill(box.radius??0)
  const cuts=new Set([0,top,h-bottom,h])
  function ring(x:number,y:number,width:number,height:number,input:readonly number[]){
    const angles=input.map((r,i)=>{
      const v=Math.max(0,Math.min(1024,Math.floor(r*Math.min(fit(r,input[i^1],width),fit(r,input[3-i],height)))))
      const from=i<2?y:y+height
      for(let j=1;j<=v;j++)cuts.add(i<2?from+j:from-j)
      return cornerRows(v,box.detail??8,!!box.smooth)
    })
    return (row:number,points:Set<number>)=>{
      if(row<y||row>=y+height)return ()=>0
      const a=Math.floor(row-y),b=Math.floor(y+height-row)
      const l=angles[0][a]??angles[3][b],r=angles[1][a]??angles[2][b]
      const start=x+(l?.pad??0),end=x+width-(r?.pad??0)
      points.add(start);points.add(end)
      if(l)for(let i=1;i<=l.fringe.length;i++)points.add(start-i)
      if(r)for(let i=1;i<=r.fringe.length;i++)points.add(end+i)
      return (pos:number)=>{
        if(pos<start)return l?.fringe[l.fringe.length-Math.ceil(start-pos)]??0
        if(pos>=end)return r?.fringe[r.fringe.length-1-Math.floor(pos-end)]??0
        return 1
      }
    }
  }
  const outer=ring(0,0,w,h,radii)
  const inner=ring(left,top,Math.max(0,w-left-right),Math.max(0,h-top-bottom),
    radii.map((r,i)=>r-Math.min(i===0||i===3?left:right,i<2?top:bottom)))
  const ys=Array.from(cuts).sort((a,b)=>a-b)
  for(let i=1;i<ys.length;i++){
    const y=ys[i-1],height=ys[i]-y,mid=y+height/2
    const points=new Set<number>()
    const outside=outer(mid,points),inside=inner(mid,points)
    const xs=Array.from(points).sort((a,b)=>a-b)
    for(let j=1;j<xs.length;j++){
      const x=xs[j-1],width=xs[j]-x,pos=x+width/2
      const coverage=outside(pos)
      if(!coverage)continue
      const center=Math.min(coverage,inside(pos))
      if(center===coverage){if(fill.a)paint(x,y,width,height,coverage,fill);continue}
      if(!center){if(edge.a)paint(x,y,width,height,coverage,edge);continue}
      const a=center*fill.a,b=(coverage-center)*edge.a,total=a+b
      if(total)paint(x,y,width,height,1,new Color((fill.r*a+edge.r*b)/total,(fill.g*a+edge.g*b)/total,
        (fill.b*a+edge.b*b)/total,total))
    }
  }
}

// Non-overlapping strips keep translucent boxes single blended.
export function drawBox(out:DrawCommand[],m:Affine,size:Vector2,box:FlatBox,origin?:Vector2){
  let {x:w,y:h}=size
  if((typeof GDMINI_UI_STYLEBOX_LINE==='undefined'||GDMINI_UI_STYLEBOX_LINE)&&box.line){
    // StyleBoxLine converts the local rectangle to integer coordinates
    // before applying its along-axis extensions. A transform stays fractional.
    const {vertical,thickness,begin,end}=box.line
    const x=origin?.x??0,y=origin?.y??0
    const left=Math.trunc(Math.trunc(x)-(vertical?0:begin))-x
    const top=Math.trunc(Math.trunc(y)-(vertical?begin:0))-y
    const span=Math.trunc(Math.trunc(vertical?h:w)+Math.fround(begin+end))
    if(thickness>0&&span>0&&box.color?.[3])out.push({kind:'rect',color:new Color(...box.color),
      transform:compose(m,[1,0,0,1,left,top]),size:vertical?new Vector2(thickness,span):new Vector2(span,thickness)})
    return
  }
  if((typeof GDMINI_UI_STYLEBOX_TEXTURE==='undefined'||GDMINI_UI_STYLEBOX_TEXTURE)&&box.patch){
    drawNinePatch(out,m,size,box.patch.texture,box.patch,box.expand)
    return
  }
  const color=new Color(...(box.color??[0,0,0,0]))
  if(typeof GDMINI_UI_ASYMMETRIC==='undefined'||GDMINI_UI_ASYMMETRIC){
    if(box.expand){
      const [left,top,right,bottom]=box.expand
      w+=left+right;h+=top+bottom
      if(w<=0||h<=0)return
      m=compose(m,[1,0,0,1,-left,-top])
      size=new Vector2(w,h)
    }
    if(box.widths||box.corners){
      if(w>0&&h>0)drawSides(box,w,h,color,rect)
      return
    }
  }
  if(box.edge&&box.border){
    const x=Math.min(box.border,w/2),y=Math.min(box.border,h/2)
    const edge=new Color(...box.edge)
    const radius=Math.min(box.radius??0,Math.floor(w/2),Math.floor(h/2))
    if(radius){
      const border=box.border
      if(2*border>=Math.min(w,h)){
        drawBox(out,m,size,{...box,border:0,expand:undefined,color:box.edge})
        return
      }
      const outer=cornerRows(radius,box.detail??8,!!box.smooth)
      const inner=cornerRows(Math.max(0,radius-border),box.detail??8,!!box.smooth)
      const band=Math.max(radius,border)
      // Composite edge and center coverage once per texel. Drawing a smaller
      // rounded box on top would bleed a translucent border into its center.
      const span=(row:number,dy:number,dh:number)=>{
        const a=outer[row],left=a?.pad??0
        if(a)for(let i=0;i<a.fringe.length;i++){
          const start=left-a.fringe.length+i
          rect(start,dy,1,dh,a.fringe[i],edge)
          rect(w-start-1,dy,1,dh,a.fringe[i],edge)
        }
        if(row<border){rect(left,dy,w-left*2,dh,1,edge);return}
        const b=inner[row-border],cut=border+(b?.pad??0),end=cut-(b?.fringe.length??0)
        rect(left,dy,end-left,dh,1,edge)
        rect(w-end,dy,end-left,dh,1,edge)
        if(b)for(let i=0;i<b.fringe.length;i++){
          const t=b.fringe[i],e=edge.a*(1-t),v=color.a*t,alpha=e+v
          if(!alpha)continue
          const mix=new Color((edge.r*e+color.r*v)/alpha,(edge.g*e+color.g*v)/alpha,
                              (edge.b*e+color.b*v)/alpha,alpha)
          rect(end+i,dy,1,dh,1,mix)
          rect(w-end-i-1,dy,1,dh,1,mix)
        }
        if(color.a)rect(cut,dy,w-cut*2,dh)
      }
      for(let row=0;row<band;row++){
        span(row,row,1)
        span(row,h-row-1,1)
      }
      span(band,band,h-2*band)
      return
    }
    for(const [dx,dy,width,height] of [[0,0,w,y],[0,h-y,w,y],[0,y,x,h-y*2],[w-x,y,x,h-y*2]]){
      if(width>0&&height>0)out.push({kind:'rect',color:edge,size:new Vector2(width,height),transform:compose(m,[1,0,0,1,dx,dy])})
    }
    if(color.a)rect(x,y,w-2*x,h-2*y)
    return
  }
  if(!color.a)return
  function rect(x:number,y:number,width:number,height:number,alpha=1,paint=color){
    if(width<=0||height<=0||alpha<=0)return
    const fill=alpha===1?paint:new Color(paint.r,paint.g,paint.b,paint.a*alpha)
    out.push({kind:'rect',color:fill,size:new Vector2(width,height),transform:compose(m,[1,0,0,1,x,y])})
  }
  const r=Math.min(box.radius??0,Math.floor(w/2),Math.floor(h/2))
  rect(0,r,w,h-r*2)
  if(!r)return
  const arc=cornerRows(r,box.detail??8,!!box.smooth)
  for(let y=0;y<r;y++){
    const {pad,fringe}=arc[y]
    for(const row of [y,h-1-y]){
      rect(pad,row,w-2*pad,1)
      for(let i=0;i<fringe.length;i++){
        const left=pad-fringe.length+i
        rect(left,row,1,1,fringe[i])
        rect(w-1-left,row,1,1,fringe[i])
      }
    }
  }
}

import {Color,Vector2,vectorDot} from './value.js'
import type {DrawCommand,Affine} from './ports.js'
import {lineMesh} from './line-mesh.js'

export type DrawBuffer={transform:Affine;commands:DrawCommand[]}
const solid=/* @__PURE__ */new Color(1,1,1)
const clear=/* @__PURE__ */new Color(1,1,1,0)
const fullTurn=Math.PI*2

// Remove duplicate points and the extra closing segment used to hide a
// polyline seam. Keep the caller's PackedVector2Array independent of the cache.
function pathOf(points:readonly Vector2[]){
  const path:Vector2[]=[]
  for(const p of points)if(!path.length||!p.equals(path[path.length-1]))path.push(p)
  const n=path.length
  if(n>=5&&path[0].equals(path[n-2])&&path[1].equals(path[n-1]))path.pop()
  const closed=path.length>3&&path[0].equals(path[path.length-1])
  if(closed)path.pop()
  return {path,closed}
}

function join(indices:number[],a:number,b:number,bands:number){
  for(let k=0;k<bands-1;k++)indices.push(a+k,b+k,b+k+1,a+k,b+k+1,a+k+1)
}

// A one-pixel alpha ramp on either side of the nominal edge gives both
// backends the same coverage without relying on framebuffer multisampling.
// Limit the miter at a reversal so a narrow joint cannot grow into a spike.
function smoothStroke(path:Vector2[],width:number,closed:boolean){
  const points:Vector2[]=[],colors:Color[]=[],indices:number[]=[]
  const n=path.length,outer=(width+1)/2,inner=Math.max(0,(width-1)/2)
  const ink=width>=1?solid:new Color(1,1,1,width)
  const edges=path.map((p,i)=>path[(i+1)%n].minus(p).normalized())
  const normal=(p:Vector2)=>new Vector2(p.y,-p.x)
  function row(center:Vector2,axis:Vector2,c:Color){
    const i=points.length
    points.push(center.plus(axis.times(outer)),center.plus(axis.times(inner)),
      center.minus(axis.times(inner)),center.minus(axis.times(outer)))
    colors.push(clear,c,c,clear)
    if(i)join(indices,i-4,i,4)
  }
  const cap=Math.min(.5,path[1].minus(path[0]).length()/2,path[n-1].minus(path[n-2]).length()/2)
  for(let i=0;i<n;i++){
    const p=path[i]
    if(!closed&&i===0){
      const axis=normal(edges[0])
      row(p.minus(edges[0].times(.5)),axis,clear)
      row(p.plus(edges[0].times(cap)),axis,ink)
    }else if(!closed&&i===n-1){
      const axis=normal(edges[i-1])
      row(p.minus(edges[i-1].times(cap)),axis,ink)
      row(p.plus(edges[i-1].times(.5)),axis,clear)
    }else{
      const left=normal(edges[(i+n-1)%n]),right=normal(edges[i])
      const mid=left.plus(right).normalized(),dot=vectorDot(left,mid)
      if(dot>.5)row(p,mid.times(1/dot),ink)
      else{
        row(p,left,ink)
        row(p,right,ink)
      }
    }
  }
  if(closed)join(indices,points.length-4,0,4)
  return {points,mesh:{indices,colors}}
}

export function smoothRectangle(out:DrawBuffer,x:number,y:number,w:number,h:number,
                                color:Color,filled:boolean,width:number){
  const size=width<0?1:width
  if(!filled&&size<Math.min(w,h)){
    stroke(out,[new Vector2(x,y),new Vector2(x+w,y),new Vector2(x+w,y+h),
      new Vector2(x,y+h),new Vector2(x,y)],color,size,true)
    return
  }
  if(!filled){x-=size/2;y-=size/2;w+=size;h+=size}
  if(w<=0||h<=0)return
  const points:Vector2[]=[],indices=[0,2,4,0,4,6],colors:Color[]=[]
  const a=Math.min(.5,w/2),b=Math.min(.5,h/2)
  const ink=a*b===.25?solid:new Color(1,1,1,4*a*b)
  for(let i=0;i<4;i++){
    const right=i===1||i===2,bottom=i>=2
    points.push(new Vector2(x+(right?w-a:a),y+(bottom?h-b:b)),
      new Vector2(x+(right?w+.5:-.5),y+(bottom?h+.5:-.5)))
    colors.push(ink,clear)
    join(indices,i*2,(i+1)%4*2,2)
  }
  out.commands.push({kind:'polygon',transform:out.transform,color,points,mesh:{indices,colors}})
}

export function stroke(out:DrawBuffer,points:readonly Vector2[],color:Color,width:number,aa:boolean){
  const {path,closed}=pathOf(points)
  if(path.length<2||width===0)return
  const w=width<0?1:width
  const shape=aa?smoothStroke(path,w,closed):lineMesh(path,{closed,width:w,gradient:null,
    width_curve:null,texture:null,texture_mode:0,joint_mode:0,sharp_limit:2,
    begin_cap_mode:0,end_cap_mode:0,round_precision:8})
  if(shape.mesh.indices.length)out.commands.push({kind:'polygon',...shape,color,transform:out.transform})
}

export function arc(out:DrawBuffer,center:Vector2,radius:number,from:number,to:number,count:number,
                    color:Color,width:number,aa:boolean){
  if(count<2||radius<=0||from===to)return
  if(!Number.isSafeInteger(count)||count>65536)throw RangeError('Invalid arc point count')
  const delta=Math.min(fullTurn,Math.max(-fullTurn,to-from)),points:Vector2[]=[]
  for(let i=0;i<count;i++){
    const a=from+delta*i/(count-1)
    points.push(i===count-1&&Math.abs(delta)>=fullTurn-1e-6?points[0]:
      new Vector2(center.x+radius*Math.cos(a),center.y+radius*Math.sin(a)))
  }
  stroke(out,points,color,width,aa)
}

export function circle(out:DrawBuffer,center:Vector2,radius:number,color:Color,filled:boolean,width:number,aa:boolean){
  if(radius<=0)return
  // Bound chord error while keeping small joints inexpensive to animate.
  const count=Math.min(256,Math.max(12,Math.ceil(Math.sqrt(radius)*6)))
  if(!filled){arc(out,center,radius,0,fullTurn,count+1,color,width,aa);return}
  const points=[center],colors=[solid],indices:number[]=[]
  const inner=aa?Math.max(0,radius-.5):radius
  for(let i=0;i<count;i++){
    const angle=i*fullTurn/count,dx=Math.cos(angle),dy=Math.sin(angle)
    const j=points.length,k=i===count-1?1:j+(aa?2:1)
    points.push(new Vector2(center.x+inner*dx,center.y+inner*dy))
    indices.push(0,j,k)
    if(aa){
      points.push(new Vector2(center.x+(radius+.5)*dx,center.y+(radius+.5)*dy))
      colors.push(solid,clear)
      join(indices,j,k,2)
    }
  }
  out.commands.push({kind:'polygon',transform:out.transform,color,points,mesh:{indices,colors:aa?colors:undefined}})
}

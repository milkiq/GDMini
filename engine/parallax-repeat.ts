import type {Affine,DrawCommand} from './ports.js'
import type {Bounds} from './affine.js'
import type {Vector2} from './value.js'

export const parallaxSource=/* @__PURE__ */Symbol('parallaxSource')
type Source={repeat_size:Vector2;repeat_times:number}
export type ParallaxRepeat={matrix:Affine;sx:number;sy:number;x0:number;y0:number;x1:number;y1:number}

export function parallaxRepeat(node:object,matrix:Affine,inherited?:ParallaxRepeat):ParallaxRepeat|undefined{
  if(!(parallaxSource in node))return inherited
  const {repeat_size:{x:sx,y:sy},repeat_times:n}=(node as {[parallaxSource]:Source})[parallaxSource]
  if(!sx&&!sy)return inherited
  const first=-Math.floor(n/2),last=first+n
  return {matrix,sx,sy,x0:sx?first:0,y0:sy?first:0,x1:sx?last:0,y1:sy?last:0}
}

// Compatibility's culler takes the bounds of all four outer repetitions
// before intersecting a clipping Control with its parent clip rectangle.
export function parallaxBounds(r:Bounds,p:ParallaxRepeat):Bounds{
  const {matrix:[a,b,c,d],sx,sy,x0,y0,x1,y1}=p
  const x=a*sx*x0+c*sy*y0,y=b*sx*x0+d*sy*y0
  const u=(x1-x0)*sx,v=(y1-y0)*sy
  return [r[0]+x+Math.min(0,a*u)+Math.min(0,c*v),r[1]+y+Math.min(0,b*u)+Math.min(0,d*v),
    r[2]+Math.abs(a*u)+Math.abs(c*v),r[3]+Math.abs(b*u)+Math.abs(d*v)]
}

// Estimate a conservative interval of copy indices in the repeat source's
// basis. Without this step a large repeat_times would enumerate a huge grid
// even for a single tiny viewport. Never cull unknown shader displacements.
function visibleRange(draws:DrawCommand[],visible:Bounds,p:ParallaxRepeat){
  const [a,b,c,d]=p.matrix,det=a*d-b*c
  if(!det)return p
  let l=Infinity,t=Infinity,r=-Infinity,bottom=-Infinity
  for(const cmd of draws){
    if(cmd.effect?.program.vertex)return p
    const [u,v,j,k,x,y]=cmd.transform
    if(cmd.kind==='polygon'){
      for(const pt of cmd.points){
        const px=x+pt.x*u+pt.y*j,py=y+pt.x*v+pt.y*k
        l=Math.min(l,px);t=Math.min(t,py);r=Math.max(r,px);bottom=Math.max(bottom,py)
      }
    }else{
      const size=cmd.kind==='rect'?cmd.size:cmd.size??cmd.texture
      const ox=cmd.kind==='image'?cmd.offset.x:0,oy=cmd.kind==='image'?cmd.offset.y:0
      const px=x+ox*u+oy*j,py=y+ox*v+oy*k
      const w='width' in size?size.width:size.x,h='height' in size?size.height:size.y
      l=Math.min(l,px+Math.min(0,w*u)+Math.min(0,h*j))
      t=Math.min(t,py+Math.min(0,w*v)+Math.min(0,h*k))
      r=Math.max(r,px+Math.max(0,w*u)+Math.max(0,h*j))
      bottom=Math.max(bottom,py+Math.max(0,w*v)+Math.max(0,h*k))
    }
  }
  if(!Number.isFinite(l+t+r+bottom))return p
  const [vx,vy,vw,vh]=visible
  const left=vx-r-1,right=vx+vw-l+1,top=vy-bottom-1,end=vy+vh-t+1
  const span=(u:number,v:number,s:number,min:number,max:number)=>{
    const unit=det*(s||1),x=u/unit,y=v/unit
    const lo=Math.min(left*x,right*x)+Math.min(top*y,end*y)
    const hi=Math.max(left*x,right*x)+Math.max(top*y,end*y)
    return [Math.max(min,Math.ceil(lo)),Math.min(max,Math.floor(hi))]
  }
  const [x0,x1]=span(d,-c,p.sx,p.x0,p.x1),[y0,y1]=span(-b,a,p.sy,p.y0,p.y1)
  return {x0,y0,x1,y1}
}

// Repeat one complete item's command list at a time. Never invoke draw,
// process, signals, input, physics or scene traversal once per copy.
export function repeatCommands(draws:DrawCommand[],p:ParallaxRepeat,visible?:Bounds){
  if(!draws.length)return
  const {x0,x1,y0,y1}=visible?visibleRange(draws,visible,p):p
  if(x0>x1||y0>y1){draws.length=0;return}
  if(x0===0&&x1===0&&y0===0&&y1===0)return
  if((x1-x0+1)*(y1-y0+1)*draws.length>0xffffffff)
    throw RangeError('Parallax2D command count exceeds the array length limit')
  const [a,b,c,d]=p.matrix,original=draws.splice(0)
  for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
    const dx=x*p.sx*a+y*p.sy*c,dy=x*p.sx*b+y*p.sy*d
    for(const cmd of original){
      if(!x&&!y){draws.push(cmd);continue}
      const [u,v,j,k,tx,ty]=cmd.transform
      const moved:DrawCommand={...cmd,transform:[u,v,j,k,tx+dx,ty+dy]}
      if(cmd.clip){
        const [l,t,w,h]=cmd.clip
        moved.clip=[l+dx,t+dy,w,h]
      }
      draws.push(moved)
    }
  }
}

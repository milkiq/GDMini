import {Rect2,Rect2i,Vector2,Vector2i} from './value.js'
import {vecIsEqual,vecIsFinite} from './vector-math.js'

type Box=Rect2|Rect2i
function rect(r:Box,x:number,y:number,w:number,h:number){
  return r instanceof Rect2i?new Rect2i(new Vector2i(x,y),new Vector2i(w,h)):
    new Rect2(new Vector2(x,y),new Vector2(w,h))
}
export function rectUpdate(r:Box,key:string,point:Vector2|Vector2i){
  const p=key==='position'?point:r.position,s=key==='size'?point:r.size
  return key==='end'?rect(r,p.x,p.y,point.x-p.x,point.y-p.y):rect(r,p.x,p.y,s.x,s.y)
}
export function rectAbs(r:Box){
  const p=r.position,s=r.size
  return rect(r,p.x+Math.min(s.x,0),p.y+Math.min(s.y,0),Math.abs(s.x),Math.abs(s.y))
}
export function rectArea(r:Box){
  const a=r.size.x*r.size.y
  return r instanceof Rect2i?a:Math.fround(a)
}
export function rectHasArea(r:Box){return r.size.x>0&&r.size.y>0}
export function rectHasPoint(r:Rect2i,p:Vector2i){return r.has_point(p)}
export function rectCenterI(r:Rect2i){
  return r.position.plus(new Vector2i(r.size.x/2,r.size.y/2))
}
export function rectIsEqual(a:Rect2,b:Rect2){
  return vecIsEqual(a.position,b.position)&&vecIsEqual(a.size,b.size)
}
export function rectIsFinite(r:Rect2){return vecIsFinite(r.position)&&vecIsFinite(r.size)}
export function rectSupport(r:Rect2,d:Vector2){
  return new Vector2(d.x>0?r.end.x:r.position.x,d.y>0?r.end.y:r.position.y)
}
export function rectEncloses(r:Box,b:Box){
  return b.position.x>=r.position.x&&b.position.y>=r.position.y&&b.end.x<=r.end.x&&b.end.y<=r.end.y
}
export function rectIntersects(r:Box,b:Box,includeBorders=false){
  const overlap=includeBorders?(a:number,b:number)=>a<=b:(a:number,b:number)=>a<b
  const a=r.end,c=b.end
  return overlap(r.position.x,c.x)&&overlap(b.position.x,a.x)&&
    overlap(r.position.y,c.y)&&overlap(b.position.y,a.y)
}
export function rectIntersection(r:Box,b:Box){
  if(!rectIntersects(r,b))return rect(r,0,0,0,0)
  const x=Math.max(r.position.x,b.position.x),y=Math.max(r.position.y,b.position.y)
  return rect(r,x,y,Math.min(r.end.x,b.end.x)-x,Math.min(r.end.y,b.end.y)-y)
}
export function rectMerge(r:Box,b:Box){
  const x=Math.min(r.position.x,b.position.x),y=Math.min(r.position.y,b.position.y)
  return rect(r,x,y,Math.max(r.end.x,b.end.x)-x,Math.max(r.end.y,b.end.y)-y)
}
export function rectExpandI(r:Rect2i,p:Vector2i){return rectMerge(r,new Rect2i(p))}
export function rectGrowSides(r:Box,left:number,top:number,right:number,bottom:number){
  return rect(r,r.position.x-left,r.position.y-top,r.size.x+(left+right),r.size.y+(top+bottom))
}
export function rectGrowSide(r:Box,side:number,amount:number){
  return rectGrowSides(r,side===0?amount:0,side===1?amount:0,side===2?amount:0,side===3?amount:0)
}
export function rectGrowI(r:Rect2i,amount:number){return rectGrowSides(r,amount,amount,amount,amount)}

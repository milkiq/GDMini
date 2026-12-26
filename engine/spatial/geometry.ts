import {Vector2} from '../value.js'

const cross=(a:Vector2,b:Vector2)=>a.x*b.y-a.y*b.x
const dot=(a:Vector2,b:Vector2)=>a.x*b.x+a.y*b.y
function closest(p:Vector2,a:Vector2,b:Vector2){
  const d=b.minus(a),l=dot(d,d)
  if(l<1e-20)return a
  return a.plus(d.times(Math.max(0,Math.min(1,dot(p.minus(a),d)/l))))
}
function intersection(a:Vector2,b:Vector2,c:Vector2,d:Vector2){
  const u=b.minus(a),v=d.minus(c),w=c.minus(a),det=cross(u,v)
  if(Math.abs(det)<1e-10)return null
  const t=cross(w,v)/det,s=cross(w,u)/det
  return t>=0&&t<=1&&s>=0&&s<=1?a.plus(u.times(t)):null
}
function nearestPair(a:Vector2,b:Vector2,c:Vector2,d:Vector2){
  const hit=intersection(a,b,c,d)
  if(hit)return [hit,hit]
  const dist=(pair:Vector2[])=>pair[0].minus(pair[1]).length()
  return [[a,closest(a,c,d)],[b,closest(b,c,d)],[closest(c,a,b),c],[closest(d,a,b),d]]
    .reduce((best,v)=>dist(v)<dist(best)?v:best)
}
function area(shape:Vector2[]){return shape.reduce((sum,v,i)=>sum+cross(v,shape[(i+1)%shape.length]),0)/2}
function side(p:Vector2,a:Vector2,b:Vector2){return cross(b.minus(a),p.minus(a))}
export function triangulate(points:Vector2[]){
  const order=points.map((_,i)=>i),out:number[]=[]
  if(area(points)<0)order.reverse()
  while(order.length>2){
    let found=false
    for(let i=0;i<order.length;i++){
      const ia=order[(i+order.length-1)%order.length],ib=order[i],ic=order[(i+1)%order.length]
      const a=points[ia],b=points[ib],c=points[ic]
      if(side(c,a,b)<=1e-8)continue
      if(order.some(j=>j!==ia&&j!==ib&&j!==ic&&side(points[j],a,b)>=0&&side(points[j],b,c)>=0&&side(points[j],c,a)>=0))continue
      out.push(ia,ib,ic);order.splice(i,1);found=true;break
    }
    if(!found)return []
  }
  return out
}
// Split against each edge of a convex clip. The outside strips of successive
// edges are disjoint, so subtraction can return several drawable polygons.
function clip(subject:Vector2[],mask:Vector2[],difference:boolean){
  const dir=Math.sign(area(mask))
  let input=subject
  const outside:Vector2[][]=[]
  for(let i=0;i<mask.length&&input.length;i++){
    const a=mask[i],b=mask[(i+1)%mask.length],inside:Vector2[]=[],reject:Vector2[]=[]
    let p=input[input.length-1],s=side(p,a,b)*dir
    for(const q of input){
      const t=side(q,a,b)*dir
      if((s>0&&t<0)||(s<0&&t>0)){
        const cut=p.plus(q.minus(p).times(s/(s-t)))
        inside.push(cut);reject.push(cut)
      }
      if(t>=0)inside.push(q)
      if(t<=0)reject.push(q)
      p=q;s=t
    }
    if(reject.length>=3&&Math.abs(area(reject))>1e-6)outside.push(reject)
    input=inside
  }
  return difference?outside:input.length>=3?[input]:[]
}
export const geometry={
  get_closest_point_to_segment:closest,get_closest_points_between_segments:nearestPair,
  segment_intersects_segment:intersection,triangulate_polygon:triangulate,
  intersect_polygons:(a:Vector2[],b:Vector2[])=>clip(a,b,false),
  clip_polygons:(a:Vector2[],b:Vector2[])=>clip(a,b,true)
}

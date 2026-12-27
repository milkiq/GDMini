import {Vector2} from '../value.js'

const cross=(a:Vector2,b:Vector2)=>a.x*b.y-a.y*b.x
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

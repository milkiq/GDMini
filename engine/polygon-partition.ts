import {Vector2} from './value.js'

const f=Math.fround
const eps=1e-5
function turn(a:Vector2,b:Vector2,c:Vector2){
  return f(f(f(b.x-a.x)*f(c.y-a.y))-f(f(b.y-a.y)*f(c.x-a.x)))
}
export function doubleArea(vertices:Vector2[]){
  let sum=0
  for(let i=0,j=vertices.length-1;i<vertices.length;j=i++)
    sum+=vertices[j].x*vertices[i].y-vertices[j].y*vertices[i].x
  return sum
}

// Preserve the source indices and Godot's advancing ear order. On a second
// pass allow collinear ears for imported contours with redundant vertices.
export function polygonTriangles(points:Vector2[]){
  const remaining=points.map((_,i)=>i),result:number[]=[]
  if(doubleArea(points)<=0)remaining.reverse()
  let start=remaining.length-1,misses=0,flat=false
  while(remaining.length>=3){
    const n=remaining.length
    if(misses>=2*n){
      if(flat)return []
      flat=true;misses=0
    }
    const before=start%n,mid=(before+1)%n,after=(before+2)%n
    start=mid
    const a=remaining[before],b=remaining[mid],c=remaining[after]
    const A=points[a],B=points[b],C=points[c]
    let valid=turn(A,B,C)>=(flat?-eps:eps)
    if(valid)for(const id of remaining){
      if(id===a||id===b||id===c)continue
      const p=points[id],side=Math.min(turn(A,B,p),turn(B,C,p),turn(C,A,p))
      if(flat?side>0:side>=0){valid=false;break}
    }
    if(!valid){misses++;continue}
    result.push(a,b,c)
    remaining.splice(mid,1)
    misses=0
  }
  return result
}

function convex(points:Vector2[]){
  return points.every((p,i)=>turn(points[(i+points.length-1)%points.length],p,points[(i+1)%points.length])>=0)
}

// Merge triangles only across a shared, oppositely directed edge. This
// keeps notches intact when a script edits a concave collision polygon.
function join(left:Vector2[],right:Vector2[]){
  for(let i=0;i<left.length;i++){
    const a=left[i],b=left[(i+1)%left.length],j=right.indexOf(b)
    if(j<0||right[(j+1)%right.length]!==a)continue
    const merged=left.slice(0,i+1)
    for(let k=2;k<right.length;k++)merged.push(right[(j+k)%right.length])
    merged.push(...left.slice(i+1))
    if(convex(merged))return merged
  }
}
export function convexParts(polygon:Vector2[]){
  const p=polygon.filter((v,i)=>!v.equals(polygon[(i+1)%polygon.length]))
  if(p.length<3)return []
  const area=doubleArea(p)
  if(!area)return []
  if(area<0)p.reverse()
  if(convex(p))return [p]
  const triangles=polygonTriangles(p),parts:Vector2[][]=[]
  for(let i=0;i<triangles.length;i+=3){
    const face=triangles.slice(i,i+3).map(id=>p[id])
    if(doubleArea(face)>0)parts.push(face)
  }
  for(let i=0;i<parts.length;i++){
    for(let j=i+1;j<parts.length;j++){
      const result=join(parts[i],parts[j])
      if(!result)continue
      parts[i]=result
      parts.splice(j,1)
      j=i
    }
  }
  return parts
}

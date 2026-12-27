export type Point={x:number;y:number}
export type Mesh={points:Point[];indices:number[]}
const cross=(a:Point,b:Point,c:Point)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)
// Ear clipping accepts either winding and a repeated closing vertex. The cache
// keeps a coordinate snapshot because Polygon2D points can be replaced in place.
export function triangulate(points:readonly Point[],old?:Mesh):Mesh{
  if(old&&old.points.length===points.length&&
    old.points.every((p,i)=>p.x===points[i].x&&p.y===points[i].y))return old
  const mesh:Mesh={points:points.map(p=>({x:p.x,y:p.y})),indices:[]}
  const ids=points.map((_,i)=>i)
  for(let i=ids.length-1;i>=0&&ids.length>=3;i--){
    const n=ids.length
    if(cross(points[ids[(i+n-1)%n]],points[ids[i]],points[ids[(i+1)%n]])===0)ids.splice(i,1)
  }
  const area=ids.reduce((sum,i,k)=>sum+cross(points[ids[0]],points[i],points[ids[(k+1)%ids.length]]),0)
  if(area===0)return mesh
  const dir=Math.sign(area)
  while(ids.length>=3){
    const n=ids.length
    let found=false
    for(let i=0;i<n;i++){
      const a=ids[(i+n-1)%n],b=ids[i],c=ids[(i+1)%n]
      const A=points[a],B=points[b],C=points[c]
      if(cross(A,B,C)*dir<=0)continue
      if(ids.some(k=>k!==a&&k!==b&&k!==c&&cross(A,B,points[k])*dir>=0&&
        cross(B,C,points[k])*dir>=0&&cross(C,A,points[k])*dir>=0))continue
      mesh.indices.push(a,b,c)
      ids.splice(i,1);found=true;break
    }
    if(!found)throw Error('Polygon requires a simple contour')
  }
  return mesh
}

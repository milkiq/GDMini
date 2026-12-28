import {typedArray} from './collection-tags.js'
import {Vector2,Vector2i,vectorDot,vectorDistanceSquared,markPacked} from './value.js'
import {convexParts,doubleArea,polygonTriangles} from './polygon-partition.js'
import {combinePolygons,clipLine,offsetPolygon} from './polygon-boolean.js'

declare const GDMINI_GEOMETRY_POLYGONS:boolean
const f=Math.fround
const eps=1e-5
const cross=(a:Vector2,b:Vector2)=>f(f(a.x*b.y)-f(a.y*b.x))
const clamp=(x:number)=>Math.min(1,Math.max(0,x))
const packed=(points:Vector2[])=>markPacked(points,35)
const indices=(values:number[])=>markPacked(values,30)

function closest(p:Vector2,a:Vector2,b:Vector2,limited:boolean){
  const d=b.minus(a),length=vectorDot(d,d)
  if(length<1e-20)return a
  const along=f(vectorDot(p.minus(a),d)/length)
  return a.plus(d.times(limited?clamp(along):along))
}
function pointInPolygon(p:Vector2,points:Vector2[]){
  if(points.length<3)return false
  let inside=false
  for(let i=0,j=points.length-1;i<points.length;j=i++){
    const a=points[j],b=points[i]
    if(vectorDistanceSquared(closest(p,a,b,true),p)<1e-10)return true
    if((a.y>p.y)!==(b.y>p.y)&&p.x<a.x+(b.x-a.x)*(p.y-a.y)/(b.y-a.y))inside=!inside
  }
  return inside
}

// Incremental Delaunay triangulation. Keep boundary edges in discovery
// order to make co-circular inputs reproducible across JS engines.
export function delaunay(points:Vector2[]){
  const n=points.length
  if(n<3)return indices([])
  let lx=Infinity,ly=Infinity,hx=-Infinity,hy=-Infinity
  for(const p of points){
    lx=Math.min(lx,p.x);ly=Math.min(ly,p.y);hx=Math.max(hx,p.x);hy=Math.max(hy,p.y)
  }
  const x=f(lx+f(hx-lx)*.5),y=f(ly+f(hy-ly)*.5),r=f(Math.max(hx-lx,hy-ly))
  if(!r)return indices([])
  const all=points.concat(new Vector2(x-16*r,y-r),new Vector2(x,y+16*r),new Vector2(x+16*r,y-r))
  const tris:{a:number;b:number;c:number;center:Vector2;r2:number}[]=[]
  function add(a:number,b:number,c:number){
    const u=all[b].minus(all[a]),v=all[c].minus(all[a]),det=2*cross(u,v)
    if(!det)return
    const d=v.times(vectorDot(u,u)).minus(u.times(vectorDot(v,v)))
    const offset=new Vector2(d.y/det,-d.x/det)
    tris.push({a,b,c,center:all[a].plus(offset),r2:vectorDot(offset,offset)})
  }
  add(n,n+1,n+2)
  for(let i=0;i<n;i++){
    const edges=new Map<number,[number,number]>()
    function toggle(a:number,b:number){
      if(a>b)[a,b]=[b,a]
      const key=a*(n+3)+b
      if(!edges.delete(key))edges.set(key,[a,b])
    }
    for(let j=tris.length-1;j>=0;j--){
      const tri=tris[j]
      if(vectorDistanceSquared(points[i],tri.center)>=tri.r2)continue
      toggle(tri.a,tri.b);toggle(tri.b,tri.c);toggle(tri.c,tri.a)
      tris.splice(j,1)
    }
    for(const [a,b] of edges.values())add(a,b,i)
  }
  return indices(tris.filter(t=>t.a<n&&t.b<n&&t.c<n).flatMap(t=>[t.a,t.b,t.c]))
}
function atlas(sizes:Vector2[]){
  const order=sizes.map(({x,y},index)=>({w:Math.trunc(x),h:Math.trunc(y),index})).sort((a,b)=>b.w-a.w)
  if(!order.length||order.some(item=>item.w<1||item.h<1||item.w>4096))throw RangeError('Invalid atlas dimensions')
  let score=Infinity,size=new Vector2i(),points:Vector2[]=[]
  // For each power-of-two width, fit the next item against the skyline.
  // Prefer the most square allocation after power-of-two padding.
  for(let width=1;width<=4096;width*=2){
    if(width<order[0].w)continue
    const skyline=new Int32Array(width),layout:Vector2[]=[]
    let x=0,row=0,right=0,bottom=0
    for(const item of order){
      if(x+item.w>width)x=0
      let y=0
      for(let k=x;k<x+item.w;k++)y=Math.max(y,skyline[k])
      layout[item.index]=new Vector2(x,y)
      const end=y+item.h
      skyline.fill(end,x,x+item.w)
      right=Math.max(right,x+item.w);bottom=Math.max(bottom,end)
      if(!x)row=end
      if(!x||end>row)x+=item.w
    }
    const aspect=Math.abs(Math.ceil(Math.log2(right))-Math.ceil(Math.log2(bottom)))
    if(aspect<score){score=aspect;points=layout;size=new Vector2i(right,bottom)}
  }
  return new Map<string,unknown>([['points',packed(points)],['size',size]])
}
function unavailable():never{throw Error('Polygon operations are not linked')}

export class Geometry2D {
  private constructor(){}
  static is_point_in_circle(point:Vector2,center:Vector2,radius:number){
    return vectorDistanceSquared(point,center)<=f(f(radius)*f(radius))
  }
  static segment_intersects_circle(a:Vector2,b:Vector2,center:Vector2,radius:number){
    const d=b.minus(a),offset=a.minus(center),len=vectorDot(d,d)
    if(!len)return -1
    const dot=vectorDot(d,offset),height=f(vectorDot(offset,offset)-f(f(radius)*f(radius)))
    const discriminant=f(f(dot*dot)-f(len*height))
    if(discriminant<0)return -1
    const root=f(Math.sqrt(discriminant))
    for(const u of [-root,root]){
      const t=f(f(u-dot)/len)
      if(t>=0&&t<=1)return t
    }
    return -1
  }
  static line_intersects_line(a:Vector2,u:Vector2,b:Vector2,v:Vector2){
    const det=cross(u,v)
    return Math.abs(det)<eps?null:a.plus(u.times(cross(b.minus(a),v)/det))
  }
  static segment_intersects_segment(a:Vector2,b:Vector2,c:Vector2,d:Vector2){
    const u=b.minus(a),len=vectorDot(u,u)
    if(!len)return null
    const axis=new Vector2(u.x/len,u.y/len),p=c.minus(a),q=d.minus(a)
    const s=cross(axis,p),t=cross(axis,q)
    if(s>eps&&t>eps||s< -eps&&t< -eps||Math.abs(s-t)<eps*Math.max(1,Math.abs(s)))return null
    const x=vectorDot(axis,p),y=vectorDot(axis,q)
    const at=f(y+f(f(f(x-y)*t)/f(t-s)))
    return at<0||at>1?null:a.plus(u.times(at))
  }
  static get_closest_point_to_segment(p:Vector2,a:Vector2,b:Vector2){return closest(p,a,b,true)}
  static get_closest_point_to_segment_uncapped(p:Vector2,a:Vector2,b:Vector2){return closest(p,a,b,false)}
  static get_closest_points_between_segments(a:Vector2,b:Vector2,c:Vector2,d:Vector2){
    const u=b.minus(a),v=d.minus(c),w=a.minus(c)
    const uu=vectorDot(u,u),vv=vectorDot(v,v),uv=vectorDot(u,v),uw=vectorDot(u,w),vw=vectorDot(v,w)
    if(uu<=eps)return packed([a,vv<=eps?c:closest(a,c,d,true)])
    if(vv<=eps)return packed([closest(c,a,b,true),c])
    const det=f(f(uu*vv)-f(uv*uv))
    let t=det?clamp(f(f(f(uv*vw)-f(vv*uw))/det)):0
    const s=f(f(f(uv*t)+vw)/vv)
    if(s<0||s>1)t=clamp(f(f(uv*clamp(s)-uw)/uu))
    return packed([a.plus(u.times(t)),c.plus(v.times(clamp(s)))])
  }
  static point_is_inside_triangle(p:Vector2,a:Vector2,b:Vector2,c:Vector2){
    const x=a.minus(p),y=b.minus(p),z=c.minus(p),positive=cross(x,y)>0
    return (cross(y,z)>0)===positive&&(cross(z,x)>0)===positive
  }
  static is_polygon_clockwise(points:Vector2[]){return doubleArea(points)<0}
  static is_point_in_polygon(p:Vector2,points:Vector2[]){return pointInPolygon(p,points)}
  static triangulate_polygon(points:Vector2[]){return indices(polygonTriangles(points))}
  static triangulate_delaunay(points:Vector2[]){return delaunay(points)}
  static convex_hull(points:Vector2[]){
    if(points.length<2)return packed(points.slice())
    const sorted=points.slice().sort((a,b)=>a.x-b.x||a.y-b.y)
    function chain(values:Vector2[]){
      const result:Vector2[]=[]
      for(const p of values){
        while(result.length>=2){
          const a=result[result.length-2],b=result[result.length-1]
          if(cross(b.minus(a),p.minus(a))>0)break
          result.pop()
        }
        result.push(p)
      }
      return result
    }
    return packed(chain(sorted).concat(chain(sorted.reverse()).slice(1)))
  }
  static decompose_polygon_in_convex(polygon:Vector2[]){
    return typedArray(convexParts(polygon).map(packed),'PackedVector2Array')
  }
  static merge_polygons(a:Vector2[],b:Vector2[]){
    if(typeof GDMINI_GEOMETRY_POLYGONS==='undefined'||GDMINI_GEOMETRY_POLYGONS)return combinePolygons(a,b,0)
    return unavailable()
  }
  static clip_polygons(a:Vector2[],b:Vector2[]){
    if(typeof GDMINI_GEOMETRY_POLYGONS==='undefined'||GDMINI_GEOMETRY_POLYGONS)return combinePolygons(a,b,1)
    return unavailable()
  }
  static intersect_polygons(a:Vector2[],b:Vector2[]){
    if(typeof GDMINI_GEOMETRY_POLYGONS==='undefined'||GDMINI_GEOMETRY_POLYGONS)return combinePolygons(a,b,2)
    return unavailable()
  }
  static exclude_polygons(a:Vector2[],b:Vector2[]){
    if(typeof GDMINI_GEOMETRY_POLYGONS==='undefined'||GDMINI_GEOMETRY_POLYGONS)return combinePolygons(a,b,3)
    return unavailable()
  }
  static clip_polyline_with_polygon(line:Vector2[],mask:Vector2[]){
    if(typeof GDMINI_GEOMETRY_POLYGONS==='undefined'||GDMINI_GEOMETRY_POLYGONS)return clipLine(line,mask,false)
    return unavailable()
  }
  static intersect_polyline_with_polygon(line:Vector2[],mask:Vector2[]){
    if(typeof GDMINI_GEOMETRY_POLYGONS==='undefined'||GDMINI_GEOMETRY_POLYGONS)return clipLine(line,mask,true)
    return unavailable()
  }
  static offset_polygon(p:Vector2[],delta:number,join=0){
    if(typeof GDMINI_GEOMETRY_POLYGONS==='undefined'||GDMINI_GEOMETRY_POLYGONS)return offsetPolygon(p,delta,join)
    return unavailable()
  }
  static offset_polyline(p:Vector2[],delta:number,join=0,end=3){
    if(end===0)throw RangeError('Use offset_polygon for a closed polygon')
    if(typeof GDMINI_GEOMETRY_POLYGONS==='undefined'||GDMINI_GEOMETRY_POLYGONS)return offsetPolygon(p,delta,join,end)
    return unavailable()
  }
  static make_atlas(sizes:Vector2[]){return atlas(sizes)}
  static bresenham_line(a:Vector2i,b:Vector2i){
    const dx=Math.abs(b.x-a.x),dy=Math.abs(b.y-a.y),sx=Math.sign(b.x-a.x),sy=Math.sign(b.y-a.y)
    const count=Math.max(dx,dy),short=Math.min(dx,dy),result:Vector2i[]=[]
    let x=a.x,y=a.y,error=count
    for(let i=0;i<count;i++){
      result.push(new Vector2i(x,y))
      if(dx>dy)x+=sx
      else y+=sy
      error-=short*2
      if(error<0){
        if(dx>dy)y+=sy
        else x+=sx
        error+=count*2
      }
    }
    result.push(b)
    return typedArray(result,'Vector2i')
  }
}

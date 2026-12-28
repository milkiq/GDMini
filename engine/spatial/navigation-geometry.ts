import {Vector3} from '../value.js'
import {finiteVector} from '../space-math.js'
import {AABB,cross,dot,length,lerp,minus,normalized,plus,times,type RID,type Transform3D} from './math.js'
import type {NavigationMesh} from './navigation-mesh.js'

export type Cost={rid:RID,owner:number,layers:number,enabled:boolean,edges:boolean,enter:number,travel:number}
export type Region=Cost&{polygons:Polygon[],connections:Portal[],bounds:AABB,link?:true}
export type Polygon={region:Region,points:Vector3[],normal:Vector3,links:Portal[],box:AABB}
export type Portal={polygon:Polygon,a:Vector3,b:Vector3,center:Vector3}
export type MapGeometry={cell_size:number,cell_height:number,raster_scale:number,
  use_edge_connections:boolean,edge_connection_margin:number,up:Vector3}
const zero=/* @__PURE__ */new Vector3()
const clamp=(v:number)=>Math.max(0,Math.min(1,v))
export function distance2(a:Vector3,b:Vector3){
  const x=a.x-b.x,y=a.y-b.y,z=a.z-b.z
  return x*x+y*y+z*z
}
export function onSegment(p:Vector3,a:Vector3,b:Vector3){
  const ab=minus(b,a),size=dot(ab,ab)
  if(!size)return a
  const t=dot(minus(p,a),ab)/size
  return t<=0?a:t>=1?b:lerp(a,b,t)
}
export function bounds(points:Iterable<Vector3>){
  let x=Infinity,y=x,z=x,X=-x,Y=X,Z=X
  for(const p of points){
    x=Math.min(x,p.x);y=Math.min(y,p.y);z=Math.min(z,p.z)
    X=Math.max(X,p.x);Y=Math.max(Y,p.y);Z=Math.max(Z,p.z)
  }
  return x===Infinity?new AABB():new AABB(new Vector3(x,y,z),new Vector3(X-x,Y-y,Z-z))
}

export function buildRegion(info:Cost,mesh:NavigationMesh|null,pose:Transform3D):Region{
  const region:Region={rid:info.rid,owner:info.owner,enabled:info.enabled,layers:info.layers,
    edges:info.edges,enter:info.enter,travel:info.travel,polygons:[],connections:[],bounds:new AABB()}
  if(!mesh?.$faces.length)return region
  const vertices=mesh.$points.map(p=>pose.transform(p))
  for(const face of mesh.$faces){
    const points=face.map(i=>vertices[i])
    if(points.length<3||points.some(p=>!p||!finiteVector(p)))
      throw RangeError('NavigationMesh requires finite vertices and valid polygon indices')
    const normal=cross(minus(points[1],points[0]),minus(points[2],points[0]))
    for(let i=0;i<points.length;i++){
      const a=points[i],edge=minus(points[(i+1)%points.length],a),inward=normalized(cross(normal,edge))
      if(!finiteVector(inward)||inward.equals(zero)||points.some(p=>dot(inward,minus(p,a))<-.00001))
        throw RangeError('NavigationMesh requires non-degenerate convex polygons')
    }
    region.polygons.push({region,points,normal,links:[],box:bounds(points)})
  }
  region.bounds=region.polygons.length===1?region.polygons[0].box:bounds(region.polygons.flatMap(p=>p.points))
  return region
}

// Pair internal edges before crossing region boundaries. Equal raster keys
// are welded even if margin-based connections have been disabled.
type EdgePairs=Map<string,Portal|null>
function pair(edges:EdgePairs,key:string,portal:Portal){
  const other=edges.get(key)
  if(other===undefined){edges.set(key,portal);return}
  if(!other||portal.polygon===other.polygon)
    throw RangeError('NavigationMesh has overlapping edges in a raster cell. Check polygon placement or cell size.')
  portal.polygon.links.push(other)
  other.polygon.links.push(portal)
  edges.set(key,null)
}
function bridge(edge:Portal,other:Portal,margin2:number){
  const axis=minus(edge.b,edge.a),size=dot(axis,axis)
  const t0=dot(minus(other.a,edge.a),axis)/size,t1=dot(minus(other.b,edge.a),axis)/size
  if(Math.max(t0,t1)<0||Math.min(t0,t1)>1||t0===t1)return
  const u=clamp(t0),v=clamp(t1)
  const p=lerp(edge.a,edge.b,u),q=lerp(edge.a,edge.b,v)
  // Opposite winding is significant at shared endpoints. Godot permits
  // point portals between two open outlines that meet at a single corner.
  const r=u===t0?other.a:lerp(other.a,other.b,(1-t0)/(t1-t0))
  const s=v===t1?other.b:lerp(other.a,other.b,-t0/(t1-t0))
  if(distance2(p,r)>margin2||distance2(q,s)>margin2)return
  const portal={polygon:other.polygon,a:lerp(p,r,.5),b:lerp(q,s,.5),center:other.center}
  edge.polygon.links.push(portal)
  edge.polygon.region.connections.push(portal)
}
export function stitch(regions:Region[],map:MapGeometry){
  const xz=Math.fround(map.cell_size*map.raster_scale)
  const y=Math.fround(map.cell_height*map.raster_scale)
  const coord=(v:number,cell:number)=>Math.floor(Math.fround(v/cell))
  const key=(p:Vector3)=>coord(p.x,xz)+'/'+coord(p.y,y)+'/'+coord(p.z,xz)
  const outer:EdgePairs=new Map(),polygons:Polygon[]=[]
  for(const region of regions){
    region.connections=[]
    const inner:EdgePairs=new Map()
    for(const polygon of region.polygons){
      const {points,normal}=polygon
      if(Math.abs(dot(normalized(normal),map.up))<1e-6)
        throw RangeError('NavigationMesh contains a vertical face relative to map up. Use walkable surfaces.')
      polygon.links=[]
      polygons.push(polygon)
      for(let i=0;i<points.length;i++){
        const a=points[i],b=points[(i+1)%points.length],ka=key(a),kb=key(b)
        if(ka===kb)throw RangeError('NavigationMesh edge is shorter than the map raster. Reduce the cell size.')
        pair(inner,ka<kb?ka+':'+kb:kb+':'+ka,{polygon,a,b,center:lerp(a,b,.5)})
      }
    }
    for(const [k,e] of inner)if(e)pair(outer,k,e)
  }
  if(!map.use_edge_connections)return polygons
  // Only unmatched boundary edges can span a small gap. Sweep intervals
  // along the longest horizontal extent to avoid comparing every cell pair.
  const free:Portal[]=[]
  for(const edge of outer.values())if(edge?.polygon.region.edges)free.push(edge)
  const m=map.edge_connection_margin
  const span=bounds(free.map(e=>e.center)).size
  const axis=span.x>=span.z?'x':'z',other=axis==='x'?'z':'x'
  const low=(e:Portal)=>Math.min(e.a[axis],e.b[axis])
  free.sort((a,b)=>low(a)-low(b))
  for(let i=0;i<free.length;i++){
    const a=free[i],end=Math.max(a.a[axis],a.b[axis])+m
    for(let j=i+1;j<free.length&&low(free[j])<=end;j++){
      const b=free[j]
      if(a.polygon.region===b.polygon.region||
         Math.max(a.a[other],a.b[other])+m<Math.min(b.a[other],b.b[other])||
         Math.max(b.a[other],b.b[other])+m<Math.min(a.a[other],a.b[other])||
         Math.max(a.a.y,a.b.y)+m<Math.min(b.a.y,b.b.y)||
         Math.max(b.a.y,b.b.y)+m<Math.min(a.a.y,a.b.y))continue
      bridge(a,b,m*m);bridge(b,a,m*m)
    }
  }
  return polygons
}

function inside(points:Vector3[],normal:Vector3,p:Vector3){
  let a=points[points.length-1]
  for(const b of points){
    if(dot(cross(minus(b,a),minus(p,a)),normal)<0)return false
    a=b
  }
  return true
}
function project(points:Vector3[],normal:Vector3,p:Vector3){
  if(inside(points,normal,p)){
    const n=normalized(normal)
    return minus(p,times(n,dot(n,minus(p,points[0]))))
  }
  let closest=points[0],best=Infinity,a=points[points.length-1]
  for(const b of points){
    const q=onSegment(p,a,b),d=distance2(q,p)
    if(d<best){best=d;closest=q}
    a=b
  }
  return closest
}
function* triangles(points:Vector3[]){
  for(let i=2;i<points.length;i++)yield [points[0],points[i-1],points[i]]
}
function faceNormal([a,b,c]:Vector3[]){return cross(minus(b,a),minus(c,a))}

// Nearly all cells on a level can be rejected without allocating any
// vectors or triangulating their polygons for a nearest-point query.
function distanceToBox2(box:AABB,p:Vector3){
  const a=box.position,s=box.size
  const x=Math.max(0,a.x-p.x,p.x-a.x-s.x)
  const y=Math.max(0,a.y-p.y,p.y-a.y-s.y)
  const z=Math.max(0,a.z-p.z,p.z-a.z-s.z)
  return x*x+y*y+z*z
}

// Path endpoints use the actual triangle fan, including the elevation of
// each face. Closest-point API normals use the polygon's first three vertices.
export function closest(polygons:Polygon[],p:Vector3,allowed?:(region:Region)=>boolean){
  let point=zero,polygon:Polygon|undefined,distance=Infinity
  for(const poly of polygons){
    if(allowed&&!allowed(poly.region))continue
    if(distanceToBox2(poly.box,p)>distance)continue
    if(allowed&&poly.points.length>3){
      for(const face of triangles(poly.points)){
        const q=project(face,faceNormal(face),p),d=distance2(p,q)
        if(d<distance){distance=d;point=q;polygon=poly}
      }
    }else{
      const q=project(poly.points,poly.normal,p),d=distance2(p,q)
      if(d<distance){distance=d;point=q;polygon=poly}
    }
    if(distance===0)break
  }
  return {polygon,point,distance}
}

export function closestToSegment(polygons:Polygon[],from:Vector3,to:Vector3,collision=false){
  const direction=minus(to,from),dd=dot(direction,direction)
  let hit=Infinity,point=zero,best=Infinity
  for(const poly of polygons){
    for(const face of triangles(poly.points)){
      const n=faceNormal(face),den=dot(n,direction)
      if(den!==0){
        const t=dot(n,minus(face[0],from))/den
        if(t>=0&&t<=1&&t<hit){
          const p=lerp(from,to,t)
          if(inside(face,n,p)){hit=t;point=p}
        }
      }
      if(collision||hit!==Infinity)continue
      for(const p of [from,to]){
        const q=project(face,n,p),d=distance2(p,q)
        if(d<best){best=d;point=q}
      }
    }
    if(collision||hit!==Infinity)continue
    let a=poly.points[poly.points.length-1]
    for(const b of poly.points){
      const edge=minus(b,a),r=minus(from,a),ee=dot(edge,edge),de=dot(direction,edge)
      const det=dd*ee-de*de
      const t=det>0?clamp((de*dot(edge,r)-ee*dot(direction,r))/det):0
      const q=onSegment(lerp(from,to,t),a,b),d=distance2(q,onSegment(q,from,to))
      if(d<best){best=d;point=q}
      a=b
    }
  }
  return point
}

export function randomPoint(regions:Region[],layers:number|null,uniform:boolean,random:()=>number){
  const choices=regions.filter(r=>r.enabled&&(layers===null||r.layers&layers)&&r.polygons.length)
  if(!choices.length)return zero
  const pick=<T>(items:T[])=>items[Math.min(items.length-1,Math.floor(random()*items.length))]
  let face:Vector3[]
  if(uniform){
    const faces=choices.flatMap(r=>r.polygons.flatMap(p=>[...triangles(p.points)]))
    const weights=faces.map(t=>length(faceNormal(t)))
    let at=random()*weights.reduce((a,b)=>a+b,0)
    face=faces.find((_,i)=>(at-=weights[i])<=0)??faces[faces.length-1]
  }else face=pick([...triangles(pick(pick(choices).polygons).points)])
  const [a,b,c]=face
  let u=random(),v=random()
  if(u+v>1){u=1-u;v=1-v}
  return plus(a,plus(times(minus(b,a),u),times(minus(c,a),v)))
}

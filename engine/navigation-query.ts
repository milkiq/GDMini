// Godot 4.8 NavMeshQueries2D, NavRegionBuilder2D and Triangle2, reduced to
// the built-in distance metric and planar meshes. See Godot-MIT.txt.
import {Vector2} from './value.js'
declare const GDMINI_NAVIGATION_LINK:boolean

const f=Math.fround
const unit=(x:number)=>Math.max(0,Math.min(1,f(x)))
const dot=(a:Vector2,b:Vector2)=>f(f(a.x*b.x)+f(a.y*b.y))
const squared=(a:Vector2,b:Vector2)=>{const d=a.minus(b);return dot(d,d)}
function turn(a:Vector2,b:Vector2,c:Vector2){
  const u=b.minus(a),v=c.minus(a)
  return f(f(u.x*v.y)-f(u.y*v.x))
}
function near(a:Vector2,b:Vector2){
  return Math.abs(a.x-b.x)<Math.max(1,Math.abs(a.x))*1e-5&&Math.abs(a.y-b.y)<Math.max(1,Math.abs(a.y))*1e-5
}
function segment(p:Vector2,a:Vector2,b:Vector2){
  const d=b.minus(a),l=dot(d,d)
  if(l<1e-20)return a
  const k=f(dot(p.minus(a),d)/l)
  return k<=0?a:k>=1?b:a.plus(d.times(k))
}
// Preserve the editor's fan triangulation and real_t intermediate rounding.
// Closest-point queries on the map use edges instead of this path projection.
let triX=0,triY=0
function triangleDist(px:number,py:number,v0:Vector2,v1:Vector2,v2:Vector2):number{
  const ux=f(v1.x-v0.x),uy=f(v1.y-v0.y),vx=f(v2.x-v0.x),vy=f(v2.y-v0.y),rx=f(v0.x-px),ry=f(v0.y-py)
  const a=f(f(ux*ux)+f(uy*uy)),b=f(f(ux*vx)+f(uy*vy)),c=f(f(vx*vx)+f(vy*vy))
  const d=f(f(ux*rx)+f(uy*ry)),e=f(f(vx*rx)+f(vy*ry))
  const det=f(f(a*c)-f(b*b))
  let s=f(f(b*e)-f(c*d)),t=f(f(b*d)-f(a*e))
  if(f(s+t)<det){
    if(s<0&&!(t<0&&d<0)){s=0;t=unit(-e/c)}
    else if(t<0){s=unit(-d/a);t=0}
    else {const inv=f(1/det);s=f(s*inv);t=f(t*inv)}
  }else if(s<0&&f(c+e)<=f(b+d)){
    s=0;t=unit(-e/c)
  }else if(s>=0&&t<0&&f(a+d)<=f(b+e)){
    s=unit(-d/a);t=0
  }else{
    const num=s<0?f(f(c+e)-f(b+d)):f(f(f(c+e)-b)-d)
    s=unit(num/f(f(a-2*b)+c));t=f(1-s)
  }
  const ms=f(s),mt=f(t)
  const qx=f(f(v0.x+f(ux*ms))+f(vx*mt)),qy=f(f(v0.y+f(uy*ms))+f(vy*mt))
  triX=qx;triY=qy
  const dx=f(qx-px),dy=f(qy-py)
  return f(Math.sqrt(f(f(dx*dx)+f(dy*dy))))
}

export type RegionGeometry={
  vertices:Vector2[];faces:number[][];layers:number;raster:number;margin:number;connect:boolean
  rid?:object;ownerId?:number;owner?:object|null
  enterCost?:number;travelCost?:number
  link?:true
  connections?:[Vector2,Vector2][]
}
export type PathOptions={
  accept?:(region:RegionGeometry)=>boolean
  owners?:RegionGeometry[]
  maxPolygons?:number
  maxDistance?:number
  rawEntries?:boolean
}
type Cell={region:RegionGeometry;points:Vector2[];links:Portal[];minX:number;minY:number;maxX:number;maxY:number}
type CellGrid={minX:number;minY:number;invW:number;invH:number;cols:number;rows:number;buckets:(Cell[]|undefined)[]}
const gridSlot=Symbol('navGrid')
type IndexedCells=Cell[]&{[gridSlot]?:CellGrid}
type Portal={cell:Cell;a:Vector2;b:Vector2;midpoint:Vector2}
type Edges=Map<string,Portal[]>
function edgeKey(a:Vector2,b:Vector2,size:number){
  const key=(p:Vector2)=>Math.floor(f(p.x/size))+','+Math.floor(f(p.y/size))
  const x=key(a),y=key(b)
  return x<y?x+':'+y:y+':'+x
}
function insert(edges:Edges,key:string,edge:Portal){
  const pair=edges.get(key)
  if(!pair)edges.set(key,[edge])
  // Distinct float vertices can fall into the same raster cell. Godot 4.8
  // connects the first two in face order, discarding later connections.
  // True non-manifold geometry is separately rejected before packaging.
  else if(pair.length===1)pair.push(edge)
}
function connect(edges:Edges,unmatched:(key:string,p:Portal)=>void){
  for(const [key,[x,y]] of edges){
    if(!y)unmatched(key,x)
    else {x.cell.links.push(y);y.cell.links.push(x)}
  }
}
function nearEdge(x:Portal,y:Portal){
  const edge=x.b.minus(x.a),l=dot(edge,edge)
  const a=f(dot(edge,y.a.minus(x.a))/l),b=f(dot(edge,y.b.minus(x.a))/l)
  if((a<0&&b<0)||(a>1&&b>1))return
  const first=x.a.plus(edge.times(unit(a))),second=x.a.plus(edge.times(unit(b)))
  const interpolate=(k:number)=>y.a.plus(y.b.minus(y.a).times(k))
  const p=a>=0&&a<=1?y.a:interpolate(f(1-a)/f(b-a))
  const q=b>=0&&b<=1?y.b:interpolate(-a/f(b-a))
  const max=f(x.cell.region.margin**2)
  if(squared(first,p)>max||squared(second,q)>max)return
  const start=first.plus(p).times(.5),end=second.plus(q).times(.5)
  x.cell.links.push({...y,a:start,b:end})
  x.cell.region.connections?.push([start,end])
}
export function buildMap(regions:RegionGeometry[]){
  const cells:IndexedCells=[],edges:Edges=new Map(),free=new Map<RegionGeometry,Portal[]>()
  let mapMinX=Infinity,mapMinY=Infinity,mapMaxX=-Infinity,mapMaxY=-Infinity
  for(const region of regions){
    const local:Edges=new Map()
    for(const face of region.faces){
      const points=face.map(i=>region.vertices[i])
      let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity
      for(let i=0;i<points.length;i++){
        const p=points[i]
        if(p.x<minX)minX=p.x
        if(p.y<minY)minY=p.y
        if(p.x>maxX)maxX=p.x
        if(p.y>maxY)maxY=p.y
      }
      if(minX<mapMinX)mapMinX=minX
      if(minY<mapMinY)mapMinY=minY
      if(maxX>mapMaxX)mapMaxX=maxX
      if(maxY>mapMaxY)mapMaxY=maxY
      const cell:Cell={region,points,links:[],minX,minY,maxX,maxY}
      cells.push(cell)
      for(let i=0;i<points.length;i++){
        const a=points[i],b=points[(i+1)%points.length]
        insert(local,edgeKey(a,b,region.raster),{cell,a,b,midpoint:a.plus(b).times(.5)})
      }
    }
    connect(local,(key,p)=>insert(edges,key,p))
  }
  connect(edges,(_,p)=>{
    const r=p.cell.region
    if(!r.connect)return
    if(!free.has(r))free.set(r,[])
    free.get(r)!.push(p)
  })
  for(const [r,a] of free)for(const [s,b] of free)if(r!==s)
    for(const x of a)for(const y of b)nearEdge(x,y)
  if(cells.length>=16&&mapMaxX>mapMinX&&mapMaxY>mapMinY){
    const cols=16,rows=16
    const invW=cols/(mapMaxX-mapMinX+1e-3),invH=rows/(mapMaxY-mapMinY+1e-3)
    const buckets:(Cell[]|undefined)[]=new Array(cols*rows)
    const pad=1e-2
    for(let ci=0;ci<cells.length;ci++){
      const c=cells[ci]
      const x0=Math.max(0,Math.min(cols-1,((c.minX-pad-mapMinX)*invW)|0))
      const x1=Math.max(0,Math.min(cols-1,((c.maxX+pad-mapMinX)*invW)|0))
      const y0=Math.max(0,Math.min(rows-1,((c.minY-pad-mapMinY)*invH)|0))
      const y1=Math.max(0,Math.min(rows-1,((c.maxY+pad-mapMinY)*invH)|0))
      for(let y=y0;y<=y1;y++){
        const row=y*cols
        for(let x=x0;x<=x1;x++){
          const idx=row+x
          let b=buckets[idx]
          if(!b)buckets[idx]=b=[]
          b.push(c)
        }
      }
    }
    cells[gridSlot]={minX:mapMinX,minY:mapMinY,invW,invH,cols,rows,buckets}
  }
  return cells
}
export type NavigationCells=ReturnType<typeof buildMap>

export function closest(cells:NavigationCells,point:Vector2,owner?:{rid:object|null}){
  const px=point.x,py=point.y
  const grid=cells[gridSlot]
  if(grid){
    const gx=((px-grid.minX)*grid.invW)|0,gy=((py-grid.minY)*grid.invH)|0
    if(gx>=0&&gx<grid.cols&&gy>=0&&gy<grid.rows){
      const bucket=grid.buckets[gy*grid.cols+gx]
      if(bucket){
        for(let bi=0;bi<bucket.length;bi++){
          const c=bucket[bi]
          if(px<c.minX||px>c.maxX||py<c.minY||py>c.maxY)continue
          const points=c.points,sign=turn(points[0],points[1],points[2])
          let prev=points[points.length-1],inside=true
          for(let i=0;i<points.length;i++){
            const next=points[i]
            if(turn(prev,next,point)*sign<=0){inside=false;break}
            prev=next
          }
          if(inside){if(owner)owner.rid=c.region.rid??null;return point}
        }
      }
    }
  }
  let found=new Vector2(),distance=Infinity
  for(let ci=0;ci<cells.length;ci++){
    const c=cells[ci]
    if(distance<Infinity){
      const dx=px<c.minX?c.minX-px:px>c.maxX?px-c.maxX:0
      const dy=py<c.minY?c.minY-py:py>c.maxY?py-c.maxY:0
      if(dx*dx+dy*dy>distance*1.0002+1e-3)continue
    }
    const points=c.points,sign=turn(points[0],points[1],points[2])
    let prev=points[points.length-1],inside=true
    for(let i=0;i<points.length;i++){
      const next=points[i]
      if(turn(prev,next,point)*sign<=0){
        inside=false
        const hit=segment(point,prev,next),d=squared(hit,point)
        if(d<distance){found=hit;distance=d;if(owner)owner.rid=c.region.rid??null}
        if(!hit.equals(prev)&&!hit.equals(next))break
      }
      prev=next
    }
    if(inside){if(owner)owner.rid=c.region.rid??null;return point}
  }
  return found
}
type Endpoint={cell:Cell;point:Vector2;distance:number}
export function project(cells:IndexedCells,p:Vector2,mask?:number){
  const px=p.x,py=p.y
  let upper=Infinity
  const grid=cells[gridSlot]
  if(grid){
    const gx=((px-grid.minX)*grid.invW)|0,gy=((py-grid.minY)*grid.invH)|0
    if(gx>=0&&gx<grid.cols&&gy>=0&&gy<grid.rows){
      const bucket=grid.buckets[gy*grid.cols+gx]
      if(bucket){
        for(let bi=0;bi<bucket.length;bi++){
          const cell=bucket[bi]
          if(mask!==undefined&&!(cell.region.layers&mask))continue
          const poly=cell.points
          for(let j=2;j<poly.length;j++){
            const distance=triangleDist(px,py,poly[0],poly[j-1],poly[j])
            if(!Number.isFinite(distance))continue
            if(distance===0)return {point:new Vector2(triX,triY),cell,distance:0}
            if(distance+1e-3<upper)upper=distance+1e-3
          }
        }
      }
    }
  }
  let result:Endpoint|undefined
  let bestDist=Infinity
  for(let ci=0;ci<cells.length;ci++){
    const cell=cells[ci]
    if(mask!==undefined&&!(cell.region.layers&mask))continue
    if(upper<Infinity){
      const dx=px<cell.minX?cell.minX-px:px>cell.maxX?px-cell.maxX:0
      if(dx>upper)continue
      const dy=py<cell.minY?cell.minY-py:py>cell.maxY?py-cell.maxY:0
      if(dy>upper||dx*dx+dy*dy>upper*upper)continue
    }
    const poly=cell.points
    for(let j=2;j<poly.length;j++){
      const distance=triangleDist(px,py,poly[0],poly[j-1],poly[j])
      if(Number.isFinite(distance)&&(!result||distance<bestDist)){
        bestDist=distance
        if(distance+1e-3<upper)upper=distance+1e-3
        result={point:new Vector2(triX,triY),cell,distance}
        if(distance===0)return result
      }
    }
  }
  return result
}

export function closestOwner(cells:NavigationCells,p:Vector2){
  const owner:{rid:object|null}={rid:null}
  closest(cells,p,owner)
  return owner.rid
}

type Step={cell:Cell;entry:Vector2;cost:number;estimate:number;portal:Portal;from?:Step;index?:number}
function before(a:Step,b:Step){
  const x=f(a.cost+a.estimate),y=f(b.cost+b.estimate)
  return x===y?a.estimate<b.estimate:x<y
}
// Godot keeps one mutable search record per polygon. When a cheaper entry
// replaces an expanded record, descendants already pointing at that polygon
// must also follow its updated predecessor during funnel reconstruction.
class Frontier {
  #heap:Step[]=[]
  #set(i:number,v:Step){this.#heap[i]=v;v.index=i}
  #down(i:number,v:Step){
    const heap=this.#heap
    while(2*i+1<heap.length){
      let j=2*i+1
      if(j+1<heap.length&&before(heap[j+1],heap[j]))j++
      // servers/nav_heap.h moves the left child up on an exact tie.
      if(before(v,heap[j]))break
      this.#set(i,heap[j]);i=j
    }
    this.#set(i,v)
  }
  push(v:Step){
    const first=v.index??this.#heap.length
    let i=first
    while(i){
      const j=(i-1)>>1
      if(!before(v,this.#heap[j]))break
      this.#set(i,this.#heap[j]);i=j
    }
    if(i===first&&v.index!==undefined)this.#down(i,v)
    else this.#set(i,v)
  }
  pop(){
    const heap=this.#heap,top=heap[0],tail=heap.pop()
    if(top)top.index=undefined
    if(tail&&heap.length)this.#down(0,tail)
    return top
  }
}
function corridor(start:Endpoint,end:Endpoint,target:Vector2,mask:number,options?:PathOptions):{last:Step;point:Vector2}{
  const {cell,point}=start
  const origin:Step={cell,entry:point,cost:0,estimate:0,portal:{cell,a:point,b:point,midpoint:point}}
  const open=new Frontier(),best=new Map<Cell,Step>([[cell,origin]])
  let nearest=origin,distance=Infinity,visited=0
  let previous=cell.region
  open.push(origin)
  for(let step=open.pop();step;step=open.pop()){
    if(step.cell===end.cell)return {last:step,point:end.point}
    // A link can be traversed, but cannot be the last walkable face of a partial route.
    if(step!==origin&&!((typeof GDMINI_NAVIGATION_LINK==='undefined'||GDMINI_NAVIGATION_LINK)&&step.cell.region.link)){
      const d=squared(step.entry,target)
      if(d<distance){nearest=step;distance=d}
    }
    visited++
    if(options?.maxPolygons&&visited>=options.maxPolygons)break
    if(options?.maxDistance&&squared(step.entry,point)>options.maxDistance**2)break
    // In 4.8 the enter charge is carried from the previously popped owner
    // when the heap crosses a region boundary, including on a partial path.
    const current=step.cell.region
    const enter=previous===current?0:previous.enterCost??0
    previous=current
    for(const portal of step.cell.links){
      const other=portal.cell
      if(!(other.region.layers&mask)||options?.accept&&!options.accept(other.region))continue
      const entry=segment(step.entry,portal.a,portal.b)
      const cost=f(step.cost+f(f(entry.minus(step.entry).length()*(current.travelCost??1))+enter))
      const old=best.get(other)
      if(old&&cost>=old.cost)continue
      const estimate=f(entry.minus(end.point).length()*(other.region.travelCost??1))
      if(old){
        old.entry=entry;old.cost=cost;old.estimate=estimate;old.portal=portal;old.from=step
        open.push(old)
      }else{
        const next={cell:other,entry,cost,estimate,portal,from:step}
        best.set(other,next);open.push(next)
      }
    }
  }
  // An unreachable destination is projected onto a reachable cell, then
  // searched again with that destination's heuristic, as in the native query.
  const projected=project([nearest.cell,cell],target,mask)!
  return projected.cell===cell?{last:origin,point:projected.point}:
    corridor(start,projected,target,mask,options?.accept?{accept:options.accept}:undefined)
}
function clip(path:Vector2[],from:Step,to:Step,point:Vector2,owners?:RegionGeometry[]){
  const head=path[path.length-1]
  if(near(head,point))return
  const v=head.minus(point),normal=new Vector2(-v.y,v.x).normalized(),d=dot(normal,head)
  for(let cursor=from;cursor!==to;cursor=cursor.from!){
    const {a,b}=cursor.portal,edge=a.minus(b),den=dot(normal,edge)
    if(near(a,b)||Math.abs(den)<1e-5)continue
    const t=f(f(dot(normal,a)-d)/den)
    if(t < -1e-5||t > 1+1e-5)continue
    const p=a.minus(edge.times(t))
    if(!near(p,point)&&!near(p,path[path.length-1])){
      path.push(p)
      owners?.push(cursor.from!.cell.region)
    }
  }
}
function funnel(first:Endpoint,last:Step,target:Vector2,owners?:RegionGeometry[]){
  const result=[target]
  owners?.push(last.cell.region)
  let pivot=last
  if(pivot.from&&near(target,segment(target,pivot.portal.a,pivot.portal.b)))pivot=pivot.from
  let cursor:Step|undefined=pivot,apex=target,left=target,right=target,li=pivot,ri=pivot
  while(cursor){
    let {a,b}=cursor.portal
    if(turn(apex,a,b)<0)[a,b]=[b,a]
    let next:Step|undefined,point:Vector2|undefined
    if(turn(apex,left,a)>=0){
      if(left.equals(apex)||turn(apex,a,right)>0){li=cursor;left=a}
      else {next=ri;point=right}
    }
    if(!next&&turn(apex,right,b)<=0){
      if(right.equals(apex)||turn(apex,b,left)<0){ri=cursor;right=b}
      else {next=li;point=left}
    }
    if(next&&point){
      clip(result,pivot,next,point,owners)
      pivot=li=ri=cursor=next
      apex=left=right=point
      result.push(point)
      owners?.push(next.cell.region)
    }
    cursor=cursor.from
  }
  if(!first.point.equals(result[result.length-1])){
    result.push(first.point)
    owners?.push(first.cell.region)
  }
  owners?.reverse()
  return result.reverse()
}
export function queryPath(cells:NavigationCells,origin:Vector2,destination:Vector2,optimize:boolean,layers:number,options?:PathOptions){
  const {accept,owners}=options??{}
  if(accept)cells=cells.filter(c=>accept(c.region))
  const start=project(cells,origin,layers),end=project(cells,destination,layers)
  if(!start||!end)return []
  const {last,point}=corridor(start,end,destination,layers,options)
  if(!last.from){
    owners?.push(start.cell.region,last.cell.region)
    return [start.point,point]
  }
  if(optimize)return funnel(start,last,point,owners)
  const out=[point]
  owners?.push(last.cell.region)
  for(let step=last;step.from;step=step.from){
    out.push(options?.rawEntries?step.entry:step.portal.midpoint)
    owners?.push(step.cell.region)
  }
  out.push(start.point)
  owners?.push(start.cell.region)
  owners?.reverse()
  return out.reverse()
}

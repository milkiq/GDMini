import {Frontier} from '../astar-frontier.js'
import {RefCounted} from '../object.js'
import {closeVector} from '../space-math.js'
import {Vector3} from '../value.js'
import {accessors} from './accessors.js'
import {array} from './containers.js'
import {Plane,RID,cross,dot,length,lerp,minus,normalized} from './math.js'
import {closest,distance2,onSegment,type Polygon,type Portal,type Region} from './navigation-geometry.js'
declare const GDMINI_SPATIAL_NAV_LINK:boolean

export class PathParameters extends RefCounted {
  readonly $kind='NavigationPathQueryParameters3D'
  get_class(){return this.$kind}
  map=new RID()
  start_position=new Vector3()
  target_position=new Vector3()
  private $layers=1
  get navigation_layers(){return this.$layers}
  set navigation_layers(n:number){this.$layers=n>>>0}
  pathfinding_algorithm=0
  path_postprocessing=0
  metadata_flags=7
  simplify_path=false
  private $epsilon=0
  get simplify_epsilon(){return this.$epsilon}
  set simplify_epsilon(v:number){this.$epsilon=Math.max(0,Math.fround(v))}
  private $length=0
  get path_return_max_length(){return this.$length}
  set path_return_max_length(v:number){this.$length=Math.max(0,Math.fround(v))}
  private $radius=0
  get path_return_max_radius(){return this.$radius}
  set path_return_max_radius(v:number){this.$radius=Math.max(0,Math.fround(v))}
  path_search_max_polygons=4096
  private $distance=0
  get path_search_max_distance(){return this.$distance}
  set path_search_max_distance(v:number){this.$distance=Math.max(0,Math.fround(v))}
  private $include:RID[]=[]
  private $exclude:RID[]=[]
  get included_regions(){return array('Array[RID]',this.$include.slice()) as RID[]}
  set included_regions(list:RID[]){this.$include=list.slice()}
  get excluded_regions(){return array('Array[RID]',this.$exclude.slice()) as RID[]}
  set excluded_regions(list:RID[]){this.$exclude=list.slice()}
}
export class PathResult extends RefCounted {
  readonly $kind='NavigationPathQueryResult3D'
  get_class(){return this.$kind}
  path_length=0
  path=array('PackedVector3Array',[])
  path_types=array('PackedInt32Array',[])
  path_rids=array('Array[RID]',[])
  path_owner_ids=array('PackedInt64Array',[])
  reset(){
    this.path=array('PackedVector3Array',[])
    this.path_types=array('PackedInt32Array',[])
    this.path_rids=array('Array[RID]',[])
    this.path_owner_ids=array('PackedInt64Array',[])
  }
}
export function registerQueries(){
  accessors(PathParameters,`map start_position target_position navigation_layers pathfinding_algorithm
    path_postprocessing metadata_flags simplify_path simplify_epsilon included_regions excluded_regions
    path_return_max_length path_return_max_radius path_search_max_polygons path_search_max_distance`)
  accessors(PathResult,'path path_types path_rids path_owner_ids path_length')
}

type Step={polygon:Polygon,portal:Portal,entry:Vector3,prev?:Step,g:number,total:number,slot:number}
type Waypoint={point:Vector3,region:Region}
const f=Math.fround

// The traversal cost is measured between successive entries on the shared
// edges. A polygon-center graph distorts both route choice and partial paths.
function corridor(polygons:Polygon[],q:PathParameters){
  const include=new Set(q.included_regions),exclude=new Set(q.excluded_regions)
  const usable=(r:Region)=>r.enabled&&!!(r.layers&q.navigation_layers)&&
    // The pinned 4.8 link iteration does not expose the two source polygons
    // required to pass an explicit region filter.
    !((typeof GDMINI_SPATIAL_NAV_LINK==='undefined'||GDMINI_SPATIAL_NAV_LINK)&&r.link&&(include.size||exclude.size))&&
    !exclude.has(r.rid)&&(!include.size||include.has(r.rid))
  const a=closest(polygons,q.start_position,usable),b=closest(polygons,q.target_position,usable)
  if(!a.polygon||!b.polygon)return
  const start:Step={polygon:a.polygon,entry:a.point,slot:0,g:0,total:0,
    portal:{polygon:a.polygon,a:a.point,b:a.point,center:a.point}}
  const best=new Map<Polygon,Step>([[a.polygon,start]]),open=new Frontier<Step>()
  open.update(start)
  let last=start,nearest=Infinity,visited=0,previous=start.polygon.region
  const maxDistance=q.path_search_max_distance
  while(open.heap.length){
    const step=open.take(),region=step.polygon.region
    if(best.get(step.polygon)!==step)continue
    if(step.polygon===b.polygon){last=step;break}
    if(step!==start&&!((typeof GDMINI_SPATIAL_NAV_LINK==='undefined'||GDMINI_SPATIAL_NAV_LINK)&&region.link)){
      const d=distance2(step.entry,q.target_position)
      if(d<nearest){last=step;nearest=d}
    }
    visited++
    if(q.path_search_max_polygons>0&&visited>=q.path_search_max_polygons||
       maxDistance>0&&distance2(step.entry,start.entry)>maxDistance*maxDistance)break
    // The 4.8 search carries the previous expansion's entry cost into
    // the next expansion when the active region changes.
    const enter=previous===region?0:previous.enter
    previous=region
    for(const portal of step.polygon.links){
      const next=portal.polygon,r=next.region
      if(!usable(r))continue
      const entry=onSegment(step.entry,portal.a,portal.b)
      const g=f(step.g+f(f(length(minus(entry,step.entry))*region.travel)+enter))
      const old=best.get(next)
      if(old&&old.g<=g)continue
      const total=f(g+f(length(minus(entry,b.point))*r.travel))
      const candidate={polygon:next,portal,prev:step,g,total,entry,slot:open.heap.length}
      best.set(next,candidate)
      open.update(candidate)
    }
  }
  let end=b.point
  if(last.polygon!==b.polygon){
    // Keep the result on the reachable island, even when the target is on
    // another floor with the very same horizontal coordinates.
    const reachable=closest([last.polygon,start.polygon],q.target_position,usable)
    if(reachable.polygon===start.polygon)last=start
    end=reachable.point
  }
  const steps:Step[]=[]
  for(let p:Step|undefined=last;p;p=p.prev)steps.push(p)
  return {steps:steps.reverse(),end}
}

// Pull the corridor taut, walking back from the target. Every crossed
// portal contributes its actual 3D intersection, so ramps keep their height
// and metadata follows the region on the correct side of the crossing.
function funnel(steps:Step[],end:Vector3,up:Vector3){
  let index=steps.length-1
  const path:Waypoint[]=[{point:end,region:steps[index].polygon.region}]
  const edge=steps[index].portal
  if(closeVector(end,onSegment(end,edge.a,edge.b)))index--
  let apex=end,left=end,right=end,leftIndex=index,rightIndex=index
  const turn=(a:Vector3,b:Vector3)=>dot(cross(minus(b,apex),minus(a,apex)),up)
  function corner(target:Vector3,stop:number){
    const normal=normalized(cross(minus(apex,target),up))
    const plane=new Plane(normal,dot(normal,apex))
    for(let j=index;j>stop;j--){
      const {a,b}=steps[j].portal
      const point=plane.intersects_segment(a,b)
      if(point&&!closeVector(point,target)&&!closeVector(point,path[path.length-1].point))
        path.push({point,region:steps[j-1].polygon.region})
    }
    path.push({point:target,region:steps[stop].polygon.region})
    apex=left=right=target
    index=leftIndex=rightIndex=stop
    return stop
  }
  for(let i=index;i>=0;i--){
    let {a,b}=steps[i].portal
    if(turn(a,b)<0)[a,b]=[b,a]
    if(turn(left,a)>=0){
      if(!left.equals(apex)&&turn(a,right)<=0){i=corner(right,rightIndex);continue}
      left=a;leftIndex=i
    }
    if(turn(right,b)<=0){
      if(!right.equals(apex)&&turn(b,left)>=0){i=corner(left,leftIndex);continue}
      right=b;rightIndex=i
    }
  }
  if(!apex.equals(steps[0].entry))path.push({point:steps[0].entry,region:steps[0].polygon.region})
  return path.reverse()
}

export function simplify<T>(path:T[],point:(item:T)=>Vector3,epsilon:number){
  if(path.length<=2)return path.slice()
  const keep=new Set([0,path.length-1]),todo=[[0,path.length-1]]
  while(todo.length){
    const [a,b]=todo.pop()!
    let best=Math.max(epsilon,0)**2,at=-1
    for(let i=a+1;i<b;i++){
      const p=point(path[i]),d=distance2(p,onSegment(p,point(path[a]),point(path[b])))
      if(d>best){best=d;at=i}
    }
    if(at!==-1){keep.add(at);todo.push([a,at],[at,b])}
  }
  return path.filter((_,i)=>keep.has(i))
}

function limit(path:Waypoint[],maxLength:number,radius:number){
  let size=0
  for(let i=1;i<path.length;i++){
    const a=path[i-1].point,b=path[i].point,delta=minus(b,a),d=length(delta)
    let t=1
    if(radius>0&&distance2(b,path[0].point)>radius*radius){
      const r=minus(a,path[0].point),k=dot(r,delta)
      t=(Math.sqrt(Math.max(0,k*k-dot(delta,delta)*(dot(r,r)-radius*radius)))-k)/dot(delta,delta)
    }
    if(maxLength>0&&size+d*t>maxLength)t=(maxLength-size)/d
    size=f(size+d*t)
    if(t<1){
      path[i].point=lerp(a,b,t)
      path.length=i+1
      break
    }
  }
  return size
}

export function query(polygons:Polygon[],up:Vector3,q:PathParameters,res:PathResult){
  res.reset()
  res.path_length=0
  const route=corridor(polygons,q)
  if(!route)return
  const {steps,end}=route
  let path:Waypoint[]
  if(steps.length===1||q.path_postprocessing===1||q.path_postprocessing===2){
    path=steps.map((s,i)=>({point:i&&q.path_postprocessing===1?s.portal.center:s.entry,region:s.polygon.region}))
    path.push({point:end,region:steps[steps.length-1].polygon.region})
  }else path=funnel(steps,end,up)
  if(q.simplify_path)path=simplify(path,w=>w.point,q.simplify_epsilon)
  res.path_length=limit(path,q.path_return_max_length,q.path_return_max_radius)
  res.path=array('PackedVector3Array',path.map(w=>w.point))
  if(q.metadata_flags&1)res.path_types=array('PackedInt32Array',path.map(w=>
    (typeof GDMINI_SPATIAL_NAV_LINK==='undefined'||GDMINI_SPATIAL_NAV_LINK)&&w.region.link?1:0))
  if(q.metadata_flags&2)res.path_rids=array('Array[RID]',path.map(w=>w.region.rid))
  if(q.metadata_flags&4)res.path_owner_ids=array('PackedInt64Array',path.map(w=>w.region.owner))
}

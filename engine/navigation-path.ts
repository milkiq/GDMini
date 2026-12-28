import {RefCounted,type GDObject} from './object.js'
import {ridOwner} from './variants.js'
import {Vector2,vectorDistance,vectorDistanceSquared,vectorDot,vectorLengthSquared,markPacked} from './value.js'
import {queryPath,type NavigationCells,type RegionGeometry} from './navigation-query.js'
declare const GDMINI_NAVIGATION_LINK:boolean

type RID=object|null
const f=Math.fround
export class NavigationPathQueryParameters2D extends RefCounted {
  static readonly PATHFINDING_ALGORITHM_ASTAR=0
  static readonly PATH_POSTPROCESSING_CORRIDORFUNNEL=0
  static readonly PATH_POSTPROCESSING_EDGECENTERED=1
  static readonly PATH_POSTPROCESSING_NONE=2
  static readonly PATH_METADATA_INCLUDE_NONE=0
  static readonly PATH_METADATA_INCLUDE_TYPES=1
  static readonly PATH_METADATA_INCLUDE_RIDS=2
  static readonly PATH_METADATA_INCLUDE_OWNERS=4
  static readonly PATH_METADATA_INCLUDE_ALL=7

  map:RID=null
  start_position=new Vector2()
  target_position=new Vector2()
  #layers=1
  pathfinding_algorithm=0
  path_postprocessing=0
  metadata_flags=7
  simplify_path=false
  simplify_epsilon=0
  path_return_max_length=0
  path_return_max_radius=0
  path_search_max_polygons=4096
  path_search_max_distance=0
  #excluded:RID[]=[]
  #included:RID[]=[]
  get excluded_regions(){return this.#excluded.slice()}
  set excluded_regions(v:RID[]){this.#excluded=v.slice()}
  get included_regions(){return this.#included.slice()}
  set included_regions(v:RID[]){this.#included=v.slice()}
  get navigation_layers(){return this.#layers}
  set navigation_layers(v:number){this.#layers=v>>>0}
  get_map(){return this.map}
  set_map(v:RID){this.map=v}
  get_start_position(){return this.start_position}
  set_start_position(v:Vector2){this.start_position=v}
  get_target_position(){return this.target_position}
  set_target_position(v:Vector2){this.target_position=v}
  get_navigation_layers(){return this.navigation_layers}
  set_navigation_layers(v:number){this.navigation_layers=v}
  get_pathfinding_algorithm(){return this.pathfinding_algorithm}
  set_pathfinding_algorithm(v:number){this.pathfinding_algorithm=v}
  get_path_postprocessing(){return this.path_postprocessing}
  set_path_postprocessing(v:number){this.path_postprocessing=v}
  get_metadata_flags(){return this.metadata_flags}
  set_metadata_flags(v:number){this.metadata_flags=v}
  get_simplify_path(){return this.simplify_path}
  set_simplify_path(v:boolean){this.simplify_path=v}
  get_simplify_epsilon(){return this.simplify_epsilon}
  set_simplify_epsilon(v:number){this.simplify_epsilon=v}
  get_excluded_regions(){return this.excluded_regions}
  set_excluded_regions(v:RID[]){this.excluded_regions=v}
  get_included_regions(){return this.included_regions}
  set_included_regions(v:RID[]){this.included_regions=v}
  get_path_return_max_radius(){return this.path_return_max_radius}
  set_path_return_max_radius(v:number){this.path_return_max_radius=v}
  get_path_return_max_length(){return this.path_return_max_length}
  set_path_return_max_length(v:number){this.path_return_max_length=v}
  get_path_search_max_polygons(){return this.path_search_max_polygons}
  set_path_search_max_polygons(v:number){this.path_search_max_polygons=v}
  get_path_search_max_distance(){return this.path_search_max_distance}
  set_path_search_max_distance(v:number){this.path_search_max_distance=v}
}

export class NavigationPathQueryResult2D extends RefCounted {
  static readonly PATH_SEGMENT_TYPE_REGION=0
  static readonly PATH_SEGMENT_TYPE_LINK=1
  #path:Vector2[]=[]
  #types:number[]=[]
  #rids:RID[]=[]
  #ids:number[]=[]
  #owners:(object|undefined)[]=[]
  path_length=0
  get path(){return markPacked(this.#path.slice(),35)}
  set path(v:Vector2[]){this.#path=v.slice()}
  get path_types(){return markPacked(this.#types.slice(),30)}
  set path_types(v:number[]){this.#types=v.slice()}
  get path_rids(){return this.#rids.slice()}
  set path_rids(v:RID[]){this.#rids=v.slice()}
  get path_owner_ids(){return markPacked(this.#ids.slice(),31)}
  set path_owner_ids(v:number[]){this.#ids=v.slice()}
  get_path(){return this.path}
  set_path(v:Vector2[]){this.path=v}
  get_path_types(){return this.path_types}
  set_path_types(v:number[]){this.path_types=v}
  get_path_rids(){return this.path_rids}
  set_path_rids(v:RID[]){this.path_rids=v}
  get_path_owner_ids(){return this.path_owner_ids}
  set_path_owner_ids(v:number[]){this.path_owner_ids=v}
  get_path_length(){return this.path_length}
  set_path_length(v:number){this.path_length=v}
  // Native reset clears the arrays. The last length survives until a query
  // writes its own length, even when the next path is empty.
  reset(){this.#path=[];this.#types=[];this.#rids=[];this.#ids=[];this.#owners=[]}
  $setOwners(owners:RegionGeometry[]){
    this.#owners=owners.map(r=>r.owner===undefined?ridOwner(r.rid??null):r.owner??undefined)
  }
  $at(index:number){return this.#path[index]}
  $length(){return this.#path.length}
  $details(index:number){
    const data=new Map<string,unknown>([['position',this.#path[index]]])
    if(this.#types.length)data.set('type',this.#types[index])
    if(this.#rids.length)data.set('rid',this.#rids[index])
    if(this.#ids.length)data.set('owner',this.#owners[index]??null)
    return data
  }
}

function segmentPoint(p:Vector2,a:Vector2,b:Vector2){
  const u=b.minus(a),d=vectorLengthSquared(u)
  if(!d)return a
  const t=f(vectorDot(p.minus(a),u)/d)
  return t<=0?a:t>=1?b:a.plus(u.times(t))
}

// Iterative Ramer-Douglas-Peucker. Keep original indices so per-waypoint
// metadata stays aligned, including repeated coordinates at a portal.
function simplified(path:Vector2[],epsilon:number){
  const n=path.length
  if(n<=2)return n===2?[0,1]:n?[0]:[]
  const keep=new Uint8Array(n),pending=[0,n-1]
  keep[0]=keep[n-1]=1
  while(pending.length){
    const end=pending.pop()!,start=pending.pop()!
    let best=epsilon*epsilon,middle=-1
    for(let i=start+1;i<end;i++){
      const distance=vectorDistanceSquared(path[i],segmentPoint(path[i],path[start],path[end]))
      if(distance>best){best=distance;middle=i}
    }
    if(middle!==-1){
      keep[middle]=1
      pending.push(start,middle,middle,end)
    }
  }
  const indices:number[]=[]
  for(let i=0;i<n;i++)if(keep[i])indices.push(i)
  return indices
}

export function simplifyPath(path:Vector2[],epsilon:number){
  return markPacked(simplified(path,epsilon).map(i=>path[i]),35)
}

function truncate(points:Vector2[],limit:number,radius:number){
  let length=0
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i],distance=vectorDistance(a,b)
    let remaining=distance
    if(limit>0&&f(length+remaining)>limit)remaining=f(limit-length)
    if(radius>0&&distance>0&&vectorDistance(points[0],b)>radius){
      // Godot 4.8 applies the reverse segment/circle intersection fraction
      // as the distance from the preceding waypoint. Preserve that behavior.
      const axis=b.minus(a).normalized(),diff=b.minus(points[0])
      const projection=vectorDot(diff,axis)
      const delta=Math.max(0,projection*projection-(vectorLengthSquared(diff)-radius*radius))
      remaining=Math.min(remaining,Math.max(0,f((projection-Math.sqrt(delta))/distance)))
    }
    length=f(length+remaining)
    if(remaining<distance){
      points[i]=a.plus(b.minus(a).normalized().times(remaining))
      points.length=i+1
      break
    }
  }
  return length
}

export function executePath(cells:NavigationCells,q:NavigationPathQueryParameters2D,out:NavigationPathQueryResult2D){
  if(q.pathfinding_algorithm!==0||![0,1,2].includes(q.path_postprocessing))
    throw RangeError('Unsupported navigation path mode')
  const included=q.included_regions,excluded=q.excluded_regions
  const accept=included.length||excluded.length?(r:RegionGeometry)=>
    !((typeof GDMINI_NAVIGATION_LINK==='undefined'||GDMINI_NAVIGATION_LINK)&&r.link)&&
    !!r.rid&&(!included.length||included.includes(r.rid))&&!excluded.includes(r.rid):undefined
  let owners:RegionGeometry[]=[]
  let points=queryPath(cells,q.start_position,q.target_position,q.path_postprocessing===0,q.navigation_layers,{
    owners,accept,rawEntries:q.path_postprocessing===2,maxPolygons:q.path_search_max_polygons,
    maxDistance:q.path_search_max_distance
  })
  if(q.simplify_path){
    const indices=simplified(points,Math.max(0,q.simplify_epsilon))
    points=indices.map(i=>points[i])
    owners=indices.map(i=>owners[i])
  }
  out.reset()
  out.path_length=truncate(points,q.path_return_max_length,q.path_return_max_radius)
  out.path=points
  owners.length=points.length
  if(q.metadata_flags&1)out.path_types=owners.map(r=>
    (typeof GDMINI_NAVIGATION_LINK==='undefined'||GDMINI_NAVIGATION_LINK)&&r.link?1:0)
  if(q.metadata_flags&2)out.path_rids=owners.map(r=>r.rid??null)
  if(q.metadata_flags&4){
    out.$setOwners(owners)
    out.path_owner_ids=owners.map(r=>{
      if(r.ownerId!==undefined)return r.ownerId
      const owner=ridOwner(r.rid??null) as GDObject|undefined
      return owner?.get_instance_id()??0
    })
  }
}

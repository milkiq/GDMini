import {GDObject,Signal,callableValid,defer,watchDispose} from '../object.js'
import type {RandomStream} from '../random.js'
import {physicsSystems} from '../tree.js'
import {Vector3} from '../value.js'
import {accessors} from './accessors.js'
import {array} from './containers.js'
import type {World} from './contracts.js'
import {AABB,RID,Transform3D,normalized,up} from './math.js'
import {bounds,buildRegion,closest,closestToSegment,randomPoint,stitch,
  type MapGeometry,type Cost,type Region,type Polygon} from './navigation-geometry.js'
import type {NavigationMesh} from './navigation-mesh.js'
import {PathParameters,PathResult,query,registerQueries,simplify} from './navigation-path.js'
import {Node3D} from './nodes.js'
import {DataObject} from './resources.js'
import {NavigationAgents} from './navigation-agents.js'
import {NavigationLink3D,NavigationLinks} from './navigation-link.js'
declare const GDMINI_SPATIAL_NAV_LINK:boolean
declare const GDMINI_SPATIAL_NAV_AGENT:boolean

export type NavigationSettings=Partial<Omit<MapGeometry,'up'|'raster_scale'>>&{
  up?:[number,number,number],link_connection_radius?:number,merge_rasterizer_cell_scale?:number,
  map_use_async_iterations?:boolean,region_use_async_iterations?:boolean
}
type State=Cost&{
  map:RID,pose:Transform3D,mesh:NavigationMesh|null,dirty:boolean,iteration:number,async:boolean,view?:Region
}
type MapState=MapGeometry&{
  merge_rasterizer_cell_scale:number,
  active:boolean,async:boolean,iteration:number,dirty:boolean,link_connection_radius:number,
  members:Set<State>,regions:Region[],polygons:Polygon[]
}

const empty=/* @__PURE__ */new RID()
const zero=/* @__PURE__ */new Vector3()
// Distinct from instance IDs and GridMap's physics octant RIDs.
let nextRid=0x200000000
function revision(n:number){return n%0xffffffff+1}
function bakeError():never{
  throw Error('SPATIAL_NAVIGATION: runtime navigation baking requires Recast. Supply a baked NavigationMesh.')
}

export class NavigationServer3D extends GDObject {
  readonly $kind='NavigationServer3D'
  get_class(){return this.$kind}
  readonly map_changed=new Signal<[RID]>(this)
  readonly $world3d:DataObject
  readonly $agents?:NavigationAgents
  readonly $links?:NavigationLinks
  readonly $sources=new Set<()=>void>()
  private $maps=new Map<RID,MapState>()
  private $regions=new Map<RID,State>()
  private $active=true
  private $settings:NavigationSettings
  constructor(world:World,private readonly $random:RandomStream){
    super()
    this[defer]=fn=>world.tree.defer(fn)
    world.tree[physicsSystems].add({whilePaused:true,flushQueries(){},step:()=>this.$process()})
    this.$settings=world.project.project.navigation3d??{}
    this.$world3d=world.physics??new DataObject(world,'World3D')
    // World3D owns a lazily created map even in a game without physics.
    let id:RID|undefined
    const get=()=>{
      if(id)return id
      id=this.map_create()
      const cfg=this.$settings
      this.map_set_active(id,true)
      if(cfg.up)this.map_set_up(id,new Vector3(...cfg.up))
      if(cfg.cell_size!==undefined)this.map_set_cell_size(id,cfg.cell_size)
      if(cfg.cell_height!==undefined)this.map_set_cell_height(id,cfg.cell_height)
      this.map_set_merge_rasterizer_cell_scale(id,cfg.merge_rasterizer_cell_scale??1)
      if(cfg.use_edge_connections!==undefined)this.map_set_use_edge_connections(id,cfg.use_edge_connections)
      if(cfg.edge_connection_margin!==undefined)this.map_set_edge_connection_margin(id,cfg.edge_connection_margin)
      if(cfg.link_connection_radius!==undefined)this.map_set_link_connection_radius(id,cfg.link_connection_radius)
      return id
    }
    Object.defineProperty(this.$world3d,'navigation_map',{get})
    this.$world3d.get_navigation_map=get
    if(typeof GDMINI_SPATIAL_NAV_AGENT==='undefined'||GDMINI_SPATIAL_NAV_AGENT)
      this.$agents=new NavigationAgents(world,this)
    if(typeof GDMINI_SPATIAL_NAV_LINK==='undefined'||GDMINI_SPATIAL_NAV_LINK)
      this.$links=new NavigationLinks(this,()=>new RID(++nextRid),id=>{this.$map(id).dirty=true})
  }
  private $map(id:RID){
    const map=this.$maps.get(id)
    if(!map)throw RangeError('Invalid NavigationServer3D map RID')
    return map
  }
  private $region(id:RID){
    const region=this.$regions.get(id)
    if(!region)throw RangeError('Invalid NavigationServer3D region RID')
    return region
  }
  private $mark(r:State){
    r.dirty=true
    if(r.map.is_valid())this.$map(r.map).dirty=true
  }
  private $sync(id:RID,map:MapState){
    if(!map.dirty)return
    const regions:Region[]=[]
    for(const state of map.members){
      if(state.dirty||!state.view){
        state.view=buildRegion(state,state.mesh,state.pose)
        state.iteration=revision(state.iteration)
        state.dirty=false
      }
      regions.push(state.view)
    }
    map.polygons=stitch(regions,map)
    if(typeof GDMINI_SPATIAL_NAV_LINK==='undefined'||GDMINI_SPATIAL_NAV_LINK)
      this.$links?.sync(id,map.polygons,map.link_connection_radius)
    map.regions=regions
    map.iteration=revision(map.iteration)
    map.dirty=false
    this.map_changed.emit(id)
  }
  // Publish coherent snapshots after physics callbacks. Hosts have
  // no worker thread dependency. A forced sync also works on inactive maps.
  private $process(){
    if(!this.$active)return
    for(const refresh of this.$sources)refresh()
    if(typeof GDMINI_SPATIAL_NAV_LINK==='undefined'||GDMINI_SPATIAL_NAV_LINK)
      this.$links?.transforms.forEach(refresh=>refresh())
    if(typeof GDMINI_SPATIAL_NAV_AGENT==='undefined'||GDMINI_SPATIAL_NAV_AGENT)this.$agents?.sync()
    for(const [id,map] of this.$maps)if(map.active)this.$sync(id,map)
    if(typeof GDMINI_SPATIAL_NAV_AGENT==='undefined'||GDMINI_SPATIAL_NAV_AGENT)this.$agents?.step(this)
  }
  map_force_update(id:RID){
    for(const refresh of this.$sources)refresh()
    if(typeof GDMINI_SPATIAL_NAV_AGENT==='undefined'||GDMINI_SPATIAL_NAV_AGENT)this.$agents?.sync()
    this.$sync(id,this.$map(id))
  }
  set_active(on:boolean){this.$active=on}
  get_maps(){return array('Array[RID]',[...this.$maps.keys()])}
  map_create(){
    const id=new RID(++nextRid)
    // In 4.8 a raw map starts with the full cell dimensions. Its first
    // raster setting change applies the scale, including World3D's setup.
    this.$maps.set(id,{active:false,async:this.$settings.map_use_async_iterations??true,iteration:0,dirty:true,raster_scale:1,
      up,cell_size:.25,cell_height:.25,merge_rasterizer_cell_scale:Math.fround(.1),use_edge_connections:true,
      edge_connection_margin:.25,link_connection_radius:1,members:new Set(),regions:[],polygons:[]})
    return id
  }
  map_set_active(id:RID,on:boolean){this.$map(id).active=on}
  map_is_active(id:RID){return this.$map(id).active}
  map_get_iteration_id(id:RID){return this.$maps.get(id)?.iteration??0}
  map_get_use_async_iterations(id:RID){return this.$map(id).async}
  map_set_use_async_iterations(id:RID,on:boolean){this.$map(id).async=on}
  private $setMap<K extends keyof MapGeometry|'link_connection_radius'>(id:RID,key:K,value:MapState[K]){
    const m=this.$map(id)
    if(m[key]===value)return
    m[key]=value;m.dirty=true
    if(key==='cell_size'||key==='cell_height')m.raster_scale=m.merge_rasterizer_cell_scale
    if(key==='cell_size'||key==='cell_height'||key==='raster_scale'||key==='up')
      for(const region of m.members)region.dirty=true
  }
  map_get_cell_size(id:RID){return this.$map(id).cell_size}
  map_set_cell_size(id:RID,x:number){this.$setMap(id,'cell_size',Math.fround(Math.max(.01,x)))}
  map_get_cell_height(id:RID){return this.$map(id).cell_height}
  map_set_cell_height(id:RID,x:number){this.$setMap(id,'cell_height',Math.fround(Math.max(.01,x)))}
  map_get_merge_rasterizer_cell_scale(id:RID){return this.$map(id).merge_rasterizer_cell_scale}
  map_set_merge_rasterizer_cell_scale(id:RID,x:number){
    const m=this.$map(id)
    if(m.merge_rasterizer_cell_scale===Math.fround(x))return
    m.merge_rasterizer_cell_scale=Math.fround(Math.max(.01,Math.min(.1,x)))
    this.$setMap(id,'raster_scale',m.merge_rasterizer_cell_scale)
  }
  map_get_use_edge_connections(id:RID){return this.$map(id).use_edge_connections}
  map_set_use_edge_connections(id:RID,on:boolean){this.$setMap(id,'use_edge_connections',on)}
  map_get_edge_connection_margin(id:RID){return this.$map(id).edge_connection_margin}
  map_set_edge_connection_margin(id:RID,x:number){this.$setMap(id,'edge_connection_margin',Math.fround(x))}
  map_get_link_connection_radius(id:RID){return this.$map(id).link_connection_radius}
  map_set_link_connection_radius(id:RID,x:number){this.$setMap(id,'link_connection_radius',Math.fround(x))}
  map_get_up(id:RID){return this.$map(id).up}
  map_set_up(id:RID,v:Vector3){
    if(v.equals(zero))throw RangeError('NavigationServer3D requires a nonzero map up vector')
    if(!this.map_get_up(id).equals(v))this.$setMap(id,'up',v)
  }
  map_get_regions(id:RID){return array('Array[RID]',this.$map(id).regions.map(r=>r.rid))}
  map_get_agents(id:RID){
    this.$map(id)
    return array('Array[RID]',(typeof GDMINI_SPATIAL_NAV_AGENT==='undefined'||GDMINI_SPATIAL_NAV_AGENT)?
      this.$agents?.members(id)??[]:[])
  }
  map_get_links(id:RID){
    this.$map(id)
    return array('Array[RID]',(typeof GDMINI_SPATIAL_NAV_LINK==='undefined'||GDMINI_SPATIAL_NAV_LINK)?
      this.$links?.members(id)??[]:[])
  }
  map_get_obstacles(id:RID){this.$map(id);return array('Array[RID]',[])}
  map_get_closest_point(id:RID,p:Vector3){return closest(this.$map(id).polygons,p).point}
  map_get_closest_point_normal(id:RID,p:Vector3){return normalized(closest(this.$map(id).polygons,p).polygon?.normal??zero)}
  map_get_closest_point_owner(id:RID,p:Vector3){return closest(this.$map(id).polygons,p).polygon?.region.rid??empty}
  map_get_closest_point_to_segment(id:RID,a:Vector3,b:Vector3,collision=false){
    return closestToSegment(this.$map(id).polygons,a,b,collision)
  }
  map_get_random_point(id:RID,layers:number,uniform:boolean){
    return randomPoint(this.$map(id).regions,layers,uniform,()=>this.$random.randf())
  }
  map_get_path(id:RID,start:Vector3,target:Vector3,optimize:boolean,layers=1){
    const q=new PathParameters(),result=new PathResult()
    q.map=id;q.start_position=start;q.target_position=target;q.navigation_layers=layers
    q.path_postprocessing=optimize?0:1;q.metadata_flags=0
    this.query_path(q,result)
    return result.path
  }
  query_path(q:PathParameters,result:PathResult,callback?:()=>void){
    const map=this.$map(q.map)
    query(map.polygons,map.up,q,result)
    if(callback&&callableValid(callback))callback()
  }
  simplify_path(path:Vector3[],epsilon:number){
    return array('PackedVector3Array',simplify(path,p=>p,epsilon))
  }
  region_create(){
    const rid=new RID(++nextRid)
    this.$regions.set(rid,{rid,map:empty,pose:new Transform3D(),mesh:null,enter:0,travel:1,owner:0,
      enabled:true,edges:true,layers:1,iteration:0,dirty:true,async:this.$settings.region_use_async_iterations??true})
    return rid
  }
  region_get_iteration_id(id:RID){return this.$regions.get(id)?.iteration??0}
  region_get_use_async_iterations(id:RID){return this.$region(id).async}
  region_set_use_async_iterations(id:RID,on:boolean){this.$region(id).async=on}
  region_get_map(id:RID){return this.$region(id).map}
  region_set_map(id:RID,map:RID){
    const region=this.$region(id)
    if(region.map.equals(map))return
    const next=map.is_valid()?this.$map(map):null
    if(region.map.is_valid()){
      const old=this.$map(region.map)
      old.members.delete(region);old.dirty=true
    }
    region.map=map
    next?.members.add(region)
    this.$mark(region)
  }
  private $setRegion<K extends keyof Cost>(id:RID,key:K,value:State[K]){
    const r=this.$region(id)
    if(r[key]===value)return
    r[key]=value
    this.$mark(r)
  }
  region_get_owner_id(id:RID){return this.$region(id).owner}
  region_set_owner_id(id:RID,owner:number){this.$setRegion(id,'owner',owner)}
  region_get_enabled(id:RID){return this.$region(id).enabled}
  region_set_enabled(id:RID,on:boolean){this.$setRegion(id,'enabled',on)}
  region_get_use_edge_connections(id:RID){return this.$region(id).edges}
  region_set_use_edge_connections(id:RID,on:boolean){this.$setRegion(id,'edges',on)}
  region_get_navigation_layers(id:RID){return this.$region(id).layers}
  region_set_navigation_layers(id:RID,n:number){this.$setRegion(id,'layers',n>>>0)}
  region_get_enter_cost(id:RID){return this.$region(id).enter}
  region_set_enter_cost(id:RID,n:number){this.$setRegion(id,'enter',Math.max(0,Math.fround(n)))}
  region_get_travel_cost(id:RID){return this.$region(id).travel}
  region_set_travel_cost(id:RID,n:number){this.$setRegion(id,'travel',Math.max(0,Math.fround(n)))}
  region_get_transform(id:RID){return this.$region(id).pose}
  region_set_transform(id:RID,pose:Transform3D){
    const r=this.$region(id)
    if(!pose.equals(r.pose)){r.pose=pose;this.$mark(r)}
  }
  region_set_navigation_mesh(id:RID,mesh:NavigationMesh|null){
    const r=this.$region(id)
    r.mesh=mesh;this.$mark(r)
  }
  region_get_bounds(id:RID){return this.$region(id).view?.bounds??new AABB()}
  private $connections(id:RID){
    const r=this.$region(id)
    return r.map.is_valid()?r.view?.connections:undefined
  }
  region_get_connections_count(id:RID){return this.$connections(id)?.length??0}
  region_get_connection_pathway_start(id:RID,index:number){return this.$connections(id)?.[index]?.a??zero}
  region_get_connection_pathway_end(id:RID,index:number){return this.$connections(id)?.[index]?.b??zero}
  region_owns_point(id:RID,p:Vector3){
    const map=this.$region(id).map
    return map.is_valid()&&this.map_get_closest_point_owner(map,p)===id
  }
  region_get_closest_point(id:RID,p:Vector3){return closest(this.$region(id).view?.polygons??[],p).point}
  region_get_closest_point_normal(id:RID,p:Vector3){
    // This API returns the raw face cross product in 4.8. The map API normalizes it.
    return closest(this.$region(id).view?.polygons??[],p).polygon?.normal??zero
  }
  region_get_closest_point_to_segment(id:RID,a:Vector3,b:Vector3,collision=false){
    return closestToSegment(this.$region(id).view?.polygons??[],a,b,collision)
  }
  region_get_random_point(id:RID,_layers:number,uniform:boolean){
    const view=this.$region(id).view
    return view?randomPoint([view],null,uniform,()=>this.$random.randf()):zero
  }
  is_baking_navigation_mesh(){return false}
  region_bake_navigation_mesh(){bakeError()}
  free_rid(id:RID){
    if(typeof GDMINI_SPATIAL_NAV_LINK==='undefined'||GDMINI_SPATIAL_NAV_LINK)this.$links?.free(id)
    const map=this.$maps.get(id)
    if(map){
      for(const r of map.members)r.map=empty
      if(typeof GDMINI_SPATIAL_NAV_AGENT==='undefined'||GDMINI_SPATIAL_NAV_AGENT)this.$agents?.removeMap(id)
      this.$maps.delete(id)
    }else if(this.$regions.has(id)){
      this.region_set_map(id,empty)
      this.$regions.delete(id)
    }
  }
}

class NavigationRegion3D extends Node3D {
  readonly navigation_mesh_changed=new Signal(this)
  readonly bake_finished=new Signal(this)
  private $server:NavigationServer3D
  private $id:RID
  private $override=empty
  private $mesh:NavigationMesh|null=null
  private $bounds=new AABB()
  constructor(world:World){
    super(world,'NavigationRegion3D')
    const server=this.$server=world.navigation!,id=this.$id=server.region_create()
    server.region_set_owner_id(id,world.globals.$ids.remember(this))
    let previous:Transform3D|undefined
    const refresh=()=>{
      const pose=this.global_transform
      if(!previous?.equals(pose)){server.region_set_transform(id,pose);previous=pose}
    }
    this.tree_entered.connect(()=>{
      server.region_set_map(id,this.get_navigation_map())
      previous=undefined;refresh()
      server.$sources.add(refresh)
    })
    this.tree_exiting.connect(()=>{server.$sources.delete(refresh);server.region_set_map(id,empty)})
    watchDispose(this,()=>{this.$mesh?.changed.disconnect(this.$changed);server.free_rid(id)})
  }
  private $changed=()=>{
    const pose=this.is_inside_tree()?this.global_transform:this.transform
    this.$bounds=bounds(this.$mesh?.$points.map(p=>pose.transform(p))??[])
    this.$server.region_set_navigation_mesh(this.$id,this.$mesh)
    this.navigation_mesh_changed.emit()
  }
  get_rid(){return this.$id}
  get_region_rid(){return this.$id}
  get_bounds(){return this.$bounds}
  is_baking(){return false}
  bake_navigation_mesh(){bakeError()}
  get navigation_mesh(){return this.$mesh}
  set navigation_mesh(mesh:NavigationMesh|null){
    this.$mesh?.changed.disconnect(this.$changed)
    this.$mesh=mesh
    mesh?.changed.connect(this.$changed)
    this.$changed()
  }
  get_navigation_map():RID{
    return this.$override.is_valid()?this.$override:this.get_world_3d()?.navigation_map??empty
  }
  set_navigation_map(map:RID){
    if(this.$override.equals(map))return
    this.$override=map;this.$server.region_set_map(this.$id,map)
  }
  get navigation_layers(){return this.$server.region_get_navigation_layers(this.$id)}
  set navigation_layers(n:number){this.$server.region_set_navigation_layers(this.$id,n)}
  set_navigation_layer_value(layer:number,on:boolean){
    if(layer<1||layer>32)return
    const bit=1<<(layer-1)
    this.navigation_layers=on?this.navigation_layers|bit:this.navigation_layers&~bit
  }
  get_navigation_layer_value(layer:number){
    return layer>=1&&layer<=32&&!!(this.navigation_layers&(1<<(layer-1)))
  }
  get enabled(){return this.$server.region_get_enabled(this.$id)}
  set enabled(on:boolean){this.$server.region_set_enabled(this.$id,on)}
  get use_edge_connections(){return this.$server.region_get_use_edge_connections(this.$id)}
  set use_edge_connections(on:boolean){this.$server.region_set_use_edge_connections(this.$id,on)}
  get enter_cost(){return this.$server.region_get_enter_cost(this.$id)}
  set enter_cost(n:number){if(n>=0)this.$server.region_set_enter_cost(this.$id,n)}
  get travel_cost(){return this.$server.region_get_travel_cost(this.$id)}
  set travel_cost(n:number){if(n>=0)this.$server.region_set_travel_cost(this.$id,n)}
}

let ready=false
export function makeNavigation(world:World,type:string){
  if(!type.startsWith('Navigation'))return
  if(!ready){
    ready=true
    registerQueries()
    accessors(NavigationRegion3D,'navigation_mesh enabled:is_enabled use_edge_connections navigation_layers enter_cost travel_cost')
  }
  switch(type){
    case 'NavigationLink3D':
      if(typeof GDMINI_SPATIAL_NAV_LINK==='undefined'||GDMINI_SPATIAL_NAV_LINK)return new NavigationLink3D(world)
      break
    case 'NavigationAgent3D':
      if(typeof GDMINI_SPATIAL_NAV_AGENT==='undefined'||GDMINI_SPATIAL_NAV_AGENT)
        return world.navigation!.$agents!.create(new RID(++nextRid))
      break
    case 'NavigationRegion3D':return new NavigationRegion3D(world)
    case 'NavigationPathQueryParameters3D':return new PathParameters()
    case 'NavigationPathQueryResult3D':return new PathResult()
  }
}

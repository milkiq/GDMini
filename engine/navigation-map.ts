// Map commands are per-game. A synchronization publishes one immutable
// geometry snapshot for pathfinding, closest-point queries and agents.
import {Vector2,Rect2,markPacked} from './value.js'
import {issueRID,objectRID,ridOwner} from './variants.js'
import {Signal} from './object.js'
import {physicsSystems,type PhysicsSystem,SceneTree} from './tree.js'
import {Transform2D,transformPoint} from './affine.js'
import type {Affine} from './ports.js'
import {buildMap,closest,closestOwner,queryPath,type NavigationCells,type RegionGeometry} from './navigation-query.js'
declare const GDMINI_NAVIGATION_LINK:boolean
declare const GDMINI_NAVIGATION_LINK_RADIUS:number

export type Handle=object|null
export type Mesh={vertices:[number,number][];faces:number[][]}
export type MapDefaults={raster:number;margin:number;connect:boolean;cell?:number;scale?:number}
export type Actor={
  rid:object
  map:NavMap|null
  attach:(map:NavMap|null)=>void
}
type Link={
  rid:object
  server?:NavRuntime
  setMap:(map:NavMap|null)=>void
  sync:(poll:boolean)=>boolean
  connect:(cells:NavigationCells,radius:number)=>void
}
type RegionOptions={
  enabled:boolean;connect:boolean;layers:number;enterCost:number;travelCost:number;ownerId:number
  transform:Affine
}
const maps=/* @__PURE__ */ new WeakMap<object,NavMap>(),regions=/* @__PURE__ */ new WeakMap<object,NavRegion>()
const runtimes=/* @__PURE__ */ new WeakMap<SceneTree,NavRuntime>()
let standalone:NavRuntime|undefined
const next=(n:number)=>n===0xffffffff?1:n+1

export function runtime(tree?:SceneTree){
  if(!tree)return standalone??=new NavRuntime()
  let server=runtimes.get(tree)
  if(!server){
    server=new NavRuntime(tree)
    runtimes.set(tree,server)
    server.world=new NavMap(server,objectRID(tree),true)
    tree[physicsSystems].add(server)
  }
  return server
}
export function resolveMap(rid:Handle){
  const owner=ridOwner(rid)
  const map=rid&&(maps.get(rid)??(owner instanceof SceneTree?runtime(owner).world:null))
  if(!map)throw TypeError('Invalid navigation map RID')
  return map
}
export function nodeMap(tree:SceneTree,override:Handle){
  const server=runtime(tree)
  if(!override)return server.world!
  const map=resolveMap(override)
  if(!map.server.tree){
    map.server.flush()
    map.server.maps.delete(map)
    map.server=server
    server.maps.add(map)
    for(const r of map.regions)r.server=server
    if(typeof GDMINI_NAVIGATION_LINK==='undefined'||GDMINI_NAVIGATION_LINK)
      map.links?.forEach(link=>link.server=server)
  }
  if(map.server!==server)throw Error('Custom navigation maps cannot cross SceneTrees')
  return map
}
export function resolveRegion(rid:Handle){
  const region=rid&&regions.get(rid)
  if(!region)throw TypeError('Invalid navigation region RID')
  return region
}
export function bounds(points:Vector2[]){
  if(!points.length)return new Rect2()
  let x=Infinity,y=Infinity,right=-Infinity,bottom=-Infinity
  for(const p of points){
    x=Math.min(x,p.x);y=Math.min(y,p.y);right=Math.max(right,p.x);bottom=Math.max(bottom,p.y)
  }
  return new Rect2(new Vector2(x,y),new Vector2(right-x,bottom-y))
}
export function cost(value:number){
  if(!Number.isFinite(value)||value<0)throw RangeError('Expected a nonnegative navigation cost')
  return Math.fround(value)
}

export class NavRuntime implements PhysicsSystem {
  readonly whilePaused=true
  readonly maps=new Set<NavMap>()
  readonly changed:Signal<[object]>
  world?:NavMap
  #commands:(()=>void)[]=[]
  constructor(readonly tree?:SceneTree){this.changed=new Signal(tree)}
  queue(command:()=>void){this.#commands.push(command)}
  flush(){
    const batch=this.#commands
    if(!batch.length)return
    this.#commands=[]
    for(const command of batch)command()
  }
  flushQueries(){}
  step(){
    this.flush()
    for(const map of this.maps){
      if(!map.active)continue
      map.sync(true)
      if(map.agents.size)map.avoidance?.(map,this.tree!.physicsDelta)
    }
  }
}

export class NavRegion {
  map:NavMap|null=null
  iteration=0
  options:RegionOptions={enabled:true,connect:true,layers:1,enterCost:0,travelCost:1,ownerId:0,transform:Transform2D.IDENTITY.affine}
  geometry?:RegionGeometry
  source?:(()=>Mesh)
  defaults?:MapDefaults
  cells:NavigationCells=[]
  rect=new Rect2()
  dirty=true
  readTransform?:()=>Affine
  #observed?:Affine
  constructor(readonly rid=issueRID(),public server?:NavRuntime){regions.set(rid,this)}
  setMap(map:NavMap|null){
    if(this.map===map)return
    if(this.map){
      const list=this.map.regions,index=list.indexOf(this)
      list[index]=list[list.length-1];list.pop()
      this.map.dirty=true
    }
    this.map=map
    if(map){
      this.server=map.server
      map.regions.push(this)
      this.dirty=true
    }
  }
  // Detached scene nodes keep their own state until they enter a tree.
  queue(fn:()=>void){
    if(this.server)this.server.queue(fn)
    else fn()
  }
  set<K extends keyof RegionOptions>(field:K,value:RegionOptions[K]){
    this.queue(()=>{
      if(this.options[field]===value)return
      if(field==='transform'&&this.options.transform.every((n,i)=>n===(value as Affine)[i]))return
      this.options[field]=value
      this.dirty=true
    })
  }
  observe(force=false){
    const transform=this.readTransform?.()
    if(!transform||!force&&transform.every((v,i)=>v===this.#observed?.[i]))return
    this.#observed=transform
    if(transform.every((v,i)=>v===this.options.transform[i]))return
    this.options.transform=transform
    this.dirty=true
  }
  dispose(){
    this.setMap(null)
    regions.delete(this.rid)
  }
  sync(map:NavMap){
    const mesh=this.source?.(),o=this.options
    const vertices=mesh?.vertices.map(([x,y])=>transformPoint(o.transform,new Vector2(x,y)))??[]
    const faces=mesh?.faces.slice()??[]
    let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity
    for(const face of faces){
      if(face.length<3)throw RangeError('A navigation face needs at least three vertices')
      for(const index of face){
        const point=vertices[index]
        if(!point)throw RangeError('Navigation polygon vertex index')
        left=Math.min(left,point.x);right=Math.max(right,point.x)
        top=Math.min(top,point.y);bottom=Math.max(bottom,point.y)
      }
    }
    this.rect=faces.length?new Rect2(new Vector2(left,top),new Vector2(right-left,bottom-top)):new Rect2()
    const owner=ridOwner(this.rid)
    this.geometry={vertices,faces,rid:this.rid,ownerId:o.ownerId,enterCost:o.enterCost,travelCost:o.travelCost,
      owner:owner&&o.ownerId===(owner as {get_instance_id?():number}).get_instance_id?.()?owner:
        map.server.tree?.services.instances?.get(o.ownerId)??null,
      layers:o.enabled?o.layers:0,raster:map.raster,margin:map.margin,connect:o.connect}
    this.dirty=false
    this.iteration=next(this.iteration)
  }
}

export class NavMap {
  readonly regions:NavRegion[]=[]
  readonly agents=new Map<object,Actor>()
  readonly obstacles=new Map<object,Actor>()
  declare links?:Set<Link>
  declare linkRadius:number
  avoidance?:(map:NavMap,delta:number)=>void
  cells:NavigationCells=[]
  iteration=0
  dirty=true
  cell=1
  scale=Math.fround(.1)
  raster=1
  margin=1
  connect=true
  #configured=false
  constructor(public server:NavRuntime,readonly rid=issueRID(),public active=false){
    if(typeof GDMINI_NAVIGATION_LINK==='undefined'||GDMINI_NAVIGATION_LINK)
      this.linkRadius=active&&typeof GDMINI_NAVIGATION_LINK_RADIUS!=='undefined'?Math.fround(GDMINI_NAVIGATION_LINK_RADIUS):4
    maps.set(rid,this)
    server.maps.add(this)
  }
  configure(defaults:MapDefaults){
    if(this.#configured||this!==this.server.world)return
    this.#configured=true
    this.cell=defaults.cell??1;this.scale=defaults.scale??this.scale
    this.raster=defaults.raster;this.margin=defaults.margin;this.connect=defaults.connect
    this.dirty=true
  }
  set<K extends 'cell'|'scale'|'margin'|'connect'|'linkRadius'>(key:K,value:NavMap[K]){
    this.server.queue(()=>{
      if(key!=='linkRadius')this.#configured=true
      if(this[key]===value)return
      const options:NavMap=this
      options[key]=value
      if(key==='cell'||key==='scale'){
        this.raster=Math.fround(this.cell*this.scale)
        for(const r of this.regions)r.dirty=true
      }
      this.dirty=true
    })
  }
  sync(poll=false){
    if(!this.#configured&&this===this.server.world){
      const defaults=this.regions.find(region=>region.defaults)?.defaults
      if(defaults)this.configure(defaults)
    }
    for(const region of this.regions){
      if(poll)region.observe()
      if(!region.dirty)continue
      region.sync(this)
      this.dirty=true
    }
    if(typeof GDMINI_NAVIGATION_LINK==='undefined'||GDMINI_NAVIGATION_LINK)
      this.links?.forEach(link=>{if(link.sync(poll))this.dirty=true})
    if(!this.dirty)return
    const parts:RegionGeometry[]=[]
    const byId=new Map<object,NavRegion>()
    for(const r of this.regions){
      const part=r.geometry!
      parts.push({...part,margin:this.margin,connect:this.connect&&part.connect,connections:[]})
      r.cells=[]
      byId.set(r.rid,r)
    }
    this.cells=buildMap(parts)
    if(typeof GDMINI_NAVIGATION_LINK==='undefined'||GDMINI_NAVIGATION_LINK)
      this.links?.forEach(link=>link.connect(this.cells,this.linkRadius))
    for(const cell of this.cells)byId.get(cell.region.rid!)!.cells.push(cell)
    this.iteration=next(this.iteration)
    this.dirty=false
    this.server.changed.emit(this.rid)
  }
  dispose(){
    if(this.server.world===this)throw Error('Cannot free the SceneTree navigation map')
    while(this.regions.length)this.regions[this.regions.length-1].setMap(null)
    if(typeof GDMINI_NAVIGATION_LINK==='undefined'||GDMINI_NAVIGATION_LINK)
      this.links?.forEach(link=>link.setMap(null))
    for(const o of this.obstacles.values())o.attach(null)
    for(const a of this.agents.values())a.attach(null)
    this.server.maps.delete(this)
    maps.delete(this.rid)
  }
}

function connections(id:Handle){
  const r=resolveRegion(id)
  return r.map?r.cells[0]?.region.connections??[]:[]
}
export class MapServer {
  protected constructor(){}
  static get scope():NavRuntime{return runtime()}
  static get map_changed(){return this.scope.changed}
  static get_maps(){return Array.from(this.scope.maps,m=>m.rid)}
  static map_create(){return new NavMap(this.scope).rid}
  static map_set_active(id:Handle,enabled:boolean){
    const map=resolveMap(id)
    map.server.queue(()=>map.active=enabled)
  }
  static map_is_active(id:Handle){return resolveMap(id).active}
  static map_set_cell_size(id:Handle,size:number){resolveMap(id).set('cell',Math.fround(Math.max(.01,size)))}
  static map_get_cell_size(id:Handle){return resolveMap(id).cell}
  static map_set_merge_rasterizer_cell_scale(id:Handle,v:number){
    resolveMap(id).set('scale',Math.fround(Math.max(.01,Math.min(.1,v))))
  }
  static map_get_merge_rasterizer_cell_scale(id:Handle){return resolveMap(id).scale}
  static map_set_use_edge_connections(id:Handle,v:boolean){resolveMap(id).set('connect',v)}
  static map_get_use_edge_connections(id:Handle){return resolveMap(id).connect}
  static map_set_edge_connection_margin(id:Handle,v:number){resolveMap(id).set('margin',Math.fround(v))}
  static map_get_edge_connection_margin(id:Handle){return resolveMap(id).margin}
  static map_force_update(id:Handle){
    const map=resolveMap(id)
    map.server.flush()
    if(maps.has(map.rid))map.sync()
  }
  static map_get_iteration_id(id:Handle){return resolveMap(id).iteration}
  static map_get_closest_point(id:Handle,p:Vector2){return closest(resolveMap(id).cells,p)}
  static map_get_closest_point_owner(id:Handle,p:Vector2){return closestOwner(resolveMap(id).cells,p)}
  static map_get_regions(id:Handle){return resolveMap(id).regions.map(r=>r.rid)}
  static map_get_agents(id:Handle){return Array.from(resolveMap(id).agents.keys())}
  static map_get_obstacles(id:Handle){return Array.from(resolveMap(id).obstacles.keys())}
  static map_get_path(id:Handle,origin:Vector2,destination:Vector2,optimize:boolean,layers=1){
    return markPacked(queryPath(resolveMap(id).cells,origin,destination,optimize,layers),35)
  }
  static region_create(){return new NavRegion(issueRID(),this.scope).rid}
  static region_get_iteration_id(id:Handle){return resolveRegion(id).iteration}
  static region_set_map(id:Handle,dest:Handle){
    const r=resolveRegion(id),map=dest?resolveMap(dest):null
    if(map&&r.server!==map.server){
      if(r.server?.tree)throw Error('Navigation region belongs to another SceneTree')
      r.server?.flush()
      r.server=map.server
    }
    r.queue(()=>r.setMap(map))
  }
  static region_get_map(id:Handle){return resolveRegion(id).map?.rid??null}
  static region_set_transform(id:Handle,t:Transform2D){resolveRegion(id).set('transform',t.affine)}
  static region_get_transform(id:Handle){return Transform2D.fromAffine(resolveRegion(id).options.transform)}
  static region_set_enabled(id:Handle,v:boolean){resolveRegion(id).set('enabled',v)}
  static region_get_enabled(id:Handle){return resolveRegion(id).options.enabled}
  static region_set_use_edge_connections(id:Handle,v:boolean){resolveRegion(id).set('connect',v)}
  static region_get_use_edge_connections(id:Handle){return resolveRegion(id).options.connect}
  static region_set_enter_cost(id:Handle,v:number){resolveRegion(id).set('enterCost',cost(v))}
  static region_get_enter_cost(id:Handle){return resolveRegion(id).options.enterCost}
  static region_set_travel_cost(id:Handle,v:number){resolveRegion(id).set('travelCost',cost(v))}
  static region_get_travel_cost(id:Handle){return resolveRegion(id).options.travelCost}
  static region_set_navigation_layers(id:Handle,v:number){resolveRegion(id).set('layers',v>>>0)}
  static region_get_navigation_layers(id:Handle){return resolveRegion(id).options.layers}
  static region_set_owner_id(id:Handle,v:number){resolveRegion(id).set('ownerId',v)}
  static region_get_owner_id(id:Handle){return resolveRegion(id).options.ownerId}
  static region_get_bounds(id:Handle){return resolveRegion(id).rect}
  static region_get_closest_point(id:Handle,p:Vector2){return closest(resolveRegion(id).cells,p)}
  static region_owns_point(id:Handle,p:Vector2){
    const map=resolveRegion(id).map
    return !!map&&closestOwner(map.cells,p)===id
  }
  static region_get_connections_count(id:Handle){return connections(id).length}
  static region_get_connection_pathway_start(id:Handle,index:number){return connections(id)[index]?.[0]??new Vector2()}
  static region_get_connection_pathway_end(id:Handle,index:number){return connections(id)[index]?.[1]??new Vector2()}
  static free_rid(id:Handle){
    if(!id)throw TypeError('Invalid navigation RID')
    const map=maps.get(id)
    if(map){map.server.queue(()=>map.dispose());return}
    const region=resolveRegion(id)
    if(ridOwner(id))throw Error('Cannot free a node-owned navigation RID')
    region.queue(()=>region.dispose())
  }
}

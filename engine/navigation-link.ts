import {Vector2} from './value.js'
import {issueRID,ridOwner} from './variants.js'
import type {GDObject} from './object.js'
import {MapServer,cost,resolveMap,type NavRuntime,type NavMap,type Handle} from './navigation-map.js'
import {project,type NavigationCells,type RegionGeometry} from './navigation-query.js'

const links=/* @__PURE__ */new WeakMap<object,NavLink>()
const zero=/* @__PURE__ */new Vector2()
type LinkOptions={
  start:Vector2;end:Vector2;layers:number;enabled:boolean;both:boolean;enterCost:number;travelCost:number;ownerId:number
}
function resolve(id:Handle){
  const entry=id&&links.get(id)
  if(!entry)throw TypeError('Invalid navigation link RID')
  return entry
}

export class NavLink {
  map:NavMap|null=null
  iteration=0
  dirty=true
  observe?:()=>void
  readonly options:LinkOptions={start:zero,end:zero,layers:1,enabled:true,both:true,enterCost:0,travelCost:1,ownerId:0}
  constructor(readonly rid:object,public server?:NavRuntime){links.set(rid,this)}
  queue(fn:()=>void){
    if(this.server)this.server.queue(fn)
    else fn()
  }
  assign(map:NavMap|null){
    if(map&&this.server!==map.server){
      if(this.server?.tree)throw Error('Navigation link belongs to another SceneTree')
      this.server?.flush()
      this.server=map.server
    }
    this.queue(()=>this.setMap(map))
  }
  setMap(map:NavMap|null){
    if(this.map===map)return
    if(this.map){
      this.map.links?.delete(this)
      this.map.dirty=true
    }
    this.map=map
    if(map){
      const list=map.links??=new Set()
      list.add(this)
      this.dirty=true
    }
  }
  set<K extends keyof LinkOptions>(key:K,value:LinkOptions[K]){
    const old=this.options[key]
    if(value===old||value instanceof Vector2&&old instanceof Vector2&&value.equals(old))return
    this.options[key]=value
    this.dirty=true
  }
  submit<K extends keyof LinkOptions>(key:K,value:LinkOptions[K]){
    this.queue(()=>this.set(key,value))
  }
  sync(poll:boolean){
    if(poll)this.observe?.()
    if(!this.dirty)return false
    this.dirty=false
    this.iteration=this.iteration%0xffffffff+1
    return true
  }
  dispose(){
    this.setMap(null)
    links.delete(this.rid)
  }
  connect(cells:NavigationCells,radius:number){
    const o=this.options
    if(!o.enabled||radius<=0)return
    const start=project(cells,o.start,0xffffffff),end=project(cells,o.end,0xffffffff)
    if(!start||!end||start.distance>=radius||end.distance>=radius)return
    const a=start.point,b=end.point
    // Only the two point portals join the corridor graph. The bridge itself
    // stays outside the index of surfaces used by closest-point queries.
    const region:RegionGeometry={link:true,rid:this.rid,ownerId:o.ownerId,layers:o.layers,
      enterCost:o.enterCost,travelCost:o.travelCost,vertices:[],faces:[],raster:1,margin:0,connect:false}
    const owner=ridOwner(this.rid)
    if(!owner||o.ownerId!==(owner as GDObject).get_instance_id?.())
      region.owner=this.server?.tree?.services.instances?.get(o.ownerId)??null
    type Cell=NavigationCells[number]
    const bridge:Cell={region,points:[],links:[],minX:Math.min(a.x,b.x),minY:Math.min(a.y,b.y),
      maxX:Math.max(a.x,b.x),maxY:Math.max(a.y,b.y)}
    const join=(from:Cell,cell:Cell,p:Vector2)=>from.links.push({cell,a:p,b:p,midpoint:p})
    join(start.cell,bridge,a)
    join(bridge,end.cell,b)
    if(o.both){
      join(end.cell,bridge,b)
      join(bridge,start.cell,a)
    }
  }
}

export class LinkServer extends MapServer {
  static override free_rid(id:Handle){
    const link=id&&links.get(id)
    if(!link)return super.free_rid(id)
    if(ridOwner(id))throw Error('Cannot free a node-owned navigation RID')
    link.queue(()=>link.dispose())
  }
  static map_get_links(id:Handle){return Array.from(resolveMap(id).links??[],link=>link.rid)}
  static map_get_link_connection_radius(id:Handle){return resolveMap(id).linkRadius}
  static map_set_link_connection_radius(id:Handle,v:number){resolveMap(id).set('linkRadius',Math.fround(v))}
  static link_create(){return new NavLink(issueRID(),this.scope).rid}
  static link_get_iteration_id(id:Handle){return resolve(id).iteration}
  static link_set_map(id:Handle,map:Handle){resolve(id).assign(map?resolveMap(map):null)}
  static link_get_map(id:Handle){return resolve(id).map?.rid??null}
  static link_set_enabled(id:Handle,v:boolean){resolve(id).submit('enabled',v)}
  static link_get_enabled(id:Handle){return resolve(id).options.enabled}
  static link_set_bidirectional(id:Handle,v:boolean){resolve(id).submit('both',v)}
  static link_is_bidirectional(id:Handle){return resolve(id).options.both}
  static link_set_navigation_layers(id:Handle,v:number){resolve(id).submit('layers',v>>>0)}
  static link_get_navigation_layers(id:Handle){return resolve(id).options.layers}
  static link_set_start_position(id:Handle,v:Vector2){resolve(id).submit('start',v)}
  static link_get_start_position(id:Handle){return resolve(id).options.start}
  static link_set_end_position(id:Handle,v:Vector2){resolve(id).submit('end',v)}
  static link_get_end_position(id:Handle){return resolve(id).options.end}
  static link_set_owner_id(id:Handle,v:number){resolve(id).submit('ownerId',v)}
  static link_get_owner_id(id:Handle){return resolve(id).options.ownerId}
  static link_set_enter_cost(id:Handle,v:number){resolve(id).submit('enterCost',cost(v))}
  static link_get_enter_cost(id:Handle){return resolve(id).options.enterCost}
  static link_set_travel_cost(id:Handle,v:number){resolve(id).submit('travelCost',cost(v))}
  static link_get_travel_cost(id:Handle){return resolve(id).options.travelCost}
}

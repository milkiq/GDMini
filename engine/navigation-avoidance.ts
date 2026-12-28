import {Vector2,markPacked} from './value.js'
import {issueRID,objectRID,ridOwner} from './variants.js'
import {Node2D} from './canvas.js'
import {watchDispose} from './object.js'
import {entered,leaving,internalActive,internalStep} from './tree.js'
import {MapServer,nodeMap,resolveMap,type NavRuntime,type NavMap,type Handle} from './navigation-map.js'
import {LinkServer} from './navigation-link.js'
import {safeVelocity,type MovingDisc} from './navigation-velocity.js'
declare const GDMINI_NAVIGATION_LINK:boolean

const agents=/* @__PURE__ */ new WeakMap<object,AvoidanceBody>()
const obstacles=/* @__PURE__ */ new WeakMap<object,AvoidanceBody>()
export function avoidanceBit(index:number){
  if(!Number.isInteger(index)||index<1||index>32)throw RangeError('Avoidance layer 1..32')
  return 1<<(index-1)
}
export function nonnegative(n:number){
  if(!Number.isFinite(n)||n<0)throw RangeError('Expected a nonnegative avoidance setting')
  return Math.fround(n)
}
export function priority(n:number){
  if(n>1)throw RangeError('Expected avoidance priority in [0, 1]')
  return nonnegative(n)
}
export class AvoidanceBody implements MovingDisc {
  readonly agent:object
  map:NavMap|null=null
  paused=false
  enabled=false
  layers=1
  mask=1
  priority=1
  speed=100
  radius=10
  distance=500
  neighbors=10
  horizon=1
  walls=0
  current=new Vector2()
  preferred=new Vector2()
  reported=new Vector2()
  position=new Vector2()
  submittedPosition=new Vector2()
  vertices:Vector2[]=[]
  callback?:((v:Vector2)=>void)|null
  canProcess?:()=>boolean
  #iteration=0
  constructor(readonly rid=issueRID(),readonly obstacle=false,public server?:NavRuntime){
    this.agent=obstacle?issueRID():rid
    agents.set(this.agent,this)
    if(obstacle){
      obstacles.set(rid,this)
      this.mask=this.radius=this.distance=this.neighbors=this.horizon=0
    }
  }
  setPosition(p:Vector2){this.position=this.submittedPosition=p}
  attach(map:NavMap|null){
    if(this.map===map)return
    this.map?.agents.delete(this.agent)
    if(this.obstacle)this.map?.obstacles.delete(this.rid)
    this.map=map
    if(!map)return
    this.server=map.server
    map.agents.set(this.agent,this)
    if(this.obstacle)map.obstacles.set(this.rid,this)
    map.avoidance=stepAvoidance
  }
  assign(rid:Handle){
    const map=rid?resolveMap(rid):null
    if(map&&this.server!==map.server){
      if(this.server?.tree)throw Error('Avoidance object belongs to another SceneTree')
      this.server?.flush()
      this.server=map.server
    }
    this.queue(()=>this.attach(map))
  }
  queue(fn:()=>void){
    if(this.server)this.server.queue(fn)
    else fn()
  }
  changed(){
    if(!this.map)return false
    const previous=this.#iteration
    this.#iteration=this.map.iteration
    return previous!==this.#iteration
  }
  dispose(){
    this.attach(null)
    agents.delete(this.agent)
    obstacles.delete(this.rid)
    this.callback=null
  }
}

function stepAvoidance(map:NavMap,delta:number){
  const active:AvoidanceBody[]=[]
  for(const actor of map.agents.values()){
    const body=actor as AvoidanceBody
    if(body.enabled&&!body.paused&&(!body.canProcess||body.canProcess()))active.push(body)
  }
  // As with the single-threaded native simulation all results are ready
  // before any callbacks can move actors or free another agent.
  for(const body of active){
    body.reported=body.current=safeVelocity(body,active,delta)
    body.position=body.position.plus(body.current.times(delta))
  }
  for(const body of active)if(body.enabled&&body.map===map)body.callback?.(body.current)
}
function agent(rid:Handle){
  const a=rid&&agents.get(rid)
  if(!a)throw TypeError('Invalid navigation agent RID')
  return a
}
function obstacle(rid:Handle){
  const b=rid&&obstacles.get(rid)
  if(!b)throw TypeError('Invalid navigation obstacle RID')
  return b
}
function set<K extends keyof AvoidanceBody>(a:AvoidanceBody,key:K,value:AvoidanceBody[K]){
  a.queue(()=>a[key]=value)
}
const AvoidanceBase=(typeof GDMINI_NAVIGATION_LINK==='undefined'||GDMINI_NAVIGATION_LINK?
  LinkServer:MapServer) as typeof LinkServer
export class AvoidanceServer extends AvoidanceBase {
  static override free_rid(id:Handle){
    const body=id&&(agents.get(id)??obstacles.get(id))
    if(!body)return super.free_rid(id)
    if(ridOwner(id)||body.rid!==id)throw Error('Cannot free a node-owned navigation RID')
    body.queue(()=>body.dispose())
  }
  static agent_create(){return new AvoidanceBody(issueRID(),false,this.scope).rid}
  static agent_set_map(id:Handle,map:Handle){agent(id).assign(map)}
  static agent_get_map(id:Handle){return agent(id).map?.rid??null}
  static agent_set_paused(id:Handle,value:boolean){set(agent(id),'paused',value)}
  static agent_get_paused(id:Handle){return agent(id).paused}
  static agent_set_avoidance_enabled(id:Handle,value:boolean){set(agent(id),'enabled',value)}
  static agent_get_avoidance_enabled(id:Handle){return agent(id).enabled}
  static agent_set_neighbor_distance(id:Handle,v:number){set(agent(id),'distance',nonnegative(v))}
  static agent_get_neighbor_distance(id:Handle){return agent(id).distance}
  static agent_set_max_neighbors(id:Handle,v:number){set(agent(id),'neighbors',nonnegative(v))}
  static agent_get_max_neighbors(id:Handle){return agent(id).neighbors}
  static agent_set_max_speed(id:Handle,v:number){set(agent(id),'speed',nonnegative(v))}
  static agent_get_max_speed(id:Handle){return agent(id).speed}
  static agent_set_radius(id:Handle,v:number){set(agent(id),'radius',nonnegative(v))}
  static agent_get_radius(id:Handle){return agent(id).radius}
  static agent_set_time_horizon_agents(id:Handle,v:number){set(agent(id),'horizon',nonnegative(v))}
  static agent_get_time_horizon_agents(id:Handle){return agent(id).horizon}
  static agent_set_time_horizon_obstacles(id:Handle,v:number){set(agent(id),'walls',nonnegative(v))}
  static agent_get_time_horizon_obstacles(id:Handle){return agent(id).walls}
  static agent_set_avoidance_priority(id:Handle,v:number){set(agent(id),'priority',priority(v))}
  static agent_get_avoidance_priority(id:Handle){return agent(id).priority}
  static agent_set_avoidance_layers(id:Handle,v:number){set(agent(id),'layers',v>>>0)}
  static agent_get_avoidance_layers(id:Handle){return agent(id).layers}
  static agent_set_avoidance_mask(id:Handle,v:number){set(agent(id),'mask',v>>>0)}
  static agent_get_avoidance_mask(id:Handle){return agent(id).mask}
  static agent_set_avoidance_callback(id:Handle,fn:((v:Vector2)=>void)|null){set(agent(id),'callback',fn)}
  static agent_has_avoidance_callback(id:Handle){return !!agent(id).callback}
  static agent_set_position(id:Handle,p:Vector2){const a=agent(id);a.queue(()=>a.setPosition(p))}
  static agent_get_position(id:Handle){return agent(id).submittedPosition}
  static agent_set_velocity(id:Handle,v:Vector2){
    const a=agent(id)
    a.queue(()=>a.preferred=a.reported=v)
  }
  static agent_set_velocity_forced(id:Handle,v:Vector2){set(agent(id),'current',v)}
  static agent_get_velocity(id:Handle){return agent(id).reported}
  static agent_is_map_changed(id:Handle){return agent(id).changed()}
  static obstacle_create(){return new AvoidanceBody(issueRID(),true,this.scope).rid}
  static obstacle_set_map(id:Handle,map:Handle){obstacle(id).assign(map)}
  static obstacle_get_map(id:Handle){return obstacle(id).map?.rid??null}
  static obstacle_set_paused(id:Handle,value:boolean){set(obstacle(id),'paused',value)}
  static obstacle_get_paused(id:Handle){return obstacle(id).paused}
  static obstacle_set_avoidance_enabled(id:Handle,value:boolean){set(obstacle(id),'enabled',value)}
  static obstacle_get_avoidance_enabled(id:Handle){return obstacle(id).enabled}
  static obstacle_set_avoidance_layers(id:Handle,v:number){set(obstacle(id),'layers',v>>>0)}
  static obstacle_get_avoidance_layers(id:Handle){return obstacle(id).layers}
  static obstacle_set_radius(id:Handle,v:number){set(obstacle(id),'radius',nonnegative(v))}
  static obstacle_get_radius(id:Handle){return obstacle(id).radius}
  static obstacle_set_position(id:Handle,p:Vector2){const b=obstacle(id);b.queue(()=>b.setPosition(p))}
  static obstacle_get_position(id:Handle){return obstacle(id).submittedPosition}
  static obstacle_set_velocity(id:Handle,v:Vector2){set(obstacle(id),'preferred',v)}
  static obstacle_get_velocity(id:Handle){return obstacle(id).preferred}
  static obstacle_set_vertices(id:Handle,v:Vector2[]){set(obstacle(id),'vertices',v.slice())}
  static obstacle_get_vertices(id:Handle){return markPacked(obstacle(id).vertices.slice(),35)}
}

export class NavigationObstacle2D extends Node2D {
  readonly #body=new AvoidanceBody(objectRID(this),true)
  #override:Handle=null
  #radius=0
  #vertices:Vector2[]=[]
  constructor(){
    super()
    this.#body.enabled=true
    this.#body.canProcess=()=>this.is_inside_tree()&&this.can_process()
    watchDispose(this,()=>this.#body.queue(()=>this.#body.dispose()))
  }
  override [entered](){
    super[entered]()
    this.#body.assign(nodeMap(this.get_tree(),this.#override).rid)
    this.#sync()
  }
  override [leaving](){this.#body.assign(null);super[leaving]()}
  override [internalActive](physics:boolean){return physics}
  override [internalStep](){this.#sync()}
  #sync(){
    const [a,b,c,d,x,y]=this.globalMatrix()
    this.#body.setPosition(new Vector2(x,y))
    this.#body.radius=Math.fround(this.#radius*Math.max(.001,Math.hypot(a,b),Math.hypot(c,d)))
    this.#body.vertices=this.#vertices.map(p=>new Vector2(a*p.x+c*p.y,b*p.x+d*p.y))
  }
  get_rid(){return this.#body.rid}
  get_navigation_map(){return this.#override??(this.is_inside_tree()?objectRID(this.get_tree()):null)}
  set_navigation_map(map:Handle){
    if(this.#override===map)return
    this.#body.assign(map?(this.is_inside_tree()?nodeMap(this.get_tree(),map):resolveMap(map)).rid:null)
    this.#override=map
  }
  get avoidance_enabled(){return this.#body.enabled}
  set avoidance_enabled(value:boolean){this.#body.enabled=value}
  set_avoidance_enabled(value:boolean){this.avoidance_enabled=value}
  get_avoidance_enabled(){return this.avoidance_enabled}
  get radius(){return this.#radius}
  set radius(value:number){this.#radius=nonnegative(value);this.#sync()}
  set_radius(value:number){this.radius=value}
  get_radius(){return this.radius}
  get velocity(){return this.#body.preferred}
  set velocity(value:Vector2){this.#body.preferred=value}
  set_velocity(value:Vector2){this.velocity=value}
  get_velocity(){return this.velocity}
  get vertices(){return markPacked(this.#vertices.slice(),35)}
  set vertices(value:Vector2[]){this.#vertices=value.slice();this.#sync()}
  set_vertices(value:Vector2[]){this.vertices=value}
  get_vertices(){return this.vertices}
  get avoidance_layers(){return this.#body.layers}
  set avoidance_layers(value:number){this.#body.layers=value>>>0}
  set_avoidance_layers(v:number){this.avoidance_layers=v}
  get_avoidance_layers(){return this.avoidance_layers}
  get_avoidance_layer_value(layer:number){return !!(this.avoidance_layers&avoidanceBit(layer))}
  set_avoidance_layer_value(layer:number,on:boolean){
    this.avoidance_layers=on?this.avoidance_layers|avoidanceBit(layer):this.avoidance_layers&~avoidanceBit(layer)
  }
}

import {Node,entered,leaving,internalActive,internalStep} from './tree.js'
import {Node2D} from './canvas.js'
import {Signal,watchDispose} from './object.js'
import {objectRID} from './variants.js'
import {Vector2,vectorDistance,vectorDot,vectorLengthSquared} from './value.js'
import {NavigationServer2D} from './navigation.js'
import {nodeMap,resolveMap,type Handle} from './navigation-map.js'
import {AvoidanceBody,avoidanceBit,priority,nonnegative} from './navigation-avoidance.js'
import {NavigationLink2D} from './navigation-link-node.js'
import {NavigationPathQueryParameters2D,NavigationPathQueryResult2D} from './navigation-path.js'
declare const GDMINI_NAVIGATION_LINK:boolean

function layerBit(index:number){
  if(!Number.isInteger(index)||index<1||index>32)throw RangeError('Navigation layer 1..32')
  return 1<<(index-1)
}

function deviation(point:Vector2,a:Vector2,b:Vector2){
  const edge=b.minus(a),length=vectorLengthSquared(edge)
  if(!length)return vectorDistance(point,a)
  const fraction=vectorDot(point.minus(a),edge)/length
  return vectorDistance(point,fraction<=0?a:fraction>=1?b:a.plus(edge.times(fraction)))
}

// Path following is demand-driven. Like the native node, the agent reads
// its parent's global position and leaves locomotion to the game script.
export class NavigationAgent2D extends Node {
  readonly path_changed=new Signal(this)
  readonly target_reached=new Signal(this)
  readonly waypoint_reached=new Signal<[Map<string,unknown>]>(this)
  readonly link_reached=new Signal<[Map<string,unknown>]>(this)
  readonly navigation_finished=new Signal(this)
  readonly velocity_computed=new Signal<[Vector2]>(this)
  readonly #params=new NavigationPathQueryParameters2D()
  readonly #result=new NavigationPathQueryResult2D()
  readonly #body=new AvoidanceBody(objectRID(this))
  #map:Handle=null
  #velocity=new Vector2()
  #submitted=false
  #forced?:Vector2
  #index=0
  #serial=0
  #finished=true
  #reached=false
  #lastWaypoint=false
  #updating=false
  path_desired_distance=20
  target_desired_distance=10
  path_max_distance=100
  constructor(){
    super()
    this.#body.canProcess=()=>this.is_inside_tree()&&this.can_process()
    watchDispose(this,()=>this.#body.queue(()=>this.#body.dispose()))
  }
  override [entered](){
    if(this.get_parent() instanceof Node2D)this.#body.assign(nodeMap(this.get_tree(),this.#map).rid)
    if(this.avoidance_enabled){
      this.#body.callback=this.#deliver
      this.#body.setPosition(this.#position())
    }
    if(!this.#finished)this.#request()
  }
  override [leaving](){this.#body.callback=null;this.#body.assign(null)}
  override [internalActive](physics:boolean){return physics&&this.avoidance_enabled}
  override [internalStep](){
    if(!(this.get_parent() instanceof Node2D))return
    this.#body.setPosition(this.#position())
    // The native agent only submits requested velocities while a target is
    // active. Its public velocity remains the request, not the safe result.
    if(this.#finished)return
    if(this.#submitted){this.#body.preferred=this.#body.reported=this.#velocity;this.#submitted=false}
    if(this.#forced){this.#body.current=this.#forced;this.#forced=undefined}
  }
  get_rid(){return this.#body.rid}
  get_navigation_map(){return this.#map??(this.is_inside_tree()&&this.get_parent() instanceof Node2D?objectRID(this.get_tree()):null)}
  set_navigation_map(map:Handle){
    if(this.#map===map)return
    this.#body.assign(map?(this.is_inside_tree()?nodeMap(this.get_tree(),map):resolveMap(map)).rid:null)
    this.#map=map
    if(!this.#finished)this.#request()
  }
  get target_position(){return this.#params.target_position}
  set target_position(v:Vector2){this.#params.target_position=v;this.#request()}
  set_target_position(v:Vector2){this.target_position=v}
  get_target_position(){return this.target_position}
  get_navigation_layers(){return this.navigation_layers}
  set_navigation_layers(v:number){this.navigation_layers=v}
  get navigation_layers(){return this.#params.navigation_layers}
  set navigation_layers(v:number){
    if(this.navigation_layers===(v>>>0))return
    this.#params.navigation_layers=v
    if(!this.#finished)this.#request()
  }
  get_navigation_layer_value(index:number){return !!(this.navigation_layers&layerBit(index))}
  set_navigation_layer_value(index:number,value:boolean){
    this.navigation_layers=value?this.navigation_layers|layerBit(index):this.navigation_layers&~layerBit(index)
  }
  get_path_desired_distance(){return this.path_desired_distance}
  set_path_desired_distance(v:number){this.path_desired_distance=v}
  get_target_desired_distance(){return this.target_desired_distance}
  set_target_desired_distance(v:number){this.target_desired_distance=v}
  get_path_max_distance(){return this.path_max_distance}
  set_path_max_distance(v:number){this.path_max_distance=v}
  get pathfinding_algorithm(){return this.#params.pathfinding_algorithm}
  set pathfinding_algorithm(v:number){this.#params.pathfinding_algorithm=v}
  get_pathfinding_algorithm(){return this.pathfinding_algorithm}
  set_pathfinding_algorithm(v:number){this.pathfinding_algorithm=v}
  get path_postprocessing(){return this.#params.path_postprocessing}
  set path_postprocessing(v:number){this.#params.path_postprocessing=v}
  get_path_postprocessing(){return this.path_postprocessing}
  set_path_postprocessing(v:number){this.path_postprocessing=v}
  get path_metadata_flags(){return this.#params.metadata_flags}
  set path_metadata_flags(v:number){this.#params.metadata_flags=v}
  get_path_metadata_flags(){return this.path_metadata_flags}
  set_path_metadata_flags(v:number){this.path_metadata_flags=v}
  get simplify_path(){return this.#params.simplify_path}
  set simplify_path(v:boolean){this.#params.simplify_path=v}
  get_simplify_path(){return this.simplify_path}
  set_simplify_path(v:boolean){this.simplify_path=v}
  get simplify_epsilon(){return this.#params.simplify_epsilon}
  set simplify_epsilon(v:number){this.#params.simplify_epsilon=v}
  get_simplify_epsilon(){return this.simplify_epsilon}
  set_simplify_epsilon(v:number){this.simplify_epsilon=v}
  get path_return_max_length(){return this.#params.path_return_max_length}
  set path_return_max_length(v:number){this.#params.path_return_max_length=v}
  get_path_return_max_length(){return this.path_return_max_length}
  set_path_return_max_length(v:number){this.path_return_max_length=v}
  get path_return_max_radius(){return this.#params.path_return_max_radius}
  set path_return_max_radius(v:number){this.#params.path_return_max_radius=v}
  get_path_return_max_radius(){return this.path_return_max_radius}
  set_path_return_max_radius(v:number){this.path_return_max_radius=v}
  get path_search_max_polygons(){return this.#params.path_search_max_polygons}
  set path_search_max_polygons(v:number){this.#params.path_search_max_polygons=v}
  get_path_search_max_polygons(){return this.path_search_max_polygons}
  set_path_search_max_polygons(v:number){this.path_search_max_polygons=v}
  get path_search_max_distance(){return this.#params.path_search_max_distance}
  set path_search_max_distance(v:number){this.#params.path_search_max_distance=v}
  get_path_search_max_distance(){return this.path_search_max_distance}
  set_path_search_max_distance(v:number){this.path_search_max_distance=v}
  #deliver=(v:Vector2)=>this.velocity_computed.emit(v)
  get avoidance_enabled(){return this.#body.enabled}
  set avoidance_enabled(v:boolean){
    if(this.#body.enabled===v)return
    this.#body.enabled=v
    this.#body.callback=v?this.#deliver:null
  }
  get_avoidance_enabled(){return this.avoidance_enabled}
  set_avoidance_enabled(v:boolean){this.avoidance_enabled=v}
  get avoidance_layers(){return this.#body.layers}
  set avoidance_layers(v:number){this.#body.layers=v>>>0}
  set_avoidance_layers(v:number){this.avoidance_layers=v}
  get_avoidance_layers(){return this.avoidance_layers}
  get_avoidance_layer_value(layer:number){return !!(this.avoidance_layers&avoidanceBit(layer))}
  set_avoidance_layer_value(layer:number,on:boolean){
    this.avoidance_layers=on?this.avoidance_layers|avoidanceBit(layer):this.avoidance_layers&~avoidanceBit(layer)
  }
  get avoidance_mask(){return this.#body.mask}
  set avoidance_mask(v:number){this.#body.mask=v>>>0}
  set_avoidance_mask(v:number){this.avoidance_mask=v}
  get_avoidance_mask(){return this.avoidance_mask}
  get_avoidance_mask_value(layer:number){return !!(this.avoidance_mask&avoidanceBit(layer))}
  set_avoidance_mask_value(layer:number,on:boolean){
    this.avoidance_mask=on?this.avoidance_mask|avoidanceBit(layer):this.avoidance_mask&~avoidanceBit(layer)
  }
  get avoidance_priority(){return this.#body.priority}
  set avoidance_priority(v:number){this.#body.priority=priority(v)}
  set_avoidance_priority(v:number){this.avoidance_priority=v}
  get_avoidance_priority(){return this.avoidance_priority}
  get neighbor_distance(){return this.#body.distance}
  set neighbor_distance(v:number){this.#body.distance=nonnegative(v)}
  set_neighbor_distance(v:number){this.neighbor_distance=v}
  get_neighbor_distance(){return this.neighbor_distance}
  get max_neighbors(){return this.#body.neighbors}
  set max_neighbors(v:number){this.#body.neighbors=nonnegative(v)}
  set_max_neighbors(v:number){this.max_neighbors=v}
  get_max_neighbors(){return this.max_neighbors}
  get time_horizon_agents(){return this.#body.horizon}
  set time_horizon_agents(v:number){this.#body.horizon=nonnegative(v)}
  set_time_horizon_agents(v:number){this.time_horizon_agents=v}
  get_time_horizon_agents(){return this.time_horizon_agents}
  get time_horizon_obstacles(){return this.#body.walls}
  set time_horizon_obstacles(v:number){this.#body.walls=nonnegative(v)}
  set_time_horizon_obstacles(v:number){this.time_horizon_obstacles=v}
  get_time_horizon_obstacles(){return this.time_horizon_obstacles}
  get radius(){return this.#body.radius}
  set radius(v:number){this.#body.radius=nonnegative(v)}
  get_radius(){return this.radius}
  set_radius(v:number){this.radius=v}
  get max_speed(){return this.#body.speed}
  set max_speed(v:number){this.#body.speed=nonnegative(v)}
  get_max_speed(){return this.max_speed}
  set_max_speed(v:number){this.max_speed=v}
  get velocity(){return this.#velocity}
  set velocity(v:Vector2){this.#velocity=v;this.#submitted=true}
  get_velocity(){return this.velocity}
  set_velocity(v:Vector2){this.velocity=v}
  set_velocity_forced(v:Vector2){this.#forced=v}

  #request(){
    this.#serial++
    this.#finished=false
    this.#reached=false
    this.#lastWaypoint=false
    this.#result.reset()
  }
  #position(){
    const node=this.get_parent()
    return node instanceof Node2D?node.global_position:new Vector2()
  }
  #final(){return this.#result.$at(this.#result.$length()-1)??new Vector2()}
  #reachable(){return vectorDistance(this.target_position,this.#final())<=this.target_desired_distance}
  #update(){
    if(this.#finished||this.#updating||!this.is_inside_tree()||!(this.get_parent() instanceof Node2D))return
    this.#updating=true
    try{
      const map=this.get_navigation_map(),position=this.#position(),serial=this.#serial
      const result=this.#result
      if(this.#body.changed()||!result.$length()||this.#index>0&&
         deviation(position,result.$at(this.#index-1),result.$at(this.#index))>=this.path_max_distance){
        this.#params.map=map
        this.#params.start_position=position
        this.#index=0
        this.#lastWaypoint=false
        NavigationServer2D.query_path(this.#params,result)
        this.path_changed.emit()
        if(serial!==this.#serial||!result.$length())return
      }
      while(!this.#lastWaypoint&&vectorDistance(position,result.$at(this.#index))<this.path_desired_distance){
        const info=result.$details(this.#index)
        const link=info.get('type')===1
        if((typeof GDMINI_NAVIGATION_LINK==='undefined'||GDMINI_NAVIGATION_LINK)&&link){
          const owner=info.get('owner')
          if(owner instanceof NavigationLink2D){
            const a=owner.get_global_start_position(),b=owner.get_global_end_position(),p=result.$at(this.#index)
            const forward=vectorDistance(p,a)<vectorDistance(p,b)
            info.set('link_entry_position',forward?a:b)
            info.set('link_exit_position',forward?b:a)
          }
        }
        this.waypoint_reached.emit(info)
        if((typeof GDMINI_NAVIGATION_LINK==='undefined'||GDMINI_NAVIGATION_LINK)&&link)this.link_reached.emit(info)
        if(serial!==this.#serial)return
        if(this.#index+1===result.$length())this.#lastWaypoint=true
        else this.#index++
      }
      if(vectorDistance(position,this.target_position)<this.target_desired_distance){
        this.#reached=true
        this.target_reached.emit()
        if(serial!==this.#serial)return
      }
      if(this.#reached||this.#lastWaypoint&&!this.#reachable()){
        this.#finished=true
        if(this.avoidance_enabled)this.#body.reported=this.#body.current=this.#body.preferred=new Vector2()
        this.navigation_finished.emit()
      }
    }finally{this.#updating=false}
  }
  get_path_length(){return this.#result.path_length}
  get_current_navigation_result(){return this.#result}
  get_current_navigation_path(){return this.#result.path}
  get_current_navigation_path_index(){return this.#index}
  is_target_reached(){return this.#reached}
  distance_to_target(){return vectorDistance(this.#position(),this.target_position)}
  get_next_path_position(){this.#update();return this.#result.$at(this.#index)??this.#position()}
  get_final_position(){this.#update();return this.#final()}
  is_target_reachable(){this.#update();return this.#reachable()}
  is_navigation_finished(){this.#update();return this.#finished}
}

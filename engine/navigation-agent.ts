import {Node,entered,leaving} from './tree.js'
import {Node2D} from './canvas.js'
import {Signal} from './object.js'
import {objectRID} from './variants.js'
import {Vector2,vectorDistance,vectorDot,vectorLengthSquared} from './value.js'
import {NavigationServer2D,navigationAgents} from './navigation.js'
import {NavigationPathQueryParameters2D,NavigationPathQueryResult2D} from './navigation-path.js'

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
  readonly navigation_finished=new Signal(this)
  readonly #params=new NavigationPathQueryParameters2D()
  readonly #result=new NavigationPathQueryResult2D()
  #index=0
  #iteration=0
  #serial=0
  #finished=true
  #reached=false
  #lastWaypoint=false
  #updating=false
  path_desired_distance=20
  target_desired_distance=10
  path_max_distance=100
  radius=10
  max_speed=100
  velocity=new Vector2()

  override [entered](){
    navigationAgents(this.get_tree()).add(this.get_rid())
    if(!this.#finished)this.#request()
  }
  override [leaving](){
    navigationAgents(this.get_tree()).delete(this.get_rid())
  }
  get_rid(){return objectRID(this)}
  get_navigation_map(){return this.is_inside_tree()?objectRID(this.get_tree()):null}
  set_navigation_map(map:object|null){
    if(map&&map!==this.get_navigation_map())throw Error('Custom navigation maps are not supported')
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
  get avoidance_enabled(){return false}
  set avoidance_enabled(v:boolean){if(v)throw Error('Navigation avoidance is not available')}
  get_avoidance_enabled(){return this.avoidance_enabled}
  set_avoidance_enabled(v:boolean){this.avoidance_enabled=v}
  get_radius(){return this.radius}
  set_radius(v:number){this.radius=v}
  get_max_speed(){return this.max_speed}
  set_max_speed(v:number){this.max_speed=v}
  get_velocity(){return this.velocity}
  set_velocity(v:Vector2){this.velocity=v}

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
      const iteration=NavigationServer2D.map_get_iteration_id(map),result=this.#result
      if(!result.$length()||iteration!==this.#iteration||this.#index>0&&
         deviation(position,result.$at(this.#index-1),result.$at(this.#index))>this.path_max_distance){
        this.#params.map=map
        this.#params.start_position=position
        this.#iteration=iteration
        this.#index=0
        this.#lastWaypoint=false
        NavigationServer2D.query_path(this.#params,result)
        this.path_changed.emit()
        if(serial!==this.#serial||!result.$length())return
      }
      while(!this.#lastWaypoint&&vectorDistance(position,result.$at(this.#index))<this.path_desired_distance){
        this.waypoint_reached.emit(result.$details(this.#index))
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

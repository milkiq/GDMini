import {Signal} from '../object.js'
import {entered,leaving} from '../tree.js'
import {Vector3} from '../value.js'
import {accessors} from './accessors.js'
import {Dictionary,array} from './containers.js'
import type {World} from './contracts.js'
import {RID} from './math.js'
import {distance2,onSegment} from './navigation-geometry.js'
import {PathParameters,PathResult} from './navigation-path.js'
import {Node3D,SpatialNode} from './nodes.js'
declare const GDMINI_SPATIAL_NAV_LINK:boolean

const empty=/* @__PURE__ */new RID()
const zero=/* @__PURE__ */new Vector3()
const distance=(a:Vector3,b:Vector3)=>Math.fround(Math.sqrt(distance2(a,b)))
export function layerBit(layer:number){return layer>=1&&layer<=32?1<<(layer-1):0}

export class NavigationAgent3D extends SpatialNode {
  readonly path_changed=new Signal(this)
  readonly waypoint_reached=new Signal<[Dictionary]>(this)
  readonly link_reached=new Signal<[Dictionary]>(this)
  readonly target_reached=new Signal(this)
  readonly navigation_finished=new Signal(this)
  path_desired_distance=1
  target_desired_distance=1
  path_height_offset=0
  path_max_distance=5
  readonly $query=new PathParameters()
  private readonly $result=new PathResult()
  private $override=empty
  private $revision=0
  private $index=0
  private $last=false
  private $finished=true
  private $reached=false
  private $updating=false
  private $serial=0
  // The server publishes the pending assignment at the navigation sync.
  $mapped=empty
  $pendingMap=empty
  constructor(world:World,readonly $rid:RID){
    super(world,'NavigationAgent3D')
  }
  override [entered](){
    super[entered]()
    const parent=this.get_parent()
    if(parent instanceof Node3D)this.$pendingMap=this.$override.is_valid()?this.$override:parent.get_world_3d()!.navigation_map
  }
  override [leaving](){
    this.$pendingMap=empty
    this.$serial++
    super[leaving]()
  }
  get_rid(){return this.$rid}
  get_navigation_map():RID{
    if(this.$override.is_valid())return this.$override
    const parent=this.get_parent()
    return this.is_node_ready()&&parent instanceof Node3D?parent.get_world_3d()?.navigation_map??empty:empty
  }
  set_navigation_map(map:RID){
    if(this.$override.equals(map))return
    this.$override=this.$pendingMap=map
    if(!this.$finished)this.$repath()
  }
  $mapChanged(){
    if(!this.$mapped.is_valid())return false
    const version=this.$world.navigation!.map_get_iteration_id(this.$mapped)
    const changed=version!==this.$revision
    this.$revision=version
    return changed
  }
  get target_position(){return this.$query.target_position}
  set target_position(value:Vector3){this.$query.target_position=value;this.$repath()}
  get navigation_layers(){return this.$query.navigation_layers}
  set navigation_layers(value:number){
    if(this.navigation_layers===(value>>>0))return
    this.$query.navigation_layers=value
    if(!this.$finished)this.$repath()
  }
  get_navigation_layer_value(layer:number){return !!(this.navigation_layers&layerBit(layer))}
  set_navigation_layer_value(layer:number,on:boolean){
    const bit=layerBit(layer)
    this.navigation_layers=on?this.navigation_layers|bit:this.navigation_layers&~bit
  }
  get path_metadata_flags(){return this.$query.metadata_flags}
  set path_metadata_flags(flags:number){this.$query.metadata_flags=flags}
  get_path_length(){return this.$result.path_length}
  get_current_navigation_result(){return this.$result}
  get_current_navigation_path(){return array('PackedVector3Array',this.$result.path.slice())}
  get_current_navigation_path_index(){return this.$index}
  is_target_reached(){return this.$reached}
  distance_to_target(){
    const parent=this.$parent3d()
    return parent?distance(parent.global_position,this.target_position):0
  }
  is_target_reachable(){this.$update();return this.$reachable()}
  is_navigation_finished(){this.$update();return this.$finished}
  get_final_position(){this.$update();return this.$final()}
  get_next_path_position(){
    this.$update()
    const point=this.$result.path[this.$index]
    return point?this.$offset(point):this.$parent3d()?.global_position??zero
  }
  protected $parent3d(){
    const parent=this.get_parent()
    return this.is_node_ready()&&parent instanceof Node3D?parent:null
  }
  protected $hasTarget(){return !this.$finished}
  protected $stopMotion():void{}
  private $repath(){
    this.$serial++
    this.$result.reset()
    this.$finished=this.$last=this.$reached=false
  }
  private $offset(point:Vector3){
    return this.path_height_offset?new Vector3(point.x,point.y-this.path_height_offset,point.z):point
  }
  private $final(){
    const path=this.$result.path
    return path.length?this.$offset(path[path.length-1]):zero
  }
  private $reachable(){return distance(this.$final(),this.target_position)<=this.target_desired_distance}
  private $waypoint(){
    const result=this.$result,i=this.$index,flags=this.path_metadata_flags
    const info=new Dictionary(['position',result.path[i]])
    const type=flags&1?result.path_types[i]??0:-1
    if(flags&1)info.set('type',type)
    if(flags&2)info.set('rid',result.path_rids[i]??empty)
    if(flags&4){
      const owner=this.$world.globals.$ids.instance_from_id(result.path_owner_ids[i]??0)
      info.set('owner',owner)
      if((typeof GDMINI_SPATIAL_NAV_LINK==='undefined'||GDMINI_SPATIAL_NAV_LINK)&&type===1&&owner?.$kind==='NavigationLink3D'){
        const a=owner.get_global_start_position(),b=owner.get_global_end_position(),point=result.path[i]
        const forward=distance2(point,a)<distance2(point,b)
        info.set('link_entry_position',forward?a:b)
        info.set('link_exit_position',forward?b:a)
      }
    }
    this.waypoint_reached.emit(info)
    if((typeof GDMINI_SPATIAL_NAV_LINK==='undefined'||GDMINI_SPATIAL_NAV_LINK)&&type===1)this.link_reached.emit(info)
  }
  private $update(){
    if(this.$finished||this.$updating)return
    const parent=this.$parent3d()
    if(!parent)return
    const origin=parent.global_position,result=this.$result,i=this.$index,serial=this.$serial
    this.$updating=true
    try{
      if(this.$mapChanged()||!result.path.length||i>0&&distance(origin,
        onSegment(origin,this.$offset(result.path[i-1]),this.$offset(result.path[i])))>=this.path_max_distance){
        this.$query.start_position=origin
        this.$query.map=this.get_navigation_map()
        this.$world.navigation!.query_path(this.$query,result)
        this.$index=0
        this.$last=false
        this.path_changed.emit()
        if(this.$serial!==serial||!result.path.length)return
      }
      const reached=distance(origin,this.target_position)<this.target_desired_distance
      while(!this.$last&&distance(origin,this.$offset(result.path[this.$index]))<this.path_desired_distance){
        this.$waypoint()
        if(this.$serial!==serial)return
        if(this.$index===result.path.length-1)this.$last=true
        else this.$index++
      }
      if(reached){
        this.$reached=true
        this.target_reached.emit()
        if(this.$serial!==serial)return
      }
      // A reachable endpoint can be inside the waypoint radius but still
      // outside the tighter target radius. Keep that final index active.
      if(reached||this.$last&&!this.$reachable()){
        this.$finished=true
        this.$stopMotion()
        this.navigation_finished.emit()
      }
    }finally{this.$updating=false}
  }
}

export function registerAgent(){
  const queryFields='pathfinding_algorithm path_postprocessing simplify_path simplify_epsilon '+
    'path_return_max_length path_return_max_radius path_search_max_polygons path_search_max_distance'
  for(const name of queryFields.split(' ') as (keyof PathParameters)[]){
    Object.defineProperty(NavigationAgent3D.prototype,name,{
      get(this:NavigationAgent3D){return this.$query[name]},
      set(this:NavigationAgent3D,value:unknown){Reflect.set(this.$query,name,value)}
    })
  }
  accessors(NavigationAgent3D,'target_position path_desired_distance target_desired_distance path_height_offset '+
    'path_max_distance navigation_layers path_metadata_flags '+queryFields)
}

import {Signal} from '../object.js'
import {internalActive,internalStep} from '../tree.js'
import {Vector2,Vector3} from '../value.js'
import {safeVelocity,type MovingDisc} from '../navigation-velocity.js'
import {accessors} from './accessors.js'
import {NavigationAgent3D,layerBit} from './navigation-agent.js'

const zero=/* @__PURE__ */new Vector2()
const flat=(v:Vector3)=>new Vector2(v.x,v.z)

// Godot's default 3D agent runs planar RVO on XZ. Height only filters
// neighbors, and a submitted vertical velocity bypasses the planar speed cap.
export class GroundAgent3D extends NavigationAgent3D {
  readonly velocity_computed=new Signal<[Vector3]>(this)
  readonly $body:MovingDisc={position:zero,current:zero,preferred:zero,layers:1,mask:1,priority:1,
    neighbors:10,distance:50,horizon:1,walls:0,radius:.5,speed:10,vertices:[]}
  avoidance_enabled=false
  private $height=1
  private $keep=true
  private $vertical=0
  private $velocity=new Vector3()
  private $submitted=false
  private $forced?:Vector3
  private $position=new Vector3()
  private $delta=1/60
  get use_3d_avoidance(){return false}
  set use_3d_avoidance(value:boolean){
    if(value)throw Error('SPATIAL_NAVIGATION: use_3d_avoidance requires a volumetric avoidance solver')
  }
  get keep_y_velocity(){return this.$keep}
  set keep_y_velocity(value:boolean){this.$keep=value;this.$vertical=0}
  get velocity(){return this.$velocity}
  set velocity(v:Vector3){this.$velocity=v;this.$submitted=true}
  set_velocity_forced(v:Vector3){this.$forced=v}
  get height(){return this.$height}
  set height(v:number){if(v>=0)this.$height=v}
  get radius(){return this.$body.radius}
  set radius(v:number){if(v>=0)this.$body.radius=v}
  get max_speed(){return this.$body.speed}
  set max_speed(v:number){if(v>=0)this.$body.speed=v}
  get neighbor_distance(){return this.$body.distance}
  set neighbor_distance(v:number){this.$body.distance=v}
  get max_neighbors(){return this.$body.neighbors}
  set max_neighbors(v:number){this.$body.neighbors=v}
  get time_horizon_agents(){return this.$body.horizon}
  set time_horizon_agents(v:number){if(v>=0)this.$body.horizon=v}
  get time_horizon_obstacles(){return this.$body.walls}
  set time_horizon_obstacles(v:number){if(v>=0)this.$body.walls=v}
  get avoidance_priority(){return this.$body.priority}
  set avoidance_priority(v:number){if(v>=0&&v<=1)this.$body.priority=v}
  get avoidance_layers(){return this.$body.layers}
  set avoidance_layers(v:number){this.$body.layers=v>>>0}
  get avoidance_mask(){return this.$body.mask}
  set avoidance_mask(v:number){this.$body.mask=v>>>0}
  get_avoidance_layer_value(layer:number){return !!(this.avoidance_layers&layerBit(layer))}
  set_avoidance_layer_value(layer:number,on:boolean){
    const bit=layerBit(layer)
    this.avoidance_layers=on?this.avoidance_layers|bit:this.avoidance_layers&~bit
  }
  get_avoidance_mask_value(layer:number){return !!(this.avoidance_mask&layerBit(layer))}
  set_avoidance_mask_value(layer:number,on:boolean){
    const bit=layerBit(layer)
    this.avoidance_mask=on?this.avoidance_mask|bit:this.avoidance_mask&~bit
  }
  override [internalActive](physics:boolean){return physics}
  override [internalStep](_physics:boolean,delta:number){
    const parent=this.$parent3d()
    if(!parent)return
    this.$delta=delta
    if(this.avoidance_enabled){
      this.$position=parent.global_position
      this.$body.position=flat(this.$position)
    }
    if(!this.$hasTarget())return
    if(this.avoidance_enabled){
      if(this.$submitted){
        const v=this.$velocity
        if(this.$keep)this.$vertical=v.y
        this.$body.preferred=flat(v)
        this.$velocity=new Vector3(v.x,0,v.z)
      }
      if(this.$forced)this.$body.current=flat(this.$forced)
    }
    this.$submitted=false
    this.$forced=undefined
  }
  protected override $stopMotion(){
    if(!this.avoidance_enabled)return
    this.$body.current=this.$body.preferred=zero
    this.$vertical=0
  }
  $serverPosition(){return this.$position}
  $serverVelocity(){return new Vector3(this.$body.current.x,0,this.$body.current.y)}
  $active(){
    return this.avoidance_enabled&&this.is_inside_tree()&&this.can_process()&&this.$parent3d()?.can_process()
  }
  $solve(agents:GroundAgent3D[]){
    const y=this.$position.y,nearby:MovingDisc[]=[]
    for(const agent of agents){
      const other=agent.$position.y
      if(y<=other+agent.height&&other<=y+this.height)nearby.push(agent.$body)
    }
    this.$body.current=safeVelocity(this.$body,nearby,this.$delta)
    // The serial RVO step advances its local center immediately. A later
    // neighbor sees that center until the parent pose is read again.
    this.$body.position=this.$body.position.plus(this.$body.current.times(this.$delta))
  }
  $deliver(){
    const v=this.$body.current
    this.velocity_computed.emit(new Vector3(v.x,this.$vertical,v.y))
  }
}

export function registerAvoidance(){
  accessors(GroundAgent3D,'avoidance_enabled velocity height radius neighbor_distance max_neighbors '+
    'time_horizon_agents time_horizon_obstacles max_speed use_3d_avoidance keep_y_velocity '+
    'avoidance_layers avoidance_mask avoidance_priority')
}

export function avoid(agents:Iterable<NavigationAgent3D>,active:(agent:GroundAgent3D)=>boolean){
  const groups=new Map<GroundAgent3D['$mapped'],GroundAgent3D[]>()
  for(const agent of agents){
    if(!(agent instanceof GroundAgent3D)||!agent.$active()||!active(agent))continue
    const group=groups.get(agent.$mapped)
    if(group)group.push(agent)
    else groups.set(agent.$mapped,[agent])
  }
  for(const [map,group] of groups){
    for(const agent of group)agent.$solve(group)
    for(const agent of group)if(agent.$active()&&agent.$mapped===map)agent.$deliver()
  }
}

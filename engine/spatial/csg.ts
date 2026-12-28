import {AABB,Transform3D} from './math.js'
import {childOrderChanged,entered,leaving,internalActive,internalStep} from '../tree.js'
import {Geometry3D} from './nodes.js'
import {accessors} from './accessors.js'
import {RuntimeBrush} from './csg-runtime.js'
import type {Mesh} from './resources.js'
import type {World} from './contracts.js'
declare const GDMINI_SPATIAL_CSG_RUNTIME:boolean

const fields=`operation autosmooth:is_autosmooth smoothing_angle snap calculate_tangents:is_calculating_tangents
  flip_faces size material mesh radius height sides cone:is_cone smooth_faces radial_segments rings
  inner_radius outer_radius ring_sides polygon mode depth spin_degrees spin_sides
  path_node path_interval_type path_interval path_simplify_angle path_rotation path_rotation_accurate
  path_local:is_path_local path_continuous_u:is_path_continuous_u path_u_distance path_joined:is_path_joined`
let ready=false
function bit(i:number){
  if(!Number.isInteger(i)||i<1||i>32)throw RangeError('CSG collision bit must be between 1 and 32')
  return 1<<(i-1)
}
export class BakedCSG extends Geometry3D {
  $bakedCsg:Mesh|null=null
  gdmini_csg_bounds?:AABB
  readonly $csg?:RuntimeBrush
  private $collision=false
  collision_layer=1
  collision_mask=1
  collision_priority=1
  constructor(world:World,kind:string){
    super(world,kind)
    if(!ready){
      ready=true
      accessors(BakedCSG,fields+' use_collision:is_using_collision collision_layer collision_mask collision_priority')
    }
    if(typeof GDMINI_SPATIAL_CSG_RUNTIME==='undefined'||GDMINI_SPATIAL_CSG_RUNTIME)
      this.$csg=new RuntimeBrush(this)
  }
  get use_collision(){return this.$collision}
  set use_collision(value:boolean){
    if(this.$collision===value)return
    this.$collision=value
    this.$syncCollision()
  }
  protected $syncCollision(){
    if(this.use_collision)throw Error('CSG collision was not linked')
  }
  get_collision_layer_value(i:number){return !!(this.collision_layer&bit(i))}
  get_collision_mask_value(i:number){return !!(this.collision_mask&bit(i))}
  set_collision_layer_value(i:number,on:boolean){
    this.collision_layer=(on?this.collision_layer|bit(i):this.collision_layer&~bit(i))>>>0
  }
  set_collision_mask_value(i:number,on:boolean){
    this.collision_mask=(on?this.collision_mask|bit(i):this.collision_mask&~bit(i))>>>0
  }
  [entered](){this.$csg?.entered();this.$syncCollision()}
  [leaving](){this.$csg?.leaving()}
  [childOrderChanged](){this.$csg?.orderChanged()}
  [internalActive](physics:boolean){return !physics&&!!this.$csg&&(this.$kind==='CSGMesh3D'||this.$kind==='CSGPolygon3D')}
  [internalStep](){this.$csg?.watch()}
  _update_shape(){this.$csg?.update()}
  set gdmini_csg(mesh:Mesh|null|false){
    this.$bakedCsg=mesh===false?null:mesh??this.$world.makeNative('ArrayMesh')
    if(this.$csg)return
    // In a static-only package reject late-bound writes rather than letting
    // an edited operand silently disagree with its precomputed mesh.
    const locked=mesh===false?fields+' visible transform position basis scale rotation rotation_degrees quaternion':fields
    for(const name of locked.split(/\s+/)){
      const field=name.split(':')[0]
      if(!(field in this))continue
      const value=this[field]
      Object.defineProperty(this,field,{get:()=>value,set:()=>{throw Error('Static CSG property '+field+' requires runtime CSG')}})
    }
  }
  is_root_shape(){return !(this.get_parent() instanceof BakedCSG)}
  bake_static_mesh(){return this.$bakedCsg}
  get_meshes(){return this.$bakedCsg?[new Transform3D(),this.$bakedCsg]:[]}
  override get_aabb(){return this.gdmini_csg_bounds??this.$bakedCsg?.get_aabb()??new AABB()}
  override get_active_material(i:number){
    return this.material_override??this.$surfaces[i]??this.$bakedCsg?.surface_get_material(i)??null
  }
}

import {AABB,Transform3D} from './math.js'
import {Geometry3D} from './nodes.js'
import {accessors} from './accessors.js'
import type {Mesh} from './resources.js'
import type {World} from './contracts.js'

const fields=`operation autosmooth:is_autosmooth smoothing_angle snap calculate_tangents:is_calculating_tangents
  flip_faces size material mesh radius height sides cone:is_cone smooth_faces radial_segments rings
  inner_radius outer_radius ring_sides polygon mode depth spin_degrees spin_sides use_collision:is_using_collision
  path_node path_interval_type path_interval path_simplify_angle path_rotation path_rotation_accurate
  path_local:is_path_local path_continuous_u:is_path_continuous_u path_u_distance path_joined:is_path_joined`
let ready=false
export class BakedCSG extends Geometry3D {
  $bakedCsg:Mesh|null=null
  use_collision=false
  constructor(world:World,kind:string){
    super(world,kind)
    if(!ready){ready=true;accessors(BakedCSG,fields)}
  }
  set gdmini_csg(mesh:Mesh|null|false){
    this.$bakedCsg=mesh||null
    // Typed writes are rejected at export. Guard late-bound writes too,
    // instead of letting a changed operand silently disagree with the mesh.
    const locked=mesh===false?fields+' visible transform position basis scale rotation rotation_degrees quaternion':fields
    for(const name of locked.split(/\s+/)){
      const field=name.split(':')[0]
      if(!(field in this))continue
      const value=this[field]
      Object.defineProperty(this,field,{get:()=>value,set:()=>{throw Error('Static CSG property '+field)}})
    }
  }
  is_root_shape(){return !(this.get_parent() instanceof BakedCSG)}
  bake_static_mesh(){return this.$bakedCsg}
  get_meshes(){return this.$bakedCsg?[new Transform3D(),this.$bakedCsg]:[]}
  override get_aabb(){return this.$bakedCsg?.get_aabb()??new AABB()}
  override get_active_material(i:number){
    return this.material_override??this.$surfaces[i]??this.$bakedCsg?.surface_get_material(i)??null
  }
}

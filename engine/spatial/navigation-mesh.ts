import {Signal} from '../object.js'
import {cloneResourceInfo} from '../resource.js'
import {Vector3} from '../value.js'
import {accessors} from './accessors.js'
import {array} from './containers.js'
import type {World} from './contracts.js'
import {AABB} from './math.js'
import {DataObject,type Mesh} from './resources.js'

const properties=`vertices sample_partition_type
  geometry_parsed_geometry_type:get_parsed_geometry_type:set_parsed_geometry_type
  geometry_collision_mask:get_collision_mask:set_collision_mask
  geometry_source_geometry_mode:get_source_geometry_mode:set_source_geometry_mode
  geometry_source_group_name:get_source_group_name:set_source_group_name
  cell_size cell_height border_size agent_height agent_radius agent_max_climb agent_max_slope
  region_min_size region_merge_size edge_max_length edge_max_error vertices_per_polygon
  detail_sample_distance detail_sample_max_error filter_low_hanging_obstacles filter_ledge_spans
  filter_walkable_low_height_spans filter_baking_aabb filter_baking_aabb_offset`
let registered=false

// The mesh is also a useful standalone resource. Loading it from a library
// does not require the navigation server or any scene/physics state.
export class NavigationMesh extends DataObject {
  get_class(){return this.$kind}
  readonly changed=new Signal(this)
  $points:Vector3[]=[]
  $faces:number[][]=[]
  sample_partition_type=0
  geometry_parsed_geometry_type=2
  geometry_collision_mask=0xffffffff
  geometry_source_geometry_mode=0
  geometry_source_group_name='navigation_mesh_source_group'
  cell_size=.25
  cell_height=.25
  border_size=0
  agent_height=1.5
  agent_radius=.5
  agent_max_climb=.25
  agent_max_slope=45
  region_min_size=2
  region_merge_size=20
  edge_max_length=0
  edge_max_error=Math.fround(1.3)
  vertices_per_polygon=6
  detail_sample_distance=6
  detail_sample_max_error=1
  filter_low_hanging_obstacles=false
  filter_ledge_spans=false
  filter_walkable_low_height_spans=false
  private $box=new AABB()
  private $offset=new Vector3()
  constructor(world:World){
    super(world,'NavigationMesh')
    if(!registered){registered=true;accessors(NavigationMesh,properties)}
  }
  get filter_baking_aabb(){return this.$box}
  set filter_baking_aabb(v:AABB){this.$box=v;this.emit_changed()}
  get filter_baking_aabb_offset(){return this.$offset}
  set filter_baking_aabb_offset(v:Vector3){this.$offset=v;this.emit_changed()}
  emit_changed(){this.changed.emit()}
  set_collision_mask_value(layer:number,enabled:boolean){
    if(layer<1||layer>32)return
    const bit=1<<(layer-1)
    this.geometry_collision_mask=(enabled?this.geometry_collision_mask|bit:this.geometry_collision_mask&~bit)>>>0
  }
  get_collision_mask_value(layer:number){
    return layer>=1&&layer<=32&&!!(this.geometry_collision_mask&(1<<(layer-1)))
  }
  set gdmini_vertices(data:number[]){
    for(let i=0;i<data.length;i+=3)this.$points.push(new Vector3(data[i],data[i+1],data[i+2]))
  }
  set gdmini_polygons(data:number[]){
    for(let i=0;i<data.length;){
      const size=data[i++]
      if(size<3||size>data.length-i)throw TypeError('Invalid NavigationMesh polygon buffer')
      this.$faces.push(data.slice(i,i+size));i+=size
    }
  }
  // Godot PackedArrays are copy-on-write. Do not expose the backing arrays
  // to a script that edits a temporary returned from a getter.
  get vertices(){return array('PackedVector3Array',this.$points.slice()) as Vector3[]}
  set vertices(v:Vector3[]){this.$points=v.slice();this.notify_property_list_changed()}
  get polygons(){return this.$faces.map((_,i)=>this.get_polygon(i))}
  set polygons(v:number[][]){this.$faces=v.map(p=>p.slice());this.notify_property_list_changed()}
  add_polygon(indices:number[]){this.$faces.push(indices.slice());this.notify_property_list_changed()}
  get_polygon_count(){return this.$faces.length}
  get_polygon(i:number){return array('PackedInt32Array',this.$faces[i]?.slice()??[]) as number[]}
  clear_polygons(){this.$faces=[]}
  clear(){this.$points=[];this.clear_polygons()}
  create_from_mesh(mesh:Mesh){
    this.clear()
    for(let i=0;i<mesh.get_surface_count();i++){
      if(mesh.surface_get_primitive_type(i)!==3)continue
      const arrays=mesh.surface_get_arrays(i),points=arrays[0],indices=arrays[12]
      if(!points?.length||!indices?.length)continue
      const base=this.$points.length
      for(const p of points)this.$points.push(p)
      for(let j=0;j+2<indices.length;j+=3)
        this.$faces.push([base+indices[j],base+indices[j+1],base+indices[j+2]])
    }
  }
  duplicate(_deep=false){
    const copy=new NavigationMesh(this.$world)
    cloneResourceInfo(this,copy)
    for(const token of properties.split(/\s+/)){
      const key=token.split(':')[0]
      copy[key]=this[key]
    }
    copy.$faces=this.$faces.map(p=>p.slice())
    return copy
  }
}

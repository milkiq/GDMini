import {Vector3,type Vector3i} from '../value.js'
import {type Basis,RID,Transform3D} from './math.js'
import {Node3D} from './nodes.js'
import {StaticBody} from './physics-bodies.js'
import {Shape,type Placed} from './physics-objects.js'
import {solid} from './physics-geometry.js'

declare const GDMINI_SPATIAL_PHYSICS:boolean
type Grid={
  mesh_library:{get_item_shapes(id:number):unknown[]}|null
  cell_scale:number
  cell_octant_size:number
  cell_size:Vector3
  cell_center_x:boolean
  cell_center_y:boolean
  cell_center_z:boolean
  get_octant_coords_from_cell_coords(cell:Vector3i):Vector3i
  get_used_cells():Vector3i[]
  get_cell_item(cell:Vector3i):number
  get_cell_item_basis(cell:Vector3i):Basis
  map_to_local(cell:Vector3i):Vector3
  $gridVersion():string
}
function shapeVersion(shape:Shape){
  if(shape.$kind==='ConcavePolygonShape3D')return shape.$facesVersion+','+shape.backface_collision
  const {size:s,plane:{normal:n,d},points}=shape
  const properties=[s.x,s.y,s.z,n.x,n.y,n.z,d,shape.radius,shape.height]
  for(const p of points)properties.push(p.x,p.y,p.z)
  return properties.join(',')
}

// Unlike a node-owned body, each octant has its own server handle. Reserve
// a separate allocation range so these never alias normal scene objects.
let nextOctant=0x100000000
type Section={rid:RID;length:number}
// Keep GridMap's own instance as the query collider. A GridMap with no
// physics in the export plan derives directly from Node3D.
class GridCollider extends StaticBody {
  private $sectionsKey=''
  private $sectionsByCell=new Map<string,Section>()
  private $gridCache?:{key:string;pose:Transform3D;resources:Map<Shape,string>;shapes:Placed[]}
  override $placed(pose=this.$queryPose??this.global_transform):Placed[]{
    const grid=this as unknown as Grid,library=grid.mesh_library
    if(!this.$active||!library)return []
    const key=grid.$gridVersion(),old=this.$gridCache
    if(old&&old.key===key&&old.pose.is_equal_approx(pose)){
      let changed=false
      for(const [shape,version] of old.resources)if(shapeVersion(shape)!==version){changed=true;break}
      if(!changed)return old.shapes
    }
    const shapes:Placed[]=[],resources=new Map<Shape,string>(),items=new Map<number,unknown[]>()
    const k=grid.cell_scale,scale=new Vector3(k,k,k)
    const s=grid.cell_size,sections=new Map<string,Section>()
    const configuration=[grid.cell_octant_size,k,s.x,s.y,s.z,grid.cell_center_x,grid.cell_center_y,grid.cell_center_z].join('/')
    if(configuration!==this.$sectionsKey)this.$sectionsByCell.clear()
    this.$sectionsKey=configuration
    for(const cell of grid.get_used_cells()){
      const id=grid.get_cell_item(cell)
      if(id<0)continue
      let entries=items.get(id)
      if(!entries)items.set(id,entries=library.get_item_shapes(id))
      if(!entries.length)continue
      const p=grid.get_octant_coords_from_cell_coords(cell),id3=p.x+'/'+p.y+'/'+p.z
      let section=sections.get(id3)
      if(!section){
        section={rid:this.$sectionsByCell.get(id3)?.rid??new RID(++nextOctant),length:0}
        sections.set(id3,section)
      }
      const basis=grid.get_cell_item_basis(cell).scaled(scale)
      const placement=pose.compose(new Transform3D(basis,grid.map_to_local(cell)))
      for(let i=0;i+1<entries.length;i+=2){
        const shape=entries[i],offset=entries[i+1]
        if(!(shape instanceof Shape&&offset instanceof Transform3D))continue
        if(!resources.has(shape))resources.set(shape,shapeVersion(shape))
        const geometry=solid(shape,placement.compose(offset))
        if(geometry)shapes.push({body:this,rid:section.rid,owner:null,index:section.length++,solid:geometry})
      }
    }
    this.$sectionsByCell=sections
    this.$gridCache={key,pose,resources,shapes}
    return shapes
  }
}

export const GridBase=(typeof GDMINI_SPATIAL_PHYSICS==='undefined'||GDMINI_SPATIAL_PHYSICS?
  GridCollider:Node3D) as typeof Node3D

import {Signal} from '../object.js'
import {Vector3,Vector3i} from '../value.js'
import {AABB,Basis,type RID,Transform3D,cross,right,up,back,times} from './math.js'
import type {NavigationMesh} from './navigation-mesh.js'
import {watchNavigationGrid} from './navigation-grid.js'
import {Geometry3D} from './nodes.js'
import {DataObject,white,type Mesh,type Texture} from './resources.js'
import {MultiMesh} from './multi-mesh.js'
import {GridBase} from './physics-grid.js'
import {array} from './containers.js'
import {accessors} from './accessors.js'
import type {World} from './contracts.js'
declare const GDMINI_SPATIAL_NAVIGATION:boolean

type Tile={
  name:string,category:string,mesh:Mesh|null,transform:Transform3D,cast:number,shapes:any[],preview:Texture|null,
  navigation:NavigationMesh|null,navTransform:Transform3D,navLayers:number
}
const identity=/* @__PURE__ */new Transform3D()

class MeshLibrary extends DataObject {
  readonly changed=new Signal(this)
  $version=0
  private $tiles=new Map<number,Tile>()
  private $change(){
    this.$version++
    this.changed.emit()
  }
  private $put<K extends keyof Tile>(id:number,field:K,value:Tile[K]){
    const item=this.$tiles.get(id)
    if(!item)return
    item[field]=value
    this.$change()
  }
  set gdmini_item(row:[number,string,string,Mesh|null,Transform3D,number,any[],Texture|null,Transform3D,number,NavigationMesh?]){
    const [id,name,category,mesh,transform,cast,shapes,preview,navTransform,navLayers,navigation=null]=row
    this.$tiles.set(id,{name,category,mesh,transform,cast,shapes,preview,navTransform,navLayers,navigation})
    this.$version++
  }
  create_item(id:number){
    if(id<0||this.$tiles.has(id))return
    this.$tiles.set(id,{name:'',category:'',mesh:null,transform:identity,cast:1,shapes:[],
      preview:null,navigation:null,navTransform:identity,navLayers:1})
    this.$change()
  }
  remove_item(id:number){if(this.$tiles.delete(id))this.$change()}
  clear(){this.$tiles.clear();this.$change()}
  get_item_count(){return this.$tiles.size}
  get_item_list(){return array('PackedInt32Array',Array.from(this.$tiles.keys()).sort((a,b)=>a-b))}
  get_last_unused_item_id(){
    let id=0
    for(const key of this.$tiles.keys())if(key>=id)id=key+1
    return id
  }
  find_item_by_name(name:string){
    for(const id of this.get_item_list())if(this.get_item_name(id)===name)return id
    return -1
  }
  get_item_name(id:number){return this.$tiles.get(id)?.name??''}
  set_item_name(id:number,v:string){this.$put(id,'name',v)}
  get_item_category(id:number){return this.$tiles.get(id)?.category??''}
  set_item_category(id:number,v:string){this.$put(id,'category',v)}
  get_item_mesh(id:number){return this.$tiles.get(id)?.mesh??null}
  set_item_mesh(id:number,v:Mesh|null){this.$put(id,'mesh',v)}
  get_item_mesh_transform(id:number){return this.$tiles.get(id)?.transform??identity}
  set_item_mesh_transform(id:number,v:Transform3D){this.$put(id,'transform',v)}
  get_item_mesh_cast_shadow(id:number){return this.$tiles.get(id)?.cast??1}
  set_item_mesh_cast_shadow(id:number,v:number){this.$put(id,'cast',v)}
  get_item_preview(id:number){return this.$tiles.get(id)?.preview??null}
  set_item_preview(id:number,v:Texture|null){this.$put(id,'preview',v)}
  get_item_navigation_mesh(id:number){return this.$tiles.get(id)?.navigation??null}
  set_item_navigation_mesh(id:number,v:NavigationMesh|null){this.$put(id,'navigation',v)}
  get_item_navigation_mesh_transform(id:number){return this.$tiles.get(id)?.navTransform??identity}
  set_item_navigation_mesh_transform(id:number,v:Transform3D){this.$put(id,'navTransform',v)}
  get_item_navigation_layers(id:number){return this.$tiles.get(id)?.navLayers??1}
  set_item_navigation_layers(id:number,v:number){this.$put(id,'navLayers',v>>>0)}
  get_item_shapes(id:number){return this.$tiles.get(id)?.shapes.slice()??[]}
  set_item_shapes(id:number,entries:any[]){
    const item=this.$tiles.get(id)
    if(!item)return
    const shapes=[]
    for(let i=0;i<entries.length;i+=2){
      if(i+1===entries.length&&entries.length<item.shapes.length)break
      if(entries[i])shapes.push(entries[i],entries[i+1] instanceof Transform3D?entries[i+1]:identity)
    }
    this.$put(id,'shapes',shapes)
  }
  duplicate(deep=false){
    const result=new MeshLibrary(this.$world,this.$kind)
    for(const [id,tile] of this.$tiles){
      const copy={...tile,shapes:tile.shapes.slice()}
      if(deep){
        copy.mesh=tile.mesh?tile.mesh.duplicate(true) as Mesh:null
        copy.navigation=tile.navigation?.duplicate(true)??null
        copy.shapes=copy.shapes.map(s=>s instanceof DataObject?s.duplicate(true):s)
      }
      result.$tiles.set(id,copy)
    }
    return result
  }
}

// GridMap numbers orientations by the signed local X and Y axes. The third
// axis follows from the right-handed cross product. Cache all 24 rotations.
let rotations:Basis[]|undefined
function bases(){
  if(rotations)return rotations
  const axes=[right,up,back,times(right,-1),times(up,-1),times(back,-1)]
  const x=[0,1,3,4,0,1,3,4,0,1,3,4,0,1,3,4,5,5,5,5,2,2,2,2]
  const y=[1,3,4,0,2,2,2,2,4,0,1,3,5,5,5,5,1,3,4,0,4,0,1,3]
  return rotations=x.map((a,i)=>new Basis(axes[a],axes[y[i]],cross(axes[a],axes[y[i]])))
}

// Three signed int16 coordinates fit exactly in a JavaScript number. Keep
// the same low words as the packed cells in Godot's text and binary scenes.
function key(p:Vector3i){return (p.x&65535)+(p.y&65535)*65536+(p.z&65535)*4294967296}
function cell(k:number){return new Vector3i(k<<16>>16,k>>16,(k/4294967296)<<16>>16)}
function positions(rows:Vector3i[]){return array('Array[Vector3i]',rows) as Vector3i[]}
function bit(index:number){return index>0&&index<=32?1<<(index-1):0}
type Group={cells:Set<number>,proxy?:Geometry3D,dirty:boolean}
type Octant={position:Vector3i,cells:number[]}

export class GridMap extends GridBase {
  readonly changed=new Signal(this)
  readonly cell_size_changed=new Signal<[Vector3]>(this)
  private $library:MeshLibrary|null=null
  private $size=new Vector3(2,2,2)
  private $octant=8
  private $revision=0
  readonly $cells=new Map<number,number>()
  private $groups=new Map<number,Group>()
  private $octants?:Map<number,Octant>
  private $stamp=''
  private $baked:Geometry3D[]=[]
  cell_center_x=true
  cell_center_y=true
  cell_center_z=true
  cell_scale=1
  collision_layer=1
  collision_mask=1
  collision_priority=1
  collision_visibility_mode=0
  physics_material:DataObject|null=null
  bake_navigation=false
  declare set_navigation_map:(map:RID)=>void
  declare get_navigation_map:()=>RID
  debug_show_octants=false
  debug_octant_color=white
  get mesh_library(){return this.$library}
  set mesh_library(value:MeshLibrary|null){this.$library=value;this.$stamp='';this.changed.emit()}
  get cell_size(){return this.$size}
  set cell_size(v:Vector3){
    if(!(v.x>=.001&&v.y>=.001&&v.z>=.001))return
    this.$size=v
    this.cell_size_changed.emit(v)
  }
  get cell_octant_size(){return this.$octant}
  set cell_octant_size(n:number){
    if(!Number.isInteger(n)||n<=0)return
    this.$octant=n;this.$octants=undefined
  }
  get_collision_layer_value(i:number){return !!(this.collision_layer&bit(i))}
  get_collision_mask_value(i:number){return !!(this.collision_mask&bit(i))}
  set_collision_layer_value(i:number,on:boolean){
    this.collision_layer=(on?this.collision_layer|bit(i):this.collision_layer&~bit(i))>>>0
  }
  set_collision_mask_value(i:number,on:boolean){
    this.collision_mask=(on?this.collision_mask|bit(i):this.collision_mask&~bit(i))>>>0
  }
  set gdmini_cells(data:number[]){
    this.$clearCells()
    for(let i=0;i<data.length;i+=3)this.$update((data[i]>>>0)+(data[i+1]&65535)*4294967296,data[i+2]&0x1fffff)
  }
  set baked_meshes(meshes:Mesh[]){
    this.$baked=meshes.map(mesh=>Object.assign(new Geometry3D(this.$world,'MeshInstance3D'),{mesh}))
  }
  clear_baked_meshes(){this.$baked.length=0}
  private $clearCells(){
    this.$cells.clear();this.$groups.clear()
    this.$octants=undefined;this.$revision++
  }
  clear(){this.$clearCells();this.clear_baked_meshes()}
  get_basis_with_orthogonal_index(i:number){return bases()[i]??bases()[0]}
  get_orthogonal_index_from_basis(b:Basis){
    const round=(v:number)=>v>.5?1:v<-.5?-1:0
    const axis=(v:Vector3)=>new Vector3(round(v.x),round(v.y),round(v.z))
    const orth=new Basis(axis(b.x),axis(b.y),axis(b.z))
    return Math.max(0,bases().findIndex(p=>p.equals(orth)))
  }
  local_to_map(p:Vector3){
    const s=this.$size
    return new Vector3i(Math.floor(Math.fround(p.x/s.x)),Math.floor(Math.fround(p.y/s.y)),Math.floor(Math.fround(p.z/s.z)))
  }
  map_to_local(p:Vector3i){
    const s=this.$size
    return new Vector3((p.x+(this.cell_center_x?.5:0))*s.x,(p.y+(this.cell_center_y?.5:0))*s.y,
      (p.z+(this.cell_center_z?.5:0))*s.z)
  }
  private $update(k:number,code:number){
    const old=this.$cells.get(k)
    if(old===code)return
    if(old!==undefined&&code>=0&&(old&65535)===(code&65535)){
      this.$cells.set(k,code)
      this.$groups.get(code&65535)!.dirty=true
      this.$revision++
      return
    }
    if(old!==undefined){
      const id=old&65535,g=this.$groups.get(id)!
      g.cells.delete(k);g.dirty=true
      if(!g.cells.size)this.$groups.delete(id)
    }
    if(code<0)this.$cells.delete(k)
    else{
      const id=code&65535
      let g=this.$groups.get(id)
      if(!g)this.$groups.set(id,g={cells:new Set(),dirty:true})
      g.cells.add(k);g.dirty=true
      this.$cells.set(k,code)
    }
    this.$revision++;this.$octants=undefined
  }
  set_cell_item(p:Vector3i,id:number,rotation=0){
    if(Math.max(Math.abs(p.x),Math.abs(p.y),Math.abs(p.z))>=1048576)return
    this.clear_baked_meshes()
    this.$update(key(p),id<0?-1:(id&65535)|((rotation&31)<<16))
  }
  get_cell_item(p:Vector3i){const n=this.$cells.get(key(p));return n===undefined?-1:n&65535}
  get_cell_item_orientation(p:Vector3i){return (this.$cells.get(key(p))??-1)>>16}
  get_cell_item_basis(p:Vector3i){return this.get_basis_with_orthogonal_index(this.get_cell_item_orientation(p))}
  get_used_cells(){return positions(Array.from(this.$cells.keys(),cell))}
  get_used_cells_by_item(id:number){
    const cells=[]
    for(const [k,code] of this.$cells)if((code&65535)===id)cells.push(cell(k))
    return positions(cells)
  }
  get_octant_coords_from_cell_coords(p:Vector3i){
    const n=this.$octant
    return new Vector3i(Math.floor(p.x/n),Math.floor(p.y/n),Math.floor(p.z/n))
  }
  private $sections(){
    if(this.$octants)return this.$octants
    const octants=new Map<number,Octant>()
    for(const k of this.$cells.keys()){
      const position=this.get_octant_coords_from_cell_coords(cell(k)),id=key(position)
      let section=octants.get(id)
      if(!section)octants.set(id,section={position,cells:[]})
      section.cells.push(k)
    }
    return this.$octants=octants
  }
  get_used_octants(){
    return positions(Array.from(this.$sections().values(),s=>s.position))
  }
  get_used_octants_by_item(id:number){
    const result=[]
    for(const s of this.$sections().values())if(s.cells.some(k=>(this.$cells.get(k)!&65535)===id))result.push(s.position)
    return positions(result)
  }
  get_used_cells_in_octant(p:Vector3i){
    // The 4.8 method takes a cell coordinate within the selected octant.
    const section=this.$sections().get(key(this.get_octant_coords_from_cell_coords(p)))
    return positions(section?.cells.map(cell)??[])
  }
  get_used_cells_in_octant_by_item(p:Vector3i,id:number){
    return positions(this.get_used_cells_in_octant(p).filter(c=>this.get_cell_item(c)===id))
  }
  private $bounds(box:AABB,usedOnly:boolean){
    if(!(box.size.x>0&&box.size.y>0&&box.size.z>0))return positions([])
    const a=this.get_octant_coords_from_cell_coords(this.local_to_map(box.position)),e=box.end
    const b=this.get_octant_coords_from_cell_coords(this.local_to_map(new Vector3(e.x-1e-5,e.y-1e-5,e.z-1e-5)))
    if(usedOnly){
      const points=this.get_used_octants().filter(p=>p.x>=a.x&&p.y>=a.y&&p.z>=a.z&&p.x<=b.x&&p.y<=b.y&&p.z<=b.z)
      return positions(points.sort((p,q)=>p.z-q.z||p.y-q.y||p.x-q.x))
    }
    const result=[]
    for(let z=a.z;z<=b.z;z++)for(let y=a.y;y<=b.y;y++)for(let x=a.x;x<=b.x;x++)result.push(new Vector3i(x,y,z))
    return positions(result)
  }
  get_octants_in_bounds(box:AABB){return this.$bounds(box,false)}
  get_used_octants_in_bounds(box:AABB){return this.$bounds(box,true)}
  private $settings(){
    const s=this.$size,lib=this.$library
    return [lib?.get_instance_id(),lib?.$version,s.x,s.y,s.z,this.cell_scale,
      +this.cell_center_x,+this.cell_center_y,+this.cell_center_z].join('/')
  }
  $gridVersion(){return this.$settings()+'/'+this.$revision+'/'+this.$octant}
  $poseForCell(k:number,offset:Transform3D){
    const kScale=this.cell_scale
    let b=this.get_basis_with_orthogonal_index(this.$cells.get(k)!>>16)
    if(kScale!==1)b=b.scaled(new Vector3(kScale,kScale,kScale))
    const pose=new Transform3D(b,this.map_to_local(cell(k)))
    return offset===identity?pose:pose.compose(offset)
  }
  get_meshes(){
    const lib=this.$library,result=[]
    if(lib)for(const [k,code] of this.$cells){
      const id=code&65535,mesh=lib.get_item_mesh(id)
      if(mesh)result.push(this.$poseForCell(k,lib.get_item_mesh_transform(id)),mesh)
    }
    return result
  }
  $gridBatches(){
    const world=this.global_transform,lib=this.$library,output:Geometry3D[]=[]
    if(this.$baked.length){
      for(const g of this.$baked)g.transform=world
      return this.$baked
    }
    if(!lib)return output
    const stamp=this.$settings()
    for(const [id,g] of this.$groups){
      const mesh=lib.get_item_mesh(id)
      if(!mesh)continue
      // Reusing the MultiMesh keeps static grids resident in the GPU buffer
      // cache. Moving the whole GridMap changes only the model matrix.
      const proxy=g.proxy??=new Geometry3D(this.$world,'MultiMeshInstance3D')
      if(g.dirty||stamp!==this.$stamp){
        const m:MultiMesh=proxy.multimesh??=new MultiMesh(this.$world,'MultiMesh')
        m.transform_format=1;m.mesh=mesh;m.instance_count=g.cells.size
        const offset=lib.get_item_mesh_transform(id)
        let i=0
        for(const k of g.cells)m.$poses[i++]=this.$poseForCell(k,offset)
        m.$changed()
        proxy.mesh=mesh;proxy.cast_shadow=lib.get_item_mesh_cast_shadow(id)
        g.dirty=false
      }
      proxy.transform=world
      output.push(proxy)
    }
    this.$stamp=stamp
    return output
  }
}

let ready=false
export function makeGrid(world:World,type:string){
  if(type==='MeshLibrary')return new MeshLibrary(world,type)
  if(type!=='GridMap')return
  if(!ready){
    ready=true
    accessors(GridMap,`mesh_library cell_size cell_scale cell_octant_size:get_octant_size:set_octant_size
      cell_center_x:get_center_x:set_center_x cell_center_y:get_center_y:set_center_y cell_center_z:get_center_z:set_center_z
      collision_layer collision_mask collision_priority collision_visibility_mode physics_material
      bake_navigation:is_baking_navigation debug_show_octants debug_octant_color`)
  }
  const grid=new GridMap(world,type)
  if(typeof GDMINI_SPATIAL_NAVIGATION==='undefined'||GDMINI_SPATIAL_NAVIGATION)
    watchNavigationGrid(grid)
  return grid
}

import {alive} from '../object.js'
import {Vector2,Vector3} from '../value.js'
import {AABB,Transform3D} from './math.js'
import {Node3D,SpatialNode} from './nodes.js'
import {array} from './containers.js'
import {bounds,combine,transformed,type Face} from './csg-boolean.js'
import {pathFor,primitiveFaces} from './csg-primitives.js'
import {csgMesh} from './csg-mesh.js'
import type {BakedCSG} from './csg.js'
import type {Mesh} from './resources.js'
import type {Path3D} from './path.js'

function defaults(kind:string):Record<string,any>{
  const fields={operation:0,autosmooth:false,smoothing_angle:50,snap:.001,calculate_tangents:true}
  const base={...fields,material:null,flip_faces:false}
  switch(kind){
    case 'CSGCombiner3D':return fields
    case 'CSGBox3D':return {...base,size:new Vector3(1,1,1)}
    case 'CSGSphere3D':return {...base,radius:.5,radial_segments:12,rings:6,smooth_faces:true}
    case 'CSGCylinder3D':return {...base,radius:.5,height:2,sides:8,cone:false,smooth_faces:true}
    case 'CSGTorus3D':return {...base,inner_radius:.5,outer_radius:1,sides:8,ring_sides:6,smooth_faces:true}
    case 'CSGMesh3D':return {...base,mesh:null}
    case 'CSGPolygon3D':return {...base,mode:0,depth:1,spin_degrees:360,spin_sides:8,smooth_faces:false,
      polygon:array('PackedVector2Array',[new Vector2(),new Vector2(0,1),new Vector2(1,1),new Vector2(1,0)]),
      path_node:'',path_interval_type:0,path_interval:1,path_simplify_angle:0,path_rotation:2,
      path_rotation_accurate:false,path_local:false,path_continuous_u:true,path_u_distance:1,path_joined:false}
    default:throw TypeError('Unsupported CSG constructor '+kind)
  }
}

function validate(kind:string,key:string,value:any,old:any){
  if(typeof old==='number'&&!Number.isFinite(value))throw RangeError('CSG '+key+' must be finite')
  switch(key){
    case 'radial_segments':return Math.max(4,Math.trunc(value))
    case 'rings':return Math.max(1,Math.trunc(value))
    case 'ring_sides':case 'sides':case 'spin_sides':return value<3?old:Math.trunc(value)
    case 'spin_degrees':return value<.01||value>360?old:value
    case 'radius':return kind==='CSGSphere3D'&&value<=0?old:value
    case 'depth':return value<.001?old:value
    case 'mode':case 'operation':case 'path_rotation':case 'path_interval_type':
      if(!Number.isInteger(value)||value<0||value>(key==='path_interval_type'?1:2))
        throw RangeError('Invalid CSG '+key)
      break
    case 'polygon':return array('PackedVector2Array',value.slice())
    case 'size':
      if(!(value instanceof Vector3))throw TypeError('CSGBox3D size must be a Vector3')
      break
  }
  return value
}

// A root owns the render mesh. Each operand caches a brush in its own local
// coordinates, so moving the root never requires a new set of triangles.
export class RuntimeBrush {
  private children:RuntimeBrush[]=[]
  private cache?:Face[]
  private dirty=false
  private queued=false
  private watched:unknown[]=[]
  private path?:Path3D
  private pathPose?:Transform3D
  constructor(readonly node:BakedCSG){
    const fields=defaults(node.$kind)
    for(const key of Object.keys(fields))Object.defineProperty(node,key,{
      configurable:true,enumerable:true,
      get:()=>key==='polygon'?array('PackedVector2Array',fields[key].slice()):fields[key],
      set:value=>{
        value=validate(node.$kind,key,value,fields[key])
        if(value===fields[key])return
        fields[key]=value
        this.invalidate()
      }
    })
    // All local/global pose operations ultimately write one of these
    // Node3D properties. Preserve their existing rotation/scale bookkeeping.
    for(const key of ['position','basis','rotation','scale','quaternion','visible']){
      const prop=Object.getOwnPropertyDescriptor(key==='visible'?SpatialNode.prototype:Node3D.prototype,key)!
      Object.defineProperty(node,key,{get:prop.get,configurable:true,set:v=>{
        prop.set!.call(node,v)
        this.parent()?.invalidate()
      }})
    }
  }
  private parent():RuntimeBrush|undefined{return (this.node.get_parent() as BakedCSG|null)?.$csg}
  orderChanged(){
    const next:RuntimeBrush[]=[]
    for(const node of this.node.get_children()){
      const child=(node as BakedCSG).$csg
      if(child){
        child.node.$bakedCsg=null
        next.push(child)
      }
    }
    if(next.length!==this.children.length||next.some((child,i)=>child!==this.children[i])){
      const kept=new Set(next)
      for(const prev of this.children)if(!kept.has(prev))prev.invalidate()
      this.children=next
      this.invalidate()
    }
  }
  // Called after the whole operand tree has been loaded, before _ready.
  // No script change has happened yet. Reuse the exact native result.
  seal(){
    this.dirty=false
    this.watch(false)
  }
  invalidate=()=>{
    this.dirty=true
    this.cache=undefined
    const parent=this.parent()
    if(parent){parent.invalidate();return}
    if(this.queued)return
    this.queued=true
    this.node.$world.tree.defer(()=>{
      this.queued=false
      if(this.node[alive]&&this.dirty&&this.node.is_root_shape())this.update()
    })
  }
  entered(){
    if(this.node.is_root_shape()&&!this.node.$bakedCsg)this.invalidate()
    this.watch(false)
  }
  leaving(){
    this.path?.curve_changed.disconnect(this.invalidate)
    this.path=undefined
  }
  // PrimitiveMesh regenerates its surface objects after an edit. ArrayMesh
  // can also replace individual surfaces or their materials in place.
  watch(notify=true){
    const n=this.node,mesh:Mesh|null=n.mesh
    if(mesh){
      const next:unknown[]=[]
      for(const [i,s] of mesh.get_surfaces().entries())next.push(s,mesh.surface_get_material(i))
      if(notify&&(next.length!==this.watched.length||next.some((v,i)=>v!==this.watched[i])))this.invalidate()
      this.watched=next
    }else if(this.watched.length)this.watched=[]
    if(n.mode===2||this.path){
      const path=n.mode===2?pathFor(n)??undefined:undefined
      const pose=path&&!n.path_local?path.global_transform:undefined
      if(path!==this.path||pose&&!this.pathPose?.equals(pose)){
        if(path!==this.path){
          this.leaving();this.path=path
          path?.curve_changed.connect(this.invalidate)
        }
        this.pathPose=pose
        if(notify)this.invalidate()
      }
    }
  }
  private faces():Face[]{
    if(this.cache)return this.cache
    let faces=primitiveFaces(this.node)
    for(const child of this.children)if(child.node.visible){
      const input=transformed(child.faces(),child.node.transform)
      faces=combine(faces,input,child.node.operation)
    }
    const {min,max}=bounds(faces)
    this.node.gdmini_csg_bounds=faces.length?new AABB(new Vector3(...min),
      new Vector3(max[0]-min[0],max[1]-min[1],max[2]-min[2])):new AABB()
    return this.cache=faces
  }
  collisionMesh(){
    return this.dirty||!this.node.$bakedCsg?csgMesh(this.node,this.faces()):this.node.$bakedCsg
  }
  update(){
    if(!this.node.is_root_shape())return
    this.node.$bakedCsg=csgMesh(this.node,this.faces())
    this.dirty=false
  }
}

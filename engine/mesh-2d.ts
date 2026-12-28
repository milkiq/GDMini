import {Node2D} from './canvas.js'
import {Signal} from './object.js'
import type {Affine,DrawCommand,Texture} from './ports.js'
import {Resource} from './resource.js'
import {AABB} from './space-math.js'
import {Color,Vector2,Vector3,markPacked} from './value.js'

const f=Math.fround
const maxVertices=1048576
type Surface={points:Vector2[];vertices:Vector3[];uv:Vector2[];colors:Color[];indices:number[];indexed:boolean}
type ArrayData={surfaces:{vertices:number[][];uv:number[][];colors:number[][];indices:number[]}[]}
type PlaneData={size:number[];center:number[];divisions:number[];orientation:number;flip:boolean}
function surface(vertices:Vector3[],uv:Vector2[],colors:Color[],indices:number[]):Surface{
  const indexed=indices.length>0
  if(!indexed)indices=vertices.map((_,i)=>i)
  return {vertices,points:vertices.map(v=>new Vector2(v.x,v.y)),uv,colors,indices,indexed}
}

export abstract class Mesh extends Resource {
  protected abstract geometry():Surface[]
  get_surface_count(){return this.geometry().length}
  get_aabb(){
    let l=Infinity,t=Infinity,b=Infinity,r=-Infinity,d=-Infinity,e=-Infinity
    for(const part of this.geometry())for(const {x,y,z} of part.vertices){
      l=Math.min(l,x);t=Math.min(t,y);b=Math.min(b,z)
      r=Math.max(r,x);d=Math.max(d,y);e=Math.max(e,z)
    }
    return Number.isFinite(l)?new AABB(new Vector3(l,t,b),new Vector3(r-l,d-t,e-b)):new AABB()
  }
  get_faces(){
    const faces:Vector3[]=[]
    for(const s of this.geometry())for(const index of s.indices)faces.push(s.vertices[index])
    return markPacked(faces,36)
  }
  draw(transform:Affine,out:DrawCommand[],texture:Texture|null,color:Color){
    for(const {points,indices,uv,colors} of this.geometry()){
      if(!indices.length)continue
      out.push({kind:'polygon',transform,points,color,mesh:{indices,
        texture:texture??undefined,uv:uv.length?uv:undefined,colors:colors.length?colors:undefined}})
    }
  }
}

export abstract class PrimitiveMesh extends Mesh {
  #parts?:Surface[]
  #flip=false
  get_mesh_arrays(){return this.readArrays()}
  protected abstract readArrays():unknown[]
  protected abstract build():Surface
  protected geometry(){return this.#parts??=[this.build()]}
  request_update(){this.#parts=undefined;this.changed?.emit()}
  get flip_faces(){return this.#flip}
  set flip_faces(v:boolean){if(v!==this.#flip){this.#flip=v;this.request_update()}}
  set_flip_faces(v:boolean){this.flip_faces=v}
  get_flip_faces(){return this.flip_faces}
}

export class PlaneMesh extends PrimitiveMesh {
  #size=new Vector2(2,2)
  #center=new Vector3()
  #sx=0
  #sy=0
  #face=1
  constructor(path='',data?:PlaneData){
    super(path)
    if(data){
      this.#size=new Vector2(...data.size)
      this.#center=new Vector3(...data.center)
      this.#sx=data.divisions[0];this.#sy=data.divisions[1]
      this.#face=data.orientation
      this.flip_faces=data.flip
    }
  }
  override get_class(){return 'PlaneMesh'}
  get size(){return this.#size}
  set size(v:Vector2){if(!v.equals(this.#size)){this.#size=v;this.request_update()}}
  get center_offset(){return this.#center}
  set center_offset(v:Vector3){
    if(v.x!==this.#center.x||v.y!==this.#center.y||v.z!==this.#center.z){this.#center=v;this.request_update()}
  }
  get subdivide_width(){return this.#sx}
  set subdivide_width(v:number){v=Math.max(0,Math.trunc(v));if(this.#sx!==v){this.#sx=v;this.request_update()}}
  get subdivide_depth(){return this.#sy}
  set subdivide_depth(v:number){v=Math.max(0,Math.trunc(v));if(this.#sy!==v){this.#sy=v;this.request_update()}}
  get orientation(){return this.#face}
  set orientation(v:number){
    if(!Number.isInteger(v)||v<0||v>2)throw RangeError('PlaneMesh orientation')
    if(v!==this.#face){this.#face=v;this.request_update()}
  }
  get_size(){return this.size}
  set_size(v:Vector2){this.size=v}
  get_center_offset(){return this.center_offset}
  set_center_offset(v:Vector3){this.center_offset=v}
  get_subdivide_width(){return this.subdivide_width}
  set_subdivide_width(v:number){this.subdivide_width=v}
  get_subdivide_depth(){return this.subdivide_depth}
  set_subdivide_depth(v:number){this.subdivide_depth=v}
  get_orientation(){return this.orientation}
  set_orientation(v:number){this.orientation=v}
  protected build(){
    const vertices:Vector3[]=[],uv:Vector2[]=[],indices:number[]=[]
    const w=this.#sx+1,h=this.#sy+1,c=this.#center,{x:width,y:height}=this.#size
    if(!Number.isSafeInteger(w*h)||(w+1)*(h+1)>maxVertices)throw RangeError('MESH2D_PLANE: subdivision limit')
    let y=-height*.5
    for(let j=0;j<=h;j++){
      let x=-width*.5
      for(let i=0;i<=w;i++){
        const n=vertices.length
        vertices.push(this.#face===2?new Vector3(c.x-x,c.y+y,c.z):
          this.#face===1?new Vector3(c.x-x,c.y,c.z-y):new Vector3(c.x,c.y+y,c.z+x))
        uv.push(new Vector2(1-f(i/w),1-f(j/h)))
        if(i&&j){
          const a=n-w-2,b=a+1,d=n-1
          if(this.flip_faces)indices.push(b,a,d,n,b,d)
          else indices.push(a,b,d,b,n,d)
        }
        x=f(x+width/w)
      }
      y=f(y+height/h)
    }
    return surface(vertices,uv,[],indices)
  }
  protected readArrays(){
    const {vertices,indices,uv}=this.geometry()[0],data=Array<unknown>(13).fill(null)
    // Godot reads normals and tangents back through its packed octahedral
    // representation, so some axis-aligned components are one UNORM16 step off.
    const epsilon=f(-1/65535),sign=this.flip_faces?-1:1
    const normal=this.#face===0?new Vector3(sign,0,epsilon):
      this.#face===1?new Vector3(0,sign,epsilon):this.flip_faces?new Vector3(0,0,-1):new Vector3(epsilon,epsilon,1)
    const tangent=this.#face===0?[0,0,-1,1]:[1,0,epsilon,1]
    const tangents:number[]=[]
    for(let i=0;i<vertices.length;i++)tangents.push(...tangent)
    data[0]=markPacked(vertices.slice(),36)
    data[1]=markPacked(vertices.map(()=>normal),36)
    data[2]=markPacked(tangents,32)
    data[4]=markPacked(uv.slice(),35)
    data[12]=markPacked(indices.slice(),30)
    return data
  }
  override duplicate():PlaneMesh{
    const copy:PlaneMesh=this instanceof QuadMesh?new QuadMesh():new PlaneMesh()
    copy.size=this.size;copy.center_offset=this.center_offset;copy.orientation=this.orientation
    copy.flip_faces=this.flip_faces;copy.subdivide_width=this.subdivide_width;copy.subdivide_depth=this.subdivide_depth
    return copy
  }
}

export class QuadMesh extends PlaneMesh {
  constructor(path='',data?:PlaneData){
    super(path,data)
    if(!data){this.orientation=2;this.size=new Vector2(1,1)}
  }
  override get_class(){return 'QuadMesh'}
}

export class ArrayMesh extends Mesh {
  #parts:Surface[]=[]
  constructor(path='',data?:ArrayData){
    super(path)
    if(data)for(const row of data.surfaces)this.#parts.push(surface(
      row.vertices.map(v=>new Vector3(...v)),row.uv.map(v=>new Vector2(...v)),
      row.colors.map(v=>new Color(...v)),row.indices.slice()))
  }
  override get_class(){return 'ArrayMesh'}
  protected geometry(){return this.#parts}
  add_surface_from_arrays(primitive:number,arrays:unknown[],blend:unknown[]=[],lods?:{size:number|(()=>number)},flags=0){
    const lodCount=typeof lods?.size==='function'?lods.size():lods?.size
    if(primitive!==3||arrays.length!==13||blend.length||lodCount||flags!==0||this.#parts.length>=256||
       [1,2,5,6,7,8,9,10,11].some(i=>arrays[i]!=null))
      throw RangeError('MESH2D_SURFACE: expected triangles, positions and optional UV, color and index arrays')
    const points=arrays[0],uv=arrays[4]??[],colors=arrays[3]??[],indices=arrays[12]??[]
    if(!Array.isArray(points)||!points.length||points.length>maxVertices||
       !points.every(p=>(p instanceof Vector2||p instanceof Vector3)&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&
         (!(p instanceof Vector3)||Number.isFinite(p.z)))||
       !Array.isArray(uv)||uv.length&&uv.length!==points.length||!uv.every(v=>v instanceof Vector2&&Number.isFinite(v.x)&&Number.isFinite(v.y))||
       !Array.isArray(colors)||colors.length&&colors.length!==points.length||!colors.every(c=>c instanceof Color&&[c.r,c.g,c.b,c.a].every(Number.isFinite))||
       !Array.isArray(indices)||indices.length>6*maxVertices||(indices.length||points.length)%3||
       !indices.every(i=>Number.isInteger(i)&&i>=0&&i<points.length))
      throw RangeError('MESH2D_SURFACE: invalid vertex stream or index')
    const q=(x:number)=>Math.trunc(Math.max(0,Math.min(1,x))*255)/255
    this.#parts.push(surface(points.map(v=>v instanceof Vector2?new Vector3(v.x,v.y,0):v),
      uv.slice(),colors.map(c=>new Color(q(c.r),q(c.g),q(c.b),q(c.a))),indices.slice()))
    this.changed?.emit()
  }
  clear_surfaces(){this.#parts=[];this.changed?.emit()}
  surface_remove(i:number){if(this.#parts[i]){this.#parts.splice(i,1);this.changed?.emit()}}
  surface_get_array_len(i:number){return this.#parts[i]?.vertices.length??-1}
  surface_get_array_index_len(i:number){const s=this.#parts[i];return s?s.indexed?s.indices.length:0:-1}
  surface_get_primitive_type(i:number){return this.#parts[i]?3:0}
  override duplicate(){
    const copy=new ArrayMesh()
    copy.#parts=this.#parts.slice()
    return copy
  }
}

export class MeshCanvasItem extends Node2D {
  readonly texture_changed=new Signal(this)
  #texture:Texture|null=null
  get texture(){return this.#texture}
  set texture(v:Texture|null){if(v!==this.#texture){this.#texture=v;this.texture_changed.emit()}}
  get_texture(){return this.texture}
  set_texture(v:Texture|null){this.texture=v}
}
export class MeshInstance2D extends MeshCanvasItem {
  mesh:Mesh|null=null
  get_mesh(){return this.mesh}
  set_mesh(mesh:Mesh|null){this.mesh=mesh}
  override drawCommands(transform:Affine,out:DrawCommand[]){
    this.mesh?.draw(transform,out,this.texture,new Color(1,1,1))
  }
}

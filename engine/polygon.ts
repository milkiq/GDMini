import {Node2D} from './canvas.js'
import {Vector2,Color,markPacked} from './value.js'
import {triangulate,type Mesh} from './triangulate.js'
import {skinVertices,type BoneWeights} from './polygon-skin.js'
import type {Affine,DrawCommand,Texture,TriangleMesh} from './ports.js'
declare const GDMINI_POLYGON_MESH:boolean
declare const GDMINI_POLYGON_SKIN2D:boolean

class SimplePolygon extends Node2D {
  color=new Color(1,1,1)
  offset=new Vector2()
  polygon:Vector2[]=[]
  protected coords:Vector2[]=[]
  get uv(){return markPacked(this.coords.slice(),35)}
  set uv(value:Vector2[]){this.coords=value.slice()}
  get_uv(){return this.uv}
  set_uv(value:Vector2[]){this.uv=value}
  get_polygon(){return markPacked(this.polygon.slice(),35)}
  set_polygon(points:Vector2[]){this.polygon=points.slice()}
  get_color(){return this.color}
  set_color(v:Color){this.color=v}
  get_offset(){return this.offset}
  set_offset(v:Vector2){this.offset=v}
  protected vertices(){
    const {x,y}=this.offset
    return x||y?this.polygon.map(p=>p.plus(this.offset)):this.polygon
  }
  drawCommands(transform:Affine,out:DrawCommand[]){
    if(this.polygon.length>=3)out.push({kind:'polygon',points:this.vertices(),color:this.color,transform,
      ...(this.coords.length===this.polygon.length?{uv:this.coords}:{})})
  }
}

// Connect the lowest vertex to the expanded border with a narrow slit, so
// the ear clipper can triangulate the outside with either contour winding.
function outside(points:Vector2[],border:number){
  let first=0,l=Infinity,r=-Infinity,t=Infinity,b=-Infinity,winding=0
  for(let i=0;i<points.length;i++){
    const a=points[i],next=points[(i+1)%points.length]
    l=Math.min(l,a.x);r=Math.max(r,a.x);t=Math.min(t,a.y)
    if(a.y>b){b=a.y;first=i}
    winding+=a.x*next.y-next.x*a.y
  }
  const edge=points[first],x=edge.x,y=edge.y,dx=Math.max(.00001,Math.abs(x)*2e-7)
  const v=(a:number,b:number)=>new Vector2(a,b)
  const loop=[v(x,y+border),v(r+border,b+border),v(r+border,t-border),v(l-border,t-border),
    v(l-border,b+border),v(x-dx,y+border),v(x-dx,y)]
  const copy=points.slice()
  copy.splice(first,1,...(winding<0?[...loop.reverse(),edge]:[edge,...loop]))
  return copy
}

class MeshPolygon extends SimplePolygon {
  protected get hasSkin(){return false}
  protected deform(points:Vector2[]){return points}
  texture:Texture|null=null
  texture_offset=new Vector2()
  texture_scale=new Vector2(1,1)
  texture_rotation=0
  antialiased=false
  invert_enabled=false
  invert_border=100
  internal_vertex_count=0
  #colors:Color[]=[]
  #faces:number[][]=[]
  #previous?:Mesh
  get vertex_colors(){return markPacked(this.#colors.slice(),37)}
  set vertex_colors(v:Color[]){this.#colors=v.slice()}
  get polygons(){return this.#faces.map(f=>markPacked(f.slice(),30))}
  set polygons(value:number[][]){this.#faces=value.map(face=>face.slice())}
  get_vertex_colors(){return this.vertex_colors}
  set_vertex_colors(value:Color[]){this.vertex_colors=value}
  get_polygons(){return this.polygons}
  set_polygons(value:number[][]){this.polygons=value}
  get_texture(){return this.texture}
  set_texture(v:Texture|null){this.texture=v}
  get_texture_scale(){return this.texture_scale}
  set_texture_scale(v:Vector2){this.texture_scale=v}
  get_texture_offset(){return this.texture_offset}
  set_texture_offset(v:Vector2){this.texture_offset=v}
  get_texture_rotation(){return this.texture_rotation}
  set_texture_rotation(v:number){this.texture_rotation=v}
  get_invert_enabled(){return this.invert_enabled}
  set_invert_enabled(v:boolean){this.invert_enabled=v}
  get_invert_border(){return this.invert_border}
  set_invert_border(v:number){this.invert_border=v}
  set_antialiased(v:boolean){this.antialiased=v}
  get_antialiased(){return this.antialiased}
  get_internal_vertex_count(){return this.internal_vertex_count}
  set_internal_vertex_count(v:number){this.internal_vertex_count=v}
  #triangles(points:Vector2[]):number[]{
    if(!this.#faces.length||this.invert_enabled){
      this.#previous=triangulate(points,this.#previous)
      return this.#previous.indices
    }
    const indices:number[]=[]
    for(const face of this.#faces){
      if(face.length<3)continue
      if(!face.every(i=>Number.isInteger(i)&&i>=0&&i<points.length))throw RangeError('Invalid Polygon2D face index')
      for(const i of triangulate(face.map(k=>points[k])).indices)indices.push(face[i])
    }
    return indices
  }
  override drawCommands(transform:Affine,out:DrawCommand[]){
    const tex=this.texture
    const skin=(typeof GDMINI_POLYGON_SKIN2D==='undefined'||GDMINI_POLYGON_SKIN2D)&&this.hasSkin&&!this.invert_enabled
    if(!skin&&!tex&&!this.#colors.length&&!this.#faces.length&&!this.invert_enabled&&!this.internal_vertex_count)
      return super.drawCommands(transform,out)
    let points=this.vertices()
    if((this.invert_enabled||!this.#faces.length)&&this.internal_vertex_count>0)
      points=points.slice(0,Math.max(0,points.length-this.internal_vertex_count))
    if(points.length<3)return
    if(this.invert_enabled)points=outside(points,this.invert_border)
    const mesh:TriangleMesh={indices:this.#triangles(points)}
    if(!mesh.indices.length)return
    if(this.#colors.length===points.length)mesh.colors=this.#colors
    if(tex&&tex.width&&tex.height){
      const c=Math.cos(this.texture_rotation),s=Math.sin(this.texture_rotation)
      const {x,y}=this.texture_offset,k=this.texture_scale
      mesh.texture=tex
      mesh.uv=(this.coords.length===points.length?this.coords:points).map(p=>
        new Vector2((c*p.x-s*p.y+x)*k.x/tex.width,(s*p.x+c*p.y+y)*k.y/tex.height))
    }else if(this.coords.length===points.length)mesh.uv=this.coords
    // The bind mesh determines indices and UVs, including when animation
    // causes triangles to fold over or changes the winding of the contour.
    if(skin)points=this.deform(points)
    out.push({kind:'polygon',transform,points,mesh,color:mesh.colors?new Color(1,1,1):this.color})
  }
}
class SkinnedPolygon extends MeshPolygon {
  private readonly bindings:BoneWeights[]=[]
  skeleton=''
  protected override get hasSkin(){return !!this.skeleton&&this.bindings.length>0}
  protected override deform(points:Vector2[]){return skinVertices(this,this.skeleton,this.bindings,points)}
  get_skeleton(){return this.skeleton}
  set_skeleton(path:string){this.skeleton=path}
  get bones(){return this.bindings.flatMap(({path,weights})=>[path,markPacked(weights.slice(),32)])}
  set bones(v:(string|number[])[]){
    if(v.length%2)return
    this.clear_bones()
    for(let i=0;i<v.length;i+=2)this.add_bone(String(v[i]),v[i+1] as number[])
  }
  add_bone(path:string,weights:number[]){this.bindings.push({path,weights:weights.map(Math.fround)})}
  get_bone_count(){return this.bindings.length}
  get_bone_path(i:number){return this.bindings[i]?.path??''}
  get_bone_weights(i:number){return markPacked(this.bindings[i]?.weights.slice()??[],32)}
  erase_bone(i:number){if(this.bindings[i])this.bindings.splice(i,1)}
  clear_bones(){this.bindings.length=0}
  set_bone_path(i:number,path:string){if(this.bindings[i])this.bindings[i].path=path}
  set_bone_weights(i:number,v:number[]){if(this.bindings[i])this.bindings[i].weights=v.map(Math.fround)}
}
const PolygonBase=(typeof GDMINI_POLYGON_SKIN2D==='undefined'||GDMINI_POLYGON_SKIN2D?SkinnedPolygon:
  typeof GDMINI_POLYGON_MESH==='undefined'||GDMINI_POLYGON_MESH?MeshPolygon:SimplePolygon) as typeof SkinnedPolygon
export class Polygon2D extends PolygonBase {}

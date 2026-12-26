import {GDObject} from '../object.js'
import {Vector2,Vector2i,Vector3,Color,Rect2,Rect2i} from '../value.js'
import {Transform2D} from '../affine.js'
import {RandomStream, randf_range} from '../random.js'
import {Transform3D,lerp,plus} from './math.js'
import {fromJSON} from './containers.js'
import {shaderSource} from './shader.js'
import type {World} from './contracts.js'

const white=new Color(1,1,1)
export class DataObject extends GDObject {
  [key:string]:any
  resource_path=''
  constructor(readonly $world:World,readonly $kind:string){super()}
  tr(key:string){return this.$world.tr(key)}
  duplicate(deep=false):DataObject{
    const copy=this.$world.makeNative(this.$kind)
    for(const key of Object.keys(this))if(!key.startsWith('$')&&key!=='resource_path'){
      const v=this[key]
      copy[key]=deep&&v instanceof DataObject?v.duplicate(true):v
    }
    return copy
  }
}

export class Material extends DataObject {
  shader:any=null
  albedo_color=white
  albedo_texture:any=null
  render_priority=0
  cull_mode=0
  shading_mode=1
  transparency=0
  no_depth_test=false
  metallic=0
  roughness=1
  $params:Record<string,any>=Object.create(null)
  set_shader_parameter(key:string,value:any){if(value==null)delete this.$params[key];else this.$params[key]=value}
  get_shader_parameter(key:string){
    return this.$params[key]??(this.shader?.code?shaderSource(this.shader.code).uniforms.get(key)?.value:null)??null
  }
  _getAnimationParameter(key:string){return this.get_shader_parameter(key.slice(17))}
  _setAnimationParameter(key:string,value:any){this.set_shader_parameter(key.slice(17),value)}
  duplicate(deep=false){
    const m=super.duplicate(deep) as Material
    Object.assign(m.$params,this.$params)
    return m
  }
}

export interface Surface {
  0:number[]
  1?:number[]
  3?:number[]
  4?:number[]
  5?:number[]
  12?:number[]
  material?:Material
}
function flat(data:any[]|undefined,channels:string){
  if(!data?.length)return undefined
  const values:number[]=[]
  for(const v of data)for(const k of channels)values.push(v[k]??0)
  return values
}
export function quad(width=1,height=1,plane=false,offset=new Vector3()):Surface{
  const a=width/2,b=height/2
  const positions=plane?[-a,0,-b,a,0,-b,-a,0,b,a,0,b]:[-a,b,0,a,b,0,-a,-b,0,a,-b,0]
  return {0:positions.map((v,i)=>v+[offset.x,offset.y,offset.z][i%3]),
    1:plane?[0,1,0,0,1,0,0,1,0,0,1,0]:[0,0,1,0,0,1,0,0,1,0,0,1],
    4:[0,0,1,0,0,1,1,1],12:[0,1,2,1,3,2]}
}
function sphere(radius:number,height:number,sides:number,rings:number):Surface{
  const p:number[]=[],uv:number[]=[],norm:number[]=[],ix:number[]=[]
  for(let i=0;i<=rings+1;i++){
    const v=i/(rings+1),theta=Math.PI*v, r=Math.sin(theta)
    for(let j=0;j<=sides;j++){
      const u=j/sides,angle=2*Math.PI*u
      const x=-Math.sin(angle)*r,y=Math.cos(theta),z=Math.cos(angle)*r
      p.push(radius*x,height/2*y,radius*z)
      norm.push(x,y,z);uv.push(u,v)
      if(j<sides&&i<=rings){
        const a=i*(sides+1)+j,b=a+sides+1
        ix.push(a,b,a+1,a+1,b,b+1)
      }
    }
  }
  return {0:p,1:norm,4:uv,12:ix}
}
export class Mesh extends DataObject {
  surfaces:Surface[]=[]
  material:Material|null=null
  size:any=this.$kind==='BoxMesh'?new Vector3(1,1,1):this.$kind==='PlaneMesh'?new Vector2(2,2):new Vector2(1,1)
  center_offset=new Vector3()
  height=1
  radius=.5
  rings=32
  radial_segments=64
  private $key=''
  private $shape(){
    const {x,y,z}=this.size,o=this.center_offset
    return [x,y,z,o.x,o.y,o.z,this.height,this.radius,this.radial_segments,this.rings].join()
  }
  loadSurfaces(surfaces:Surface[]){
    this.surfaces=surfaces
    this.$key=this.$shape()
  }
  get_surfaces(){
    if(this.$kind==='ArrayMesh')return this.surfaces
    const {x,y,z}=this.size,o=this.center_offset
    const key=this.$shape()
    if(this.$key===key)return this.surfaces
    this.$key=key
    if(this.$kind==='SphereMesh')this.surfaces=[sphere(this.radius,this.height,this.radial_segments,this.rings)]
    else if(this.$kind==='BoxMesh'){
      const pos:number[]=[],nor:number[]=[],uv:number[]=[],indices:number[]=[]
      for(let face=0;face<6;face++){
        const j=face%3,k=(j+1)%3,l=(j+2)%3,side=face<3?1:-1,size=[x,y,z]
        for(let i=0;i<4;i++){
          const a=[0,0,0],n=[0,0,0]
          n[j]=side;a[j]=side*size[j]/2;a[k]=(i%2-.5)*size[k]*side;a[l]=(.5-(i>>1))*size[l]
          pos.push(...a);nor.push(...n);uv.push(i%2,i>>1)
        }
        for(const i of [0,1,2,1,3,2])indices.push(face*4+i)
      }
      this.surfaces=[{0:pos,1:nor,4:uv,12:indices}]
    }else this.surfaces=[quad(x,y,this.$kind==='PlaneMesh',o)]
    return this.surfaces
  }
  get_surface_count(){return this.get_surfaces().length}
  surface_get_material(i:number){return this.get_surfaces()[i]?.material??this.material}
  surface_set_material(i:number,m:Material){this.get_surfaces()[i].material=m}
  clear_surfaces(){this.surfaces=[]}
  add_surface_from_arrays(primitive:number,data:any[]){
    if(primitive!==3||!data[0]?.length)throw TypeError('Expected triangle mesh arrays')
    this.surfaces.push({0:flat(data[0],'xyz')!,1:flat(data[1],'xyz'),3:flat(data[3],'rgba'),
      4:flat(data[4],'xy'),5:flat(data[5],'xy'),12:data[12]?.slice()})
  }
}
export class SurfaceTool extends DataObject {
  private $data:any[][]=[]
  private $strip=false
  private $uv=new Vector2()
  private $uv2=new Vector2()
  private $normal=new Vector3(0,0,1)
  private $color=white
  begin(primitive:number){
    if(primitive!==3&&primitive!==4)throw TypeError('SurfaceTool needs triangles or a triangle strip')
    this.$strip=primitive===4
    this.$data=Array.from({length:13},()=>[])
  }
  add_index(i:number){this.$data[12].push(i)}
  set_uv(v:Vector2){this.$uv=v}
  set_uv2(v:Vector2){this.$uv2=v}
  set_normal(v:Vector3){this.$normal=v}
  set_color(v:Color){this.$color=v}
  add_vertex(v:Vector3){
    const d=this.$data
    d[0].push(v);d[1].push(this.$normal);d[3].push(this.$color);d[4].push(this.$uv);d[5].push(this.$uv2)
  }
  commit(target?:Mesh){
    const mesh=target??new Mesh(this.$world,'ArrayMesh')
    if(this.$strip){
      const order=this.$data[12].length?this.$data[12]:this.$data[0].map((_,i)=>i)
      const indices:number[]=[]
      for(let i=2;i<order.length;i++)indices.push(order[i-2+(i&1)],order[i-1-(i&1)],order[i])
      this.$data[12]=indices
    }
    mesh.add_surface_from_arrays(3,this.$data)
    return mesh
  }
}
export class MultiMesh extends DataObject {
  transform_format=0
  visible_instance_count=-1
  use_colors=false
  use_custom_data=false
  mesh:Mesh|null=null
  $poses:(Transform2D|Transform3D)[]=[]
  $colors:Color[]=[]
  $custom:Color[]=[]
  get instance_count(){return this.$poses.length}
  set instance_count(n:number){
    this.$poses=Array(n).fill(this.transform_format?new Transform3D():new Transform2D())
    this.$colors=Array(n).fill(white)
    this.$custom=Array(n).fill(new Color(0,0,0,0))
  }
  set_instance_transform(i:number,t:Transform3D){this.$poses[i]=t}
  set_instance_transform_2d(i:number,t:Transform2D){this.$poses[i]=t}
  set_instance_color(i:number,c:Color){this.$colors[i]=c}
  set_instance_custom_data(i:number,c:Color){this.$custom[i]=c}
}

export class Curve3D extends DataObject {
  private $points:{p:Vector3,left:Vector3,right:Vector3}[]=[]
  get point_count(){return this.$points.length}
  add_point(p:Vector3,left=new Vector3(),right=new Vector3(),at=-1){
    this.$points.splice(at<0?this.point_count:at,0,{p,left,right})
  }
  clear_points(){this.$points=[]}
  get_point_position(i:number){return this.$points[i].p}
  set_point_in(i:number,v:Vector3){this.$points[i].left=v}
  set_point_out(i:number,v:Vector3){this.$points[i].right=v}
  sample(i:number,t:number){
    const a=this.$points[i],b=this.$points[i+1]
    if(!b)return a.p
    const x=plus(a.p,a.right),y=plus(b.p,b.left),middle=lerp(x,y,t)
    return lerp(lerp(lerp(a.p,x,t),middle,t),lerp(middle,lerp(y,b.p,t),t),t)
  }
}

export class BitmapImage extends DataObject {
  $canvas:any
  $width=0
  $height=0
  private $pixels:any
  private $dirty=false
  init(w:number,h:number,source?:any){
    this.$width=w;this.$height=h
    this.$canvas=this.$world.host.surface?.(w,h)
    if(this.$canvas&&source){
      const ctx=this.$canvas.getContext('2d')
      if(source.rgba8){
        const copy=ctx.createImageData(w,h)
        copy.data.set(source.rgba8)
        ctx.putImageData(copy,0,0)
      }else ctx.drawImage(source,0,0,w,h)
    }
    return this
  }
  get_width(){return this.$width}
  get_height(){return this.$height}
  get_size(){return new Vector2i(this.$width,this.$height)}
  is_empty(){return !(this.$width&&this.$height)}
  is_compressed(){return false}
  decompress(){return 0}
  get_format(){return 5}
  convert(format:number){if(format!==5)throw Error('Expected an RGBA8 image')}
  generate_mipmaps(){return 0} // The WebGL texture upload generates its mip chain.
  private $data(){
    return (this.$pixels??=this.$canvas?.getContext('2d').getImageData(0,0,this.$width,this.$height)??
      {data:new Uint8ClampedArray(this.$width*this.$height*4)}).data
  }
  pixels(){
    if(this.$dirty&&this.$canvas)this.$canvas.getContext('2d').putImageData(this.$pixels,0,0)
    this.$dirty=false
    return this.$canvas
  }
  get_pixel(x:number,y:number){
    const a=this.$data(),i=4*(Math.trunc(x)+this.$width*Math.trunc(y))
    return new Color(a[i]/255,a[i+1]/255,a[i+2]/255,a[i+3]/255)
  }
  get_pixelv(p:Vector2i){return this.get_pixel(p.x,p.y)}
  set_pixel(x:number,y:number,c:Color){
    const a=this.$data(),i=4*(Math.trunc(x)+this.$width*Math.trunc(y))
    a[i]=c.r*255;a[i+1]=c.g*255;a[i+2]=c.b*255;a[i+3]=c.a*255;this.$dirty=true
  }
  get_region(rect:Rect2i){
    const out=new BitmapImage(this.$world,'Image').init(rect.size.x,rect.size.y)
    out.blit_rect(this,rect,new Vector2i())
    return out
  }
  blit_rect(image:BitmapImage,rect:Rect2i,pos:Vector2i){
    const source=image.pixels(),ctx=this.pixels()?.getContext('2d')
    if(source&&ctx){
      const {x:w,y:h}=rect.size
      ctx.clearRect(pos.x,pos.y,w,h)
      ctx.drawImage(source,rect.position.x,rect.position.y,w,h,pos.x,pos.y,w,h)
      this.$pixels=undefined
    }
  }
  resize(w:number,h:number){
    const source=this.pixels()
    this.$pixels=undefined
    this.init(w,h,source)
  }
}

export class Texture extends DataObject {
  width=0
  height=0
  file=''
  alpha_file?:string
  atlas?:Texture
  region=new Rect2()
  $image?:any
  get_width(){return this.region.size.x||this.width||this.atlas?.width||0}
  get_height(){return this.region.size.y||this.height||this.atlas?.height||0}
  get_size(){return new Vector2(this.get_width(),this.get_height())}
  source():any{return this.$image??this.atlas?.source()??this.$world.host.image?.(this.file,this.alpha_file)}
  get_image():BitmapImage{
    const image=new BitmapImage(this.$world,'Image')
    if(this.atlas)return this.atlas.get_image().get_region(new Rect2i(
      new Vector2i(this.region.position.x,this.region.position.y),new Vector2i(this.get_width(),this.get_height())))
    return image.init(this.width,this.height,this.source())
  }
  static fromImage(image:BitmapImage){
    const out=new Texture(image.$world,'ImageTexture')
    out.width=image.get_width();out.height=image.get_height();out.$image=image.pixels()
    return out
  }
}
export class BitMap extends DataObject {
  private $image?:BitmapImage
  private $alpha=.1
  create_from_image_alpha(image:BitmapImage,alpha=.1){this.$image=image;this.$alpha=alpha}
  get_bitv(p:Vector2i){return !!this.$image&&this.$image.get_pixelv(p).a>this.$alpha}
}
export class Style extends DataObject {
  bg_color=white
  modulate_color=white
  border_color=white
  draw_center=true
  shadow_size=0
  shadow_offset=new Vector2()
  shadow_color=new Color(0,0,0,.6)
  constructor(world:World,type:string){
    super(world,type)
    this.set_content_margin_all(-1);this.set_border_width_all(0);this.set_corner_radius_all(0)
    for(const side of ['left','top','right','bottom'])this['texture_margin_'+side]=0
  }
  set_content_margin_all(k:number){for(const side of ['left','top','right','bottom'])this['content_margin_'+side]=k}
  set_border_width_all(k:number){for(const side of ['left','top','right','bottom'])this['border_width_'+side]=k}
  set_corner_radius_all(k:number){for(const side of ['top_left','top_right','bottom_left','bottom_right'])this['corner_radius_'+side]=k}
}
export class Theme extends DataObject {
  $styles:Record<string,Style>=Object.create(null)
  $colors:Record<string,Color>=Object.create(null)
  $sounds:Record<string,DataObject>=Object.create(null)
  default_font_size=16
  set_color(key:string,type:string,value:Color){this.$colors[type+'/'+key]=value}
  set_stylebox(key:string,type:string,value:Style){this.$styles[type+'/'+key]=value}
  set_sound(key:string,type:string,value:DataObject){this.$sounds[type+'/'+key]=value}
}
export class Font extends DataObject {
  get_string_size(text:string,_align=0,width=-1,size=16){
    const w=this.$world.host.measure?.(text,size)??Array.from(text).reduce((n,c)=>n+(c.charCodeAt(0)>255?1:.6)*size,0)
    return new Vector2(width>0?Math.min(w,width):w,Math.ceil(size*1.22))
  }
  get_multiline_string_size(text:string,align=0,width=-1,size=16){
    const rows=text.split('\n').map(line=>this.get_string_size(line,align,-1,size))
    return new Vector2(Math.min(width>0?width:Infinity,Math.max(...rows.map(r=>r.x))),
      rows.reduce((h,r)=>h+r.y*(width>0?Math.max(1,Math.ceil(r.x/width)):1),0))
  }
}
export class RandomGenerator extends DataObject {
  private $stream=new RandomStream()
  private $seed=0
  get seed(){return this.$seed}
  set seed(v:number){this.$seed=v;this.$stream.seed(v)}
  randf(){return this.$stream.randf()}
  randf_range(a:number,b:number){return randf_range(this.$stream,a,b)}
  randi(){return this.$stream.randi()}
  randi_range(a:number,b:number){return this.$stream.randi_range(a,b)}
}
export class JsonReader extends DataObject {
  data:any
  parse(text:string){
    try{this.data=fromJSON(JSON.parse(text));return 0}catch{return 43}
  }
}

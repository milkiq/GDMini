import {GDObject,translator} from '../object.js'
import {ResourceParent,cloneResourceInfo} from '../resource.js'
import {Vector2,Vector2i,Vector3,Color,Rect2i} from '../value.js'
import {InstanceRandom} from '../random.js'
import {AABB} from './math.js'
import {array} from './containers.js'
import {primitive} from './primitives.js'
import {shaderSource} from './shader.js'
import {accessors} from './accessors.js'
import type {World} from './contracts.js'
import {copyResource,type Mapper,type Remember} from '../deep-copy.js'
declare const GDMINI_TRANSLATION:boolean
declare const GDMINI_SPATIAL_ENVIRONMENT:boolean

export const white=new Color(1,1,1)
export class DataObject extends ResourceParent {
  [key:string]:any
  resource_path=''
  constructor(readonly $world:World,readonly $kind:string){
    super()
    if(typeof GDMINI_TRANSLATION==='undefined'||GDMINI_TRANSLATION)this[translator]=$world.translation
  }
  [copyResource](map:Mapper,remember:Remember){
    const script=this.get_script?.() as any
    if(!script)return this.duplicate(false)
    const copy=script.new()
    remember(copy)
    cloneResourceInfo(this,copy)
    for(const meta of script.$chain)for(const key of meta.storage??[])copy.$fields[key]=map(this.$fields[key])
    return copy
  }
  duplicate(deep=false):DataObject{
    const copy=this.$world.makeNative(this.$kind)
    for(const key of Object.keys(this))if(!key.startsWith('$')&&key!=='resource_path'){
      const v=this[key]
      copy[key]=deep&&v instanceof DataObject?v.duplicate(true):v
    }
    return copy
  }
}

// Enum values are ClassDB's BaseMaterial3D indices. Unsupported slots fail
// explicitly so scripts can't accidentally set a different map or flag.
const textureNames=['albedo_texture','metallic_texture','roughness_texture','emission_texture',
  'normal_texture','rim_texture','clearcoat_texture','','ao_texture','','','','','backlight_texture',
  '','','','orm_texture']
const featureNames=['emission_enabled','normal_enabled','rim_enabled','clearcoat_enabled','',
  'ao_enabled','','','','backlight_enabled']
const flagNames=['no_depth_test','vertex_color_use_as_albedo','vertex_color_is_srgb','use_point_size',
  'fixed_size','billboard_keep_scale','','','','','ao_on_uv2','emission_on_uv2','',
  'disable_receive_shadows','disable_ambient_light','','texture_repeat','','','','','disable_fog']
function slot(fields:string[],i:number){
  if(!Number.isInteger(i)||!fields[i])throw RangeError('Unsupported BaseMaterial3D slot '+i)
  return fields[i]
}
export class Material extends DataObject {
  shader:any=null
  next_pass:Material|null=null
  albedo_color=white
  albedo_texture:any=null
  vertex_color_use_as_albedo=false
  vertex_color_is_srgb=false
  render_priority=0
  cull_mode=0
  shading_mode=1
  blend_mode=0
  depth_draw_mode=0
  depth_test=0
  diffuse_mode=0
  specular_mode=0
  transparency=0
  alpha_scissor_threshold=.5
  alpha_hash_scale=1
  no_depth_test=false
  disable_receive_shadows=false
  disable_ambient_light=false
  disable_fog=false
  texture_filter=3
  texture_repeat=true
  uv1_scale=new Vector3(1,1,1)
  uv1_offset=new Vector3()
  uv2_scale=new Vector3(1,1,1)
  uv2_offset=new Vector3()
  billboard_mode=0
  billboard_keep_scale=false
  particles_anim_h_frames=1
  particles_anim_v_frames=1
  particles_anim_loop=false
  fixed_size=false
  use_point_size=false
  point_size=1
  grow=false
  grow_amount=0
  metallic=0
  metallic_specular=.5
  metallic_texture_channel=0
  roughness=1
  roughness_texture_channel=0
  ao_enabled=false
  ao_texture_channel=0
  ao_on_uv2=false
  ao_light_affect=0
  emission_enabled=false
  emission=new Color()
  emission_energy_multiplier=1
  emission_operator=0
  emission_on_uv2=false
  normal_enabled=false
  normal_scale=1
  rim_enabled=false
  rim=1
  rim_tint=.5
  backlight_enabled=false
  backlight=new Color()
  clearcoat_enabled=false
  clearcoat=1
  clearcoat_roughness=.5
  $params:Record<string,any>=Object.create(null)
  constructor(world:World,type:string){
    super(world,type)
    for(const name of textureNames)if(name)this[name]=null
  }
  get_texture(i:number){return this[slot(textureNames,i)]}
  set_texture(i:number,texture:Texture|null){this[slot(textureNames,i)]=texture}
  get_feature(i:number){return this[slot(featureNames,i)]}
  set_feature(i:number,enabled:boolean){this[slot(featureNames,i)]=enabled}
  get_flag(i:number){return this[slot(flagNames,i)]}
  set_flag(i:number,enabled:boolean){this[slot(flagNames,i)]=enabled}
  get_albedo(){return this.albedo_color}
  set_albedo(c:Color){this.albedo_color=c}
  get_specular(){return this.metallic_specular}
  set_specular(k:number){this.metallic_specular=k}
  get_grow(){return this.grow_amount}
  set_grow(k:number){this.grow_amount=k}
  set_grow_enabled(on:boolean){this.grow=on}
  is_grow_enabled(){return this.grow}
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

accessors(Material,`shader next_pass render_priority transparency shading_mode metallic roughness
  emission emission_energy_multiplier emission_operator normal_scale rim rim_tint clearcoat clearcoat_roughness
  backlight point_size blend_mode depth_draw_mode depth_test cull_mode diffuse_mode specular_mode texture_filter
  uv1_scale uv1_offset uv2_scale uv2_offset billboard_mode particles_anim_h_frames particles_anim_v_frames
  particles_anim_loop:get_particles_anim_loop ao_light_affect alpha_scissor_threshold
  alpha_hash_scale metallic_texture_channel roughness_texture_channel ao_texture_channel`)

export class Environment extends DataObject {
  background_mode=0
  background_color=new Color()
  background_energy_multiplier=1
  ambient_light_source=0
  ambient_light_color=new Color()
  ambient_light_energy=1
  tonemap_mode=0
  tonemap_white=1
  tonemap_exposure=1
  tonemap_agx_white=16.29
  tonemap_agx_contrast=1.25
  fog_enabled=false
  fog_mode=0
  fog_sky_affect=1
  fog_aerial_perspective=0
  fog_light_color=new Color(.518,.553,.608)
  fog_light_energy=1
  fog_sun_scatter=0
  fog_density=.01
  fog_height=0
  fog_height_density=0
  fog_depth_curve=1
  fog_depth_begin=10
  fog_depth_end=100
}
if(typeof GDMINI_SPATIAL_ENVIRONMENT==='undefined'||GDMINI_SPATIAL_ENVIRONMENT)
  accessors(Environment,`background_mode:get_background:set_background background_color:get_bg_color:set_bg_color
  background_energy_multiplier:get_bg_energy_multiplier:set_bg_energy_multiplier
  ambient_light_source:get_ambient_source:set_ambient_source ambient_light_color ambient_light_energy
  tonemap_mode:get_tonemapper:set_tonemapper tonemap_white tonemap_exposure tonemap_agx_white tonemap_agx_contrast
  fog_enabled:is_fog_enabled fog_mode fog_light_color fog_light_energy fog_sun_scatter
  fog_sky_affect fog_aerial_perspective fog_density fog_height fog_height_density fog_depth_curve fog_depth_begin fog_depth_end`)

export interface Surface {
  0:number[]
  1?:number[]
  2?:number[]
  3?:number[]
  4?:number[]
  5?:number[]
  10?:number[]
  11?:number[]
  12?:number[]
  morph0?:number[]
  morph1?:number[]
  morph2?:number[]
  streamVersion?:number
  material?:Material
  primitive?:number
  name?:string
}
export function flat(data:any[]|undefined,channels:string){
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
export function unpack(s:Surface){
  const data:any[]=Array(13).fill(null)
  for(const slot of [0,1,3,4,5] as const){
    const values=s[slot]
    if(!values?.length)continue
    const entries:any[]=[]
    if(slot===4||slot===5){
      for(let i=0;i<values.length;i+=2)entries.push(new Vector2(values[i],values[i+1]))
      data[slot]=array('PackedVector2Array',entries)
    }else if(slot===3){
      for(let i=0;i<values.length;i+=4)entries.push(new Color(values[i],values[i+1],values[i+2],values[i+3]))
      data[slot]=array('PackedColorArray',entries)
    }else{
      for(let i=0;i<values.length;i+=3)entries.push(new Vector3(values[i],values[i+1],values[i+2]))
      data[slot]=array('PackedVector3Array',entries)
    }
  }
  if(s[2]?.length)data[2]=array('PackedFloat32Array',s[2].slice())
  if(s[10]?.length)data[10]=array('PackedInt32Array',s[10].slice())
  if(s[11]?.length)data[11]=array('PackedFloat32Array',s[11].slice())
  if(s[12]?.length)data[12]=array('PackedInt32Array',s[12].slice())
  return data
}
export function meshBounds(surfaces:Surface[]){
  let x=Infinity,y=Infinity,z=Infinity,ex=-Infinity,ey=-Infinity,ez=-Infinity
  for(const s of surfaces){
    const p=s[0]
    for(let i=0;i<p.length;i+=3){
      x=Math.min(x,p[i]);y=Math.min(y,p[i+1]);z=Math.min(z,p[i+2])
      ex=Math.max(ex,p[i]);ey=Math.max(ey,p[i+1]);ez=Math.max(ez,p[i+2])
    }
  }
  return x===Infinity?new AABB():new AABB(new Vector3(x,y,z),new Vector3(ex-x,ey-y,ez-z))
}
export class Mesh extends DataObject {
  surfaces:Surface[]=[]
  material:Material|null=null
  size:any=this.$kind==='BoxMesh'||this.$kind==='PrismMesh'?new Vector3(1,1,1):
    this.$kind==='PlaneMesh'?new Vector2(2,2):new Vector2(1,1)
  center_offset=new Vector3()
  orientation=this.$kind==='QuadMesh'?2:1
  flip_faces=false
  is_hemisphere=false
  subdivide_width=0
  subdivide_depth=0
  subdivide_height=0
  top_radius=.5
  bottom_radius=.5
  cap_top=true
  cap_bottom=true
  left_to_right=.5
  inner_radius=.5
  outer_radius=1
  ring_segments=32
  private $height=this.$kind==='SphereMesh'?1:2
  private $radius=.5
  private $sides=64
  private $rings=this.$kind==='CapsuleMesh'?8:this.$kind==='CylinderMesh'?4:this.$kind==='TorusMesh'?64:32
  get radius(){return this.$radius}
  set radius(r:number){
    this.$radius=r
    if(this.$kind==='CapsuleMesh')this.$height=Math.max(this.$height,2*r)
  }
  get height(){return this.$height}
  set height(h:number){
    this.$height=h
    if(this.$kind==='CapsuleMesh')this.$radius=Math.min(this.$radius,h/2)
  }
  get radial_segments(){return this.$sides}
  set radial_segments(n:number){this.$sides=Math.max(4,Math.trunc(n))}
  get rings(){return this.$rings}
  set rings(n:number){
    const min=this.$kind==='TorusMesh'?3:this.$kind==='SphereMesh'?1:0
    if(n>=min)this.$rings=Math.trunc(n)
  }
  private $key=''
  private $shape(){
    const {x,y,z}=this.size,o=this.center_offset
    return [x,y,z,o.x,o.y,o.z,this.height,this.radius,this.radial_segments,this.rings,this.flip_faces,
      this.is_hemisphere,this.orientation,this.subdivide_width,this.subdivide_height,this.subdivide_depth,
      this.top_radius,this.bottom_radius,this.cap_top,this.cap_bottom,this.inner_radius,this.outer_radius,
      this.ring_segments,this.left_to_right].join()
  }
  duplicate(deep=false){
    const m=super.duplicate(deep) as Mesh
    m.radius=this.radius;m.height=this.height;m.radial_segments=this.radial_segments;m.rings=this.rings
    m.loadSurfaces(this.get_surfaces().map(s=>({...s,material:deep?s.material?.duplicate(true):s.material})))
    return m
  }
  loadSurfaces(surfaces:Surface[]){
    this.surfaces=surfaces
    this.$key=this.$shape()
  }
  get_surfaces(){
    if(this.$kind==='ArrayMesh')return this.surfaces
    const key=this.$shape()
    if(this.$key!==key){
      this.surfaces=[primitive(this)]
      this.$key=key
    }
    return this.surfaces
  }
  request_update(){this.$key=''}
  get_surface_count(){return this.get_surfaces().length}
  get_aabb(){return meshBounds(this.get_surfaces())}
  get_faces(){
    const out:Vector3[]=[]
    for(const s of this.get_surfaces()){
      if((s.primitive??3)<3)continue
      const p=s[0],ix=s[12],count=ix?.length||p.length/3
      const at=(i:number)=>{
        const k=3*(ix?.[i]??i)
        return new Vector3(p[k],p[k+1],p[k+2])
      }
      if(s.primitive===4)for(let i=2;i<count;i++)out.push(at(i-2+(i&1)),at(i-1-(i&1)),at(i))
      else for(let i=0;i<count;i++)out.push(at(i))
    }
    return array('PackedVector3Array',out)
  }
  surface_get_arrays(i:number){return unpack(this.get_surfaces()[i])}
  get_mesh_arrays(){return this.surface_get_arrays(0)}
  surface_get_array_len(i:number){return this.get_surfaces()[i][0].length/3}
  surface_get_array_index_len(i:number){return this.get_surfaces()[i][12]?.length??0}
  surface_get_primitive_type(i:number){return this.get_surfaces()[i].primitive??3}
  surface_get_material(i:number){return this.$kind==='ArrayMesh'?this.surfaces[i]?.material??null:this.material}
  surface_set_material(i:number,m:Material|null){
    if(this.$kind==='ArrayMesh')this.surfaces[i].material=m??undefined
    else this.material=m
  }
  surface_get_name(i:number){return this.surfaces[i]?.name??''}
  surface_set_name(i:number,name:string){this.surfaces[i].name=name}
  surface_find_by_name(name:string){return this.surfaces.findIndex(s=>(s.name??'')===name)}
  surface_remove(i:number){if(i>=0&&i<this.surfaces.length)this.surfaces.splice(i,1)}
  clear_surfaces(){this.surfaces=[]}
  add_surface_from_arrays(type:number,data:any[]){
    if(!Number.isInteger(type)||type<0||type>4||!data[0]?.length)throw TypeError('Invalid mesh arrays')
    if(data[10]?.length||data[11]?.length){
      const width=data[10]?.length/data[0].length
      if((width!==4&&width!==8)||data[11]?.length!==data[10].length)throw TypeError('Invalid skin arrays')
    }
    this.surfaces.push({primitive:type,0:flat(data[0],'xyz')!,1:flat(data[1],'xyz'),2:data[2]?.slice(),
      3:flat(data[3],'rgba'),4:flat(data[4],'xy'),5:flat(data[5],'xy'),
      10:data[10]?.slice(),11:data[11]?.slice(),12:data[12]?.slice()})
  }
}
accessors(Mesh,`material size radius height radial_segments rings center_offset orientation flip_faces is_hemisphere
  subdivide_width subdivide_height subdivide_depth top_radius bottom_radius cap_top:is_cap_top cap_bottom:is_cap_bottom
  left_to_right inner_radius outer_radius ring_segments`)

export class BitmapImage extends DataObject {
  $canvas:any
  $width=0
  $height=0
  private $pixels:any
  private $dirty=false
  init(w:number,h:number,source?:any){
    this.$width=w;this.$height=h
    this.$canvas=this.$world.host.surface?.(w,h)
    if(!this.$canvas&&source?.rgba8)this.$pixels={data:new Uint8ClampedArray(source.rgba8)}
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
  $copyRGBA8(bytes=new Uint8Array(this.$width*this.$height*4)){
    if(this.get_format()!==5)this.convert(5)
    bytes.set(this.$data())
    return bytes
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
  $image?:any
  get_width(){return this.width}
  get_height(){return this.height}
  get_size(){return new Vector2(this.get_width(),this.get_height())}
  source():any{return this.$image??this.$world.host.image?.(this.file,this.alpha_file)}
  get_image():BitmapImage|null{
    const image=new BitmapImage(this.$world,'Image')
    return image.init(this.width,this.height,this.source())
  }
  static fromImage(image:BitmapImage){
    return new ImageTexture(image)
  }
}

// A texture owns its pixels independently of the mutable Image and of other
// textures made from that Image. Only an explicit update changes the snapshot.
class ImageTexture extends Texture {
  constructor(image:BitmapImage){
    super(image.$world,'ImageTexture')
    this.width=image.get_width();this.height=image.get_height()
    this.$image={width:this.width,height:this.height,rgba8:image.$copyRGBA8(),revision:0}
  }
  update(image:BitmapImage){
    if(this.width!==image.get_width()||this.height!==image.get_height())
      throw RangeError('ImageTexture.update requires the original image size')
    if(image.get_format()!==5)throw TypeError('ImageTexture.update requires RGBA8')
    image.$copyRGBA8(this.$image.rgba8)
    this.$image.revision++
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
  readonly #stream=new InstanceRandom()
  get seed(){return this.#stream.seed}
  set seed(v:number){this.#stream.seed=v}
  get_seed(){return this.seed}
  set_seed(v:number){this.seed=v}
  randomize(){this.#stream.randomize()}
  randi(){return this.#stream.randi()}
  randi_range(a:number,b:number){return this.#stream.randi_range(a,b)}
  randf(){return this.#stream.randf()}
  randf_range(a:number,b:number){return this.#stream.randf_range(a,b)}
  randfn(mean=0,deviation=1){return this.#stream.randfn(mean,deviation)}
  rand_weighted(weights:number[]){return this.#stream.rand_weighted(weights)}
}

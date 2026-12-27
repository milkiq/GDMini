import {Signal} from '../object.js'
import {Color,Vector2,Vector3} from '../value.js'
import {Curve as SharedCurve,Gradient as SharedGradient,gradientPixels,type GradientLayout} from '../curve.js'
import {Texture} from './resources.js'
import {accessors} from './accessors.js'
import {clamp} from './values.js'
import type {World} from './contracts.js'

class Curve extends SharedCurve {
  readonly $kind='Curve'
  override readonly changed=new Signal(this)
  $version=0
  constructor(readonly $world:World,...options:ConstructorParameters<typeof SharedCurve>){super(...options)}
  override emit_changed(){this.$version++;this.changed.emit()}
  set gdmini_points(rows:[Vector2,number,number,number,number][]){
    if(this.point_count)this.clear_points()
    for(const row of rows)this.add_point(...row)
  }
  override duplicate(){
    return new Curve(this.$world,'',this.points,this.min_domain,this.max_domain,this.min_value,this.max_value,
      this.bake_resolution)
  }
  clean_dupes(){
    for(let i=this.point_count-1;i>0;i--)if(this.points[i][0]===this.points[i-1][0])this.remove_point(i)
  }
}

class Gradient extends SharedGradient {
  readonly $kind='Gradient'
  override readonly changed=new Signal(this)
  constructor(readonly $world:World,...options:ConstructorParameters<typeof SharedGradient>){super(...options)}
  override emit_changed(){this.changed.emit()}
  get $version(){return this.colorRevision}
  override duplicate(){return new Gradient(this.$world,'',this.stops,this.interpolation_mode,this.interpolation_color_space)}
}

class RampTexture extends Texture {
  width=256
  height=1
  gradient:Gradient|null=null
  curve:Curve|null=null
  curve_x:Curve|null=null
  curve_y:Curve|null=null
  curve_z:Curve|null=null
  use_hdr=false
  texture_mode=0
  fill=0
  repeat=0
  fill_from=new Vector2()
  fill_to=new Vector2(1,0)
  private $sourceKey=''
  constructor(world:World,kind:string){
    super(world,kind)
    if(kind==='GradientTexture2D')this.width=this.height=64
  }
  override duplicate(deep=false){
    const copy=new RampTexture(this.$world,this.$kind)
    for(const k of ['gradient','curve','curve_x','curve_y','curve_z'])copy[k]=deep?this[k]?.duplicate()??null:this[k]
    for(const k of ['width','height','fill','fill_from','fill_to','repeat','texture_mode','use_hdr'])copy[k]=this[k]
    return copy
  }
  sample(t:number){
    if(this.$kind.startsWith('Gradient'))return this.gradient?.sample(t)??new Color()
    if(this.$kind==='CurveXYZTexture')return new Vector3(this.curve_x?.sample_baked(t)??0,
      this.curve_y?.sample_baked(t)??0,this.curve_z?.sample_baked(t)??0)
    return this.curve?.sample_baked(t)??0
  }
  source(){
    const {width,height,fill_from:a,fill_to:b}=this
    if(!Number.isInteger(width)||width<1||width>16384||!Number.isInteger(height)||height<1||height>16384)
      throw RangeError('Invalid ramp texture dimensions')
    const curves=[this.gradient,this.curve,this.curve_x,this.curve_y,this.curve_z]
    const layout:GradientLayout|null=this.$kind==='GradientTexture2D'?[this.fill,this.repeat,a.x,a.y,b.x,b.y]:null
    const key=[width,height,this.texture_mode,layout,...curves.map(item=>item?item.get_instance_id()+'/'+item.$version:'')].join()
    if(key===this.$sourceKey)return this.$image
    if(this.$kind.startsWith('Gradient')){
      const rgba8=gradientPixels(this.gradient,width,height,layout)
      this.$sourceKey=key
      return this.$image={width,height,rgba8}
    }
    const rgba8=new Uint8Array(width*4)
    for(let i=0;i<width;i++){
      // Curve textures sample the start of each texel interval. Gradients include both endpoints.
      const v=this.sample(i/width)
      const c=v instanceof Color?[v.r,v.g,v.b,v.a]:v instanceof Vector3?[v.x,v.y,v.z,1]:this.texture_mode?[v,0,0,1]:[v,v,v,1]
      for(let j=0;j<4;j++)rgba8[i*4+j]=Math.round(255*clamp(c[j],0,1))
    }
    this.$sourceKey=key
    return this.$image={width,height:1,rgba8}
  }
}

let ready=false
export function makeRamp(world:World,type:string){
  if(!ready){
    ready=true
    accessors(RampTexture,'width height gradient use_hdr:is_using_hdr curve curve_x curve_y curve_z texture_mode fill repeat fill_from fill_to')
  }
  switch(type){
    case 'Curve':return new Curve(world)
    case 'Gradient':return new Gradient(world)
    case 'CurveTexture':case 'CurveXYZTexture':case 'GradientTexture1D':case 'GradientTexture2D':return new RampTexture(world,type)
  }
}

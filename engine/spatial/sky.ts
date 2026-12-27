import {Color,Vector3} from '../value.js'
import {accessors} from './accessors.js'
import {DataObject,Environment,type Texture} from './resources.js'
import type {World} from './contracts.js'

export class Sky extends DataObject {
  private $material:ProceduralSkyMaterial|PanoramaSkyMaterial|null=null
  process_mode=0
  radiance_size=3
  get sky_material(){return this.$material}
  set sky_material(material:ProceduralSkyMaterial|PanoramaSkyMaterial|null){
    if(material&&!(material instanceof ProceduralSkyMaterial||material instanceof PanoramaSkyMaterial))
      throw TypeError('Expected ProceduralSkyMaterial or PanoramaSkyMaterial')
    this.$material=material
  }
  duplicate(deep=false){
    const copy=super.duplicate(deep) as Sky
    copy.sky_material=deep&&this.sky_material?this.sky_material.duplicate(true) as typeof this.sky_material:this.sky_material
    return copy
  }
}
export class ProceduralSkyMaterial extends DataObject {
  sky_top_color=new Color(.385,.454,.55)
  sky_horizon_color=new Color(.6463,.6558,.6708)
  sky_curve=.15
  sky_energy_multiplier=1
  sky_cover:Texture|null=null
  sky_cover_modulate=new Color(1,1,1)
  ground_bottom_color=new Color(.2,.169,.133)
  ground_horizon_color=new Color(.6463,.6558,.6708)
  ground_curve=.02
  ground_energy_multiplier=1
  sun_angle_max=30
  sun_curve=.15
  use_debanding=true
  energy_multiplier=1
}
export class PanoramaSkyMaterial extends DataObject {
  panorama:Texture|null=null
  filter=true
  energy_multiplier=1
}
export class SkyEnvironment extends Environment {
  sky:Sky|null=null
  sky_custom_fov=0
  sky_rotation=new Vector3()
  ambient_light_sky_contribution=1
  reflected_light_source=0
}

let initialized=false
export function makeSky(world:World,type:string){
  if(!initialized){
    initialized=true
    accessors(Sky,'sky_material:get_material:set_material process_mode radiance_size')
    accessors(ProceduralSkyMaterial,`sky_top_color sky_horizon_color sky_curve sky_energy_multiplier sky_cover
      sky_cover_modulate ground_bottom_color ground_horizon_color ground_curve ground_energy_multiplier
      sun_angle_max sun_curve use_debanding energy_multiplier`)
    accessors(PanoramaSkyMaterial,'panorama filter:is_filtering_enabled:set_filtering_enabled energy_multiplier')
    accessors(SkyEnvironment,`sky sky_custom_fov sky_rotation ambient_light_sky_contribution
      reflected_light_source:get_reflection_source:set_reflection_source`)
  }
  switch(type){
    case 'Sky':return new Sky(world,type)
    case 'ProceduralSkyMaterial':return new ProceduralSkyMaterial(world,type)
    case 'PanoramaSkyMaterial':return new PanoramaSkyMaterial(world,type)
    case 'Environment':return new SkyEnvironment(world,type)
  }
}

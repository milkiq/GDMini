import {Color,Vector3} from '../value.js'
import {linearRGB,type Frame} from './gpu.js'
import {length,minus,normalized,rad,type Transform3D} from './math.js'
import type {Light3D} from './nodes.js'
import {lightsPerType} from './shader.js'
import {toneParameters} from './tonemap.js'
declare const GDMINI_SPATIAL_ENVIRONMENT:boolean

type RecordLight={mask:number,position:Vector3,values:number[]}
function cameraFade(light:Light3D,distance:number){
  if(!light.distance_fade_enabled||distance<=light.distance_fade_begin)return 1
  const t=Math.min(1,(distance-light.distance_fade_begin)/Math.max(.00001,light.distance_fade_length))
  return 1-t*t*(3-2*t)
}
// Pre-transform once per viewport. A small scene shares one flat uniform
// array between all surfaces that use the same layer mask. Larger scenes
// select nearby positional lights independently for each instance.
export class Lights {
  readonly shadow?:Light3D
  private readonly groups:RecordLight[][]=[[],[],[]]
  private readonly cache=new Map<number,number[]>()
  private readonly limited:boolean
  constructor(view:Transform3D,lights:Light3D[],mask:number){
    for(const light of lights){
      if(light.editor_only||!(mask&light.layers)||light.light_energy===0||!light.light_cull_mask)continue
      const sun=light.$kind==='DirectionalLight3D',spot=light.$kind==='SpotLight3D'
      if(sun&&light.sky_mode===2)continue
      const pose=light.global_transform,position=view.transform(pose.origin)
      const range=spot?light.spot_range:light.omni_range
      const fade=sun?1:cameraFade(light,length(position))
      if(!fade||!sun&&range<=0)continue
      const dir=normalized(view.basis.transform(pose.basis.z))
      const energy=Math.PI*light.light_energy*fade*(light.light_negative?-1:1)
      if(sun&&light.shadow_enabled&&!this.shadow&&this.groups[0].length<lightsPerType)this.shadow=light
      const data=[
        position.x,position.y,position.z,sun?0:1/range,
        dir.x,dir.y,dir.z,spot?Math.cos(light.spot_angle*rad):-2,
        ...linearRGB(light.light_color,energy),light.light_specular*(sun?1:2),
        spot?light.spot_attenuation:light.omni_attenuation,1/Math.max(.0001,light.spot_angle_attenuation),
        light===this.shadow?1:0,0
      ]
      this.groups[sun?0:spot?2:1].push({mask:light.light_cull_mask,position,values:data})
    }
    this.limited=this.groups.slice(1).some(group=>group.length>lightsPerType)
  }
  select(layers:number,position:Vector3){
    const cached=this.cache.get(layers)
    if(cached)return cached
    const result:number[]=[]
    for(let i=0;i<this.groups.length;i++){
      const list=this.groups[i].filter(light=>light.mask&layers)
      if(i&&list.length>lightsPerType){
        const distance=(light:RecordLight)=>length(minus(position,light.position))
        list.sort((a,b)=>distance(a)-distance(b))
      }
      for(let k=0;k<Math.min(list.length,lightsPerType);k++)result.push(...list[k].values)
    }
    if(!this.limited)this.cache.set(layers,result)
    return result
  }
}

export function environmentFrame(scene:Frame,env:any,background:Color,far:number){
  const source=env?.ambient_light_source??0
  const bg=linearRGB(background,env?.background_energy_multiplier??1)
  scene.ambient=source===1?[0,0,0]:source===2?
    linearRGB(env.ambient_light_color,env.ambient_light_energy??1):bg
  scene.exposure=env?.tonemap_exposure??1
  if((typeof GDMINI_SPATIAL_ENVIRONMENT==='undefined'||GDMINI_SPATIAL_ENVIRONMENT)&&env?.tonemap_mode)
    scene.tone=toneParameters(env)
  if(env?.fog_enabled){
    const begin=env.fog_depth_begin??10,end=env.fog_depth_end??100
    scene.fog=[
      ...linearRGB(env.fog_light_color??new Color(.518,.553,.608),env.fog_light_energy??1),env.fog_density??.01,
      begin,Math.max(begin+.0001,end>0?end:far),env.fog_depth_curve??1,env.fog_mode??0,
      env.fog_height??0,env.fog_height_density??0,env.fog_sun_scatter??0,1
    ]
  }
}

// Sky lighting has its own mask and ignores per-mesh light culling.
export function skySuns(nodes:Light3D[],mask:number){
  const suns:number[][]=[]
  for(const light of nodes){
    if(light.$kind!=='DirectionalLight3D'||light.editor_only||light.sky_mode===1||!(light.layers&mask))continue
    const d=normalized(light.global_basis.z)
    suns.push([d.x,d.y,d.z,Math.cos(light.light_angular_distance*rad)],
      [...linearRGB(light.light_color,light.light_energy*(light.light_negative?-1:1)),0])
    if(suns.length===8)break
  }
  return suns
}

import {Color,Vector3} from '../value.js'
import {RandomStream} from '../random.js'
import {settings} from '../particle-settings.js'
import {DataObject} from './resources.js'
import {cross,normalized,plus,rad,right,times,up} from './math.js'
import type {World} from './contracts.js'
export {settings,parameterMethods,copySettings,velocityRatio,speedScale,initialScale} from '../particle-settings.js'

type Settings=Record<string,any>
const white=/* @__PURE__ */new Color(1,1,1,1)
export class ParticleMaterial extends DataObject {
  constructor(world:World,kind:string){super(world,kind);settings(this)}
  duplicate(deep=false){
    const result=super.duplicate(deep) as ParticleMaterial
    result.$min=this.$min.slice();result.$max=this.$max.slice()
    result.$curves=this.$curves.map((v:any)=>deep&&v?v.duplicate(true):v)
    return result
  }
}

export const tau=2*Math.PI
export const product=(a:Vector3,b:Vector3)=>new Vector3(a.x*b.x,a.y*b.y,a.z*b.z)
export function orthogonal(n:Vector3){return normalized(cross(n,Math.abs(n.y)>.95?right:up))}
export const range=(rng:RandomStream,lo:number,hi:number)=>lo===hi?lo:lo+(hi-lo)*rng.randf()
export function between(rng:RandomStream,a:Vector3,b:Vector3){
  return new Vector3(range(rng,a.x,b.x),range(rng,a.y,b.y),range(rng,a.z,b.z))
}
function radial(axis:Vector3,angle:number){
  const x=orthogonal(axis),y=cross(axis,x)
  return plus(times(x,Math.cos(angle)),times(y,Math.sin(angle)))
}
function direction(axis:Vector3,p:Settings,rng:RandomStream){
  if(p.particle_flag_disable_z){
    const angle=Math.atan2(axis.y,axis.x)+range(rng,-p.spread,p.spread)*rad
    return new Vector3(Math.cos(angle),Math.sin(angle),0)
  }
  const d=normalized(axis)
  if(!p.spread)return d
  const theta=range(rng,-p.spread,p.spread)*rad
  const side=radial(d,rng.randf()*tau)
  return normalized(plus(times(d,Math.cos(theta)),times(new Vector3(side.x,side.y*(1-p.flatness),side.z),Math.sin(theta))))
}
export function emission(p:Settings,rng:RandomStream){
  let position=new Vector3(),axis=p.direction,color=white
  switch(p.emission_shape){
    case 1:case 2:{
      const z=range(rng,-1,1),az=rng.randf()*tau,f=Math.sqrt(1-z*z)
      const r=p.emission_sphere_radius*(p.emission_shape===1?Math.cbrt(rng.randf()):1)
      position=new Vector3(Math.cos(az)*f*r,Math.sin(az)*f*r,z*r)
      break
    }
    case 3:position=between(rng,times(p.emission_box_extents,-1),p.emission_box_extents);break
    case 4:case 5:{
      const index=Math.floor(rng.randf()*p.emission_points.length)
      position=p.emission_points[index]??position
      if(p.emission_shape===5)axis=p.emission_normals[index]??axis
      color=p.emission_colors[index]??color
      break
    }
    case 6:{
      const n=normalized(p.emission_ring_axis),dir=radial(n,tau*rng.randf())
      const h=range(rng,-.5,.5)*p.emission_ring_height
      const radius=range(rng,p.emission_ring_inner_radius,p.emission_ring_radius)
      const taper=Math.tan((90-Math.max(1,p.emission_ring_cone_angle))*rad)
      position=plus(times(n,h),times(dir,Math.max(0,radius-h*taper)))
      break
    }
  }
  position=plus(product(position,p.emission_shape_scale),p.emission_shape_offset)
  if(p.particle_flag_disable_z)position=new Vector3(position.x,position.y,0)
  return {position,direction:direction(axis,p,rng),color}
}

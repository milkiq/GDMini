import {transformPoint} from './affine.js'
import type {Light2D,LightOccluder2D} from './lights.js'
import type {Affine,Texture} from './ports.js'
import type {Vector2} from './value.js'

const width=1024
const tau=2*Math.PI
let next=0
type Edge={a:Vector2,b:Vector2,mask:number,cull:number}
export type ShadowLight={node:Light2D,point:boolean,x:number,y:number,range:number,shadowRow:number}
type Cache={key:number[],texture:Texture}
const cache=new WeakMap<object,Cache>()
const rays=new Map<number,[number,number]>()
function ray(i:number){
  const current=rays.get(i)
  if(current)return current
  const theta=((i+.5)/width-.5)*tau
  const d:[number,number]=[Math.cos(theta),Math.sin(theta)]
  rays.set(i,d)
  return d
}
function culled(cull:number,side:number){return cull===1&&side<0||cull===2&&side>0}
function pointDepth(light:ShadowLight,edge:Edge,depth:Float32Array){
  const x=edge.a.x-light.x,y=edge.a.y-light.y
  const dx=edge.b.x-edge.a.x,dy=edge.b.y-edge.a.y,area=x*dy-y*dx
  if(!area||culled(edge.cull,area))return
  const a=Math.atan2(y,x)/tau+.5
  let b=Math.atan2(y+dy,x+dx)/tau+.5
  if(b-a>.5)b--
  if(a-b>.5)b++
  const end=Math.max(a,b)*width-.5
  for(let j=Math.ceil(Math.min(a,b)*width-.5);j<=end;j++){
    const i=(j+width)%width,[u,v]=ray(i),divisor=u*dy-v*dx
    if(!divisor)continue
    const z=area/divisor/light.range
    if(z>0&&z<depth[i])depth[i]=z
  }
}
function parallelDepth(light:ShadowLight,edge:Edge,depth:Float32Array,view:Vector2,span:number){
  const u=light.x,v=light.y
  const x=edge.a.x-view.x*.5,y=edge.a.y-view.y*.5
  const dx=edge.b.x-edge.a.x,dy=edge.b.y-edge.a.y
  const along=dx*v-dy*u
  if(!along||culled(edge.cull,along))return
  const a=((x*v-y*u)/span+.5)*width,b=a+along*width/span
  const start=Math.max(0,Math.ceil(Math.min(a,b)-.5)),end=Math.min(width-1,Math.max(a,b)-.5)
  const origin=x*u+y*v+light.range-span*.5,delta=dx*u+dy*v
  for(let i=start;i<=end;i++){
    const z=(origin+delta*(i+.5-a)/(b-a))/light.range
    if(z>=0&&z<depth[i])depth[i]=z
  }
}

// One row per casting light, one distance per angle (point) or perpendicular
// screen position (directional). Costs scale with visible edge spans instead
// of multiplying the number of occluders by the fragment count.
export class CanvasShadows {
  private edges:Edge[]=[]
  add(node:LightOccluder2D,pose:Affine){
    const shape=node.occluder
    if(!shape||!node.occluder_light_mask)return
    const points=shape.polygon.map(v=>transformPoint(pose,v))
    if(points.length<2)return
    const n=shape.closed&&points.length>2?points.length:points.length-1
    for(let i=0;i<n;i++)this.edges.push({a:points[i],b:points[(i+1)%points.length],mask:node.occluder_light_mask,
      cull:shape.cull_mode})
  }
  atlas(view:Vector2,owner:object,lights:ShadowLight[]){
    if(!this.edges.length)return
    const active=lights.filter(l=>l.node.shadow_enabled&&l.node.shadow_item_cull_mask)
    if(!active.length)return
    const key=[view.x,view.y,active.length]
    for(let i=0;i<active.length;i++){
      const l=active[i]
      l.shadowRow=(i+.5)/active.length
      key.push(+l.point,l.x,l.y,l.range,l.node.shadow_item_cull_mask)
    }
    for(const e of this.edges)key.push(e.a.x,e.a.y,e.b.x,e.b.y,e.mask,e.cull)
    const prior=cache.get(owner)
    if(prior&&key.length===prior.key.length&&key.every((v,i)=>v===prior.key[i]))return prior.texture
    const data=new Uint8Array(width*active.length*4),depth=new Float32Array(width)
    const span=Math.max(1,view.length())
    let k=0
    for(const light of active){
      depth.fill(1)
      for(const e of this.edges){
        if(!(e.mask&light.node.shadow_item_cull_mask))continue
        if(light.point)pointDepth(light,e,depth)
        else parallelDepth(light,e,depth,view,span)
      }
      for(const d of depth){
        const q=Math.round(d*65535)
        data[k++]=q>>8;data[k++]=q&255;data[k++]=0;data[k++]=255
      }
    }
    const id=prior?.texture.asset??'@shadow2d/'+(++next)
    const pixels={id,width,height:active.length,data,transient:true}
    const texture:Texture={asset:id,width,height:active.length,runtimePixels:()=>pixels}
    cache.set(owner,{key,texture})
    return texture
  }
}

export const shadowCode=`
uniform sampler2D gmBlockers;
float gmOccluded(vec2 ray,vec4 light,vec4 row){
  if(row.x<0.0)return 0.0;
  float u,z;
  if(light.z>0.0){
    float span=length(gmLogical);
    u=.5+dot(ray,vec2(light.y,-light.x))/span;
    z=dot(ray,light.xy)+light.w-span*.5;
  }else{
    u=.5+atan(ray.y,ray.x)/TAU;
    z=length(ray);
  }
  float total=0.0;
  for(int i=-6;i<=6;i++){
    if(abs(float(i))>row.y)continue;
    float t=fract(u+float(i)*row.z/${width}.0);
    vec2 bytes=textureLod(gmBlockers,vec2(t,row.x),0.0).rg;
    float hit=dot(bytes,vec2(65280.0,255.0))/65535.0;
    total+=step(hit*light.w+.15,z);
  }
  return total/(2.0*row.y+1.0);
}
`

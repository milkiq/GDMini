import {linearRGB,type Device,type Frame} from './gpu.js'
import {Basis,rad,type CameraProjection} from './math.js'
import {skySuns} from './lighting.js'
import type {Light3D} from './nodes.js'
import type {Surface,Texture} from './resources.js'
import type {ShaderSource} from './shader.js'
import {ProceduralSkyMaterial,type SkyEnvironment} from './sky.js'
import {skyHeader} from './sky-shader.js'
import {toneShader} from './tonemap.js'

export type SkyFrame={data:number[],texture:Texture|null,nearest:boolean}
type Backdrop={shader:ShaderSource,surface:Surface,model:Float32Array}
let backdrop:Backdrop|undefined
function createBackdrop():Backdrop{
  return {
    surface:{0:[-1,-1,0,3,-1,0,-1,3,0]},
    model:new Float32Array(16),
    shader:{canvas:false,modes:new Set(),uniforms:new Map(),alpha:false,
      vertex:`#version 300 es
precision highp float;
layout(location=0) in vec3 pos;
out vec2 coordinate;
void main(){
  coordinate=pos.xy;
  gl_Position=vec4(pos.xy,1.0,1.0);
}`,
      fragment:`#version 300 es
precision highp float;
in vec2 coordinate;
uniform mat4 INV_VIEW_MATRIX;
uniform float _gdExposure;
out vec4 result;
${skyHeader}
${toneShader}
void main(){
  vec3 local=normalize(vec3(coordinate*_gdSky[17].xy+_gdSky[17].zw,-1.0));
  vec3 world=mat3(INV_VIEW_MATRIX)*local;
  vec3 sky=_gdSkyColor(world,0.0,true);
  vec3 fog=mix(_gdSky[18].rgb,sky,_gdSky[19].y);
  if(_gdSky[19].z>.001){
    vec3 ray=_gdSkyDirection(world);
    for(int i=0;i<4;i++){
      if(float(i)>=_gdSky[6].w)break;
      float scatter=pow(max(0.0,dot(ray,_gdSky[9+2*i].xyz)),8.0);
      fog+=_gdSky[10+2*i].rgb*scatter*3.14159265*_gdSky[19].z;
    }
  }
  vec3 c=max(vec3(0.0),_gdTonemap(mix(sky,fog,_gdSky[18].w)*_gdExposure));
  c=mix(12.92*c,1.055*pow(c,vec3(1.0/2.4))-.055,step(vec3(.0031308),c));
  float noise=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00583))))-.5;
  result=vec4(c+noise*(_gdSky[19].x/255.0),1.0);
}`}
  }
}

function clamp(n:number){return Math.max(0,Math.min(n,1))}
export function skyFrame(scene:Frame,env:SkyEnvironment,camera:CameraProjection,nodes:Light3D[],mask:number){
  const mat=env.sky?.sky_material
  if(!mat)return
  const bg=env.background_mode===2
  const source=env.ambient_light_source
  const ambient=source===3||source===0&&bg
  const reflect=env.reflected_light_source===2||env.reflected_light_source===0&&bg
  if(!ambient&&!reflect&&!bg)return
  const angle=env.sky_custom_fov
  const h=angle>0?Math.tan(Math.min(179,angle)*rad/2):camera.half.y
  const w=angle>0?h*camera.viewport.x/camera.viewport.y:camera.half.x
  const basis=Basis.from_euler(env.sky_rotation)
  const procedural=mat instanceof ProceduralSkyMaterial
  const data=[
    procedural?1:2,ambient?clamp(env.ambient_light_sky_contribution):0,reflect?1:0,
    mat.energy_multiplier*env.background_energy_multiplier,
    basis.x.x,basis.x.y,basis.x.z,procedural ? .6/Math.max(.0001,mat.sky_curve) : 0,
    basis.y.x,basis.y.y,basis.y.z,procedural ? .6/Math.max(.0001,mat.ground_curve) : 0,
    basis.z.x,basis.z.y,basis.z.z,procedural?Math.cos(mat.sun_angle_max*rad):0,
  ]
  if(procedural){
    const upper=mat.sky_energy_multiplier,lower=mat.ground_energy_multiplier
    data.push(...linearRGB(mat.sky_top_color,upper),1.6/Math.pow(Math.max(.0001,mat.sun_curve),1.4),
      ...linearRGB(mat.sky_horizon_color,upper),env.ambient_light_energy,
      ...linearRGB(mat.ground_bottom_color,lower),0,
      ...linearRGB(mat.ground_horizon_color,lower),mat.sky_cover?1:0,
      ...linearRGB(mat.sky_cover_modulate),mat.sky_cover_modulate.a*upper)
  }else{
    while(data.length<36)data.push(0)
  }
  if(procedural||env.fog_enabled&&env.fog_sun_scatter>.001){
    const suns=skySuns(nodes,mask)
    for(const row of suns)data.push(...row)
    data[27]=suns.length/2
  }
  while(data.length<68)data.push(0)
  data[23]=env.ambient_light_energy
  // GLES3 controls background fog separately from the object depth curve.
  const fog=scene.fog
  data.push(w,h,angle>0?0:camera.shift.x,angle>0?0:camera.shift.y,
    fog?.[0]??0,fog?.[1]??0,fog?.[2]??0,fog?clamp(env.fog_sky_affect):0,
    procedural&&mat.use_debanding?1:0,clamp(env.fog_aerial_perspective),fog?.[10]??0,0)
  if(ambient)scene.ambient=linearRGB(env.ambient_light_color,env.ambient_light_energy)
  scene.sky={data,texture:procedural?mat.sky_cover:mat.panorama,nearest:!procedural&&!mat.filter}
}

export function drawSky(device:Device,scene:Frame){
  const gl=device.gl
  gl.disable(gl.CULL_FACE)
  gl.disable(gl.BLEND)
  gl.disable(gl.DEPTH_TEST)
  gl.depthMask(false)
  device.draw(scene,backdrop??=createBackdrop())
  gl.depthMask(true)
}

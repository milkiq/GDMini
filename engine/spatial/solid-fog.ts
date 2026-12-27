import type {Color} from '../value.js'
import {linearRGB,type Device,type Frame} from './gpu.js'
import {skySuns} from './lighting.js'
import type {CameraProjection} from './math.js'
import type {Light3D} from './nodes.js'
import type {Environment,Surface} from './resources.js'
import {shaderSource} from './shader.js'

const surface:Surface={0:[-1,-1,0,3,-1,0,-1,3,0]}
// In Compatibility a non-transparent solid background uses a sky fog pass.
// Keep the sky material, panorama sampler and reflection code out of this path.
export function drawFog(device:Device,scene:Frame,env:Environment,background:Color,
                        camera:CameraProjection,nodes:Light3D[],mask:number){
  const shader=shaderSource(`shader_type spatial;
    render_mode unshaded, fog_disabled, skip_vertex_transform;
    uniform vec4 frustum;
    uniform vec3 base_color;
    uniform vec4 suns[8];
    uniform int sun_count;
    uniform float scatter;
    void vertex(){
      POSITION=vec4(VERTEX.xy,1.0,1.0);
    }
    void fragment(){
      vec3 ray=mat3(INV_VIEW_MATRIX)*normalize(vec3(VERTEX.xy*frustum.xy+frustum.zw,-1.0));
      ALBEDO=base_color;
      for(int i=0;i<4;i++){
        if(i>=sun_count)break;
        ALBEDO+=suns[2*i+1].rgb*pow(max(dot(ray,suns[2*i].xyz),0.0),8.0)*scatter;
      }
    }`)
  const gl=device.gl,affect=env.fog_sky_affect
  const suns=env.fog_sun_scatter>.001?skySuns(nodes,mask):[]
  const weight=affect*(1-env.fog_aerial_perspective)
  const base=linearRGB(background,env.background_energy_multiplier)
  gl.disable(gl.CULL_FACE)
  gl.disable(gl.BLEND)
  gl.disable(gl.DEPTH_TEST)
  gl.depthMask(false)
  device.draw(scene,{surface,shader,model:scene.eye!,params:{
    frustum:[camera.half.x,camera.half.y,camera.shift.x,camera.shift.y],
    base_color:base.map((c,i)=>c+(scene.fog![i]-c)*weight),
    suns,sun_count:suns.length/2,scatter:env.fog_sun_scatter*affect*Math.PI
  }})
  gl.depthMask(true)
}

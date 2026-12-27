import type {Environment} from './resources.js'

// SDR white-point normalization as in Godot 4.8's GLES3 environment storage.
// The ACES fit uses the BakingLab RRT/ODT coefficients. AgX uses the
// Compatibility renderer's Rec. 709 transforms and the AllenWP curve.
export function toneParameters(env:Environment){
  const white=Math.max(1,env.tonemap_white)
  switch(env.tonemap_mode){
    case 1:return [1,1/(white*white),0,0]
    case 2:{
      const w=.88*white*white
      return [2,1/((w+.06*white+.002)/(w+.6*white+.06)-1/30),0,0]
    }
    case 3:{
      const w=1.8*white
      return [3,(w*(.983729*w+.432951)+.238081)/(w*(w+.0245786)-.000090537),0,0]
    }
    case 4:{
      const contrast=Math.max(.001,env.tonemap_agx_contrast),high=Math.max(2,env.tonemap_agx_white)
      return [4,contrast,.82*Math.pow(.18,contrast-1),contrast*(high-.18)**2]
    }
    default:return [0,1,0,0]
  }
}

export const toneShader=`
uniform vec4 _gdTone;
vec3 _gdTonemap(vec3 hdr){
  vec3 x=max(hdr,vec3(0.0));
  float mode=_gdTone.x, p=_gdTone.y;
  if(mode==0.0)return x;
  if(mode==1.0)return x*(1.0+p*x)/(1.0+x);
  if(mode==2.0){
    vec3 a=.88*x*x;
    return ((a+.06*x+.002)/(a+.6*x+.06)-1.0/30.0)*p;
  }
  if(mode==3.0){
    vec3 v=1.8*(mat3(.59719,.076,.0284, .35458,.90834,.13383, .04823,.01566,.83777)*x);
    vec3 fit=(v*(v+.0245786)-.000090537)/(v*(.983729*v+.432951)+.238081);
    return p*(mat3(1.60475,-.10208,-.00327, -.53108,1.10813,-.07276, -.07367,-.00605,1.07602)*fit);
  }
  vec3 v=mat3(.54481475,.14041695,.08881042, .37378740,.75413755,.17887176, .08139786,.10544550,.73231782)*x;
  vec3 toe=pow(v,vec3(p));
  vec3 offset=max(vec3(0.0),v-.18);
  vec3 shoulder=.18+.82*p*offset*(1.0+offset/_gdTone.w)/(1.0+p*offset);
  vec3 curve=mix(toe/(toe+_gdTone.z),shoulder,step(vec3(.18),v));
  return mat3(1.96488741,-.29931336,-.16435274, -.85598850,1.32639796,-.23818397,
    -.10889892,-.02708460,1.40253671)*min(curve,vec3(1.0));
}
`

// Shared by the background and the material's approximate image-based lighting.
// Rows 0–8 describe the environment and gradient, followed by up to four suns.
export const skyHeader=`
uniform vec4 _gdSky[20];
uniform highp sampler2D _gdSkyMap;
vec3 _gdSkyDirection(vec3 world){
  return vec3(dot(world,_gdSky[1].xyz),dot(world,_gdSky[2].xyz),dot(world,_gdSky[3].xyz));
}
vec3 _gdSkyColor(vec3 world, float blur, bool background) {
  vec3 d=_gdSkyDirection(world);
  float longitude=abs(d.x)+abs(d.z)<.000001?0.0:atan(d.x,-d.z);
  vec2 uv=vec2(fract(longitude/6.28318530718),acos(clamp(d.y,-1.0,1.0))/3.14159265359);
  vec2 dim=vec2(textureSize(_gdSkyMap,0));
  float mip=blur*log2(max(1.0,min(dim.x,dim.y)));
  uv.y=clamp(uv.y,.5/dim.y,1.0-.5/dim.y);
  if (_gdSky[0].x==2.0) return textureLod(_gdSkyMap,uv,mip).rgb*_gdSky[0].w;
  float weight=clamp(1.0-abs(d.y),0.0,1.0);
  vec3 upper=mix(_gdSky[4].rgb,_gdSky[5].rgb,pow(weight,_gdSky[1].w));
  vec3 lower=mix(_gdSky[6].rgb,_gdSky[7].rgb,pow(weight,_gdSky[2].w));
  if (background && d.y>=0.0) {
    for(int i=0;i<4;i++){
      if (float(i)>=_gdSky[6].w) break;
      vec4 sun=_gdSky[9+2*i];
      float angle=dot(d,sun.xyz);
      float light=angle>=sun.w?1.0:
        pow(clamp((angle-_gdSky[3].w)/max(.000001,sun.w-_gdSky[3].w),0.0,1.0),_gdSky[4].w);
      upper=mix(upper,_gdSky[10+2*i].rgb,light);
    }
  }
  if (_gdSky[7].w!=0.0) {
    vec4 cover=textureLod(_gdSkyMap,uv,mip)*_gdSky[8];
    upper+=cover.rgb*cover.a;
  }
  vec3 c=d.y>=0.0?upper:lower;
  // Fog and broad reflections use the hemisphere colors, excluding sun disks.
  if (blur>0.0) c=mix(c,mix(_gdSky[6].rgb,_gdSky[4].rgb,d.y*.35+.5),blur*.6);
  return c*_gdSky[0].w;
}
`

export function skyLighting(specular:boolean){
  return `
  if (_gdSky[0].x!=0.0) {
    if(_gdSky[0].y>0.0){
      vec3 irradiance=_gdSkyColor(mat3(INV_VIEW_MATRIX)*NORMAL,1.0,false);
      _gdColorOut+=ALBEDO*(1.0-METALLIC)*(irradiance*AO*_gdSky[5].w-ambient)*_gdSky[0].y;
    }
    ${specular?`if (_gdSky[0].z>0.0) {
      vec3 ray=mat3(INV_VIEW_MATRIX)*reflect(-VIEW,NORMAL);
      vec3 radiance=_gdSkyColor(ray,ROUGHNESS*ROUGHNESS,false);
      vec3 fresnel=mix(f0,max(f0,vec3(1.0-ROUGHNESS)),_gdFresnel(nv));
      _gdColorOut+=radiance*fresnel*AO*(1.0-.5*ROUGHNESS);
    }`:''}
  }`
}

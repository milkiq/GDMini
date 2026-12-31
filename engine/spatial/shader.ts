// Godot shader code is close to GLSL ES 3.00. Keep the authored expressions,
// split the entry points and provide the built-ins for each programmable stage.
import {Vector2,Vector3,Vector4,Color} from '../value.js'
import {Basis,Transform3D} from './math.js'
import {skyHeader,skyLighting} from './sky-shader.js'
import {toneShader} from './tonemap.js'
declare const GDMINI_SPATIAL_SKY:boolean
declare const GDMINI_SPATIAL_ENVIRONMENT:boolean

type Uniform={name:string,type:string,instance:boolean,hints:string[],value:any}
export const lightsPerType=8
export interface ShaderSource {
  canvas:boolean
  modes:Set<string>
  uniforms:Map<string,Uniform>
  vertex:string
  fragment:string
  depthFragment?:string
  alpha:boolean
}
// Spatial materials feed a linear lighting pipeline before the final sRGB
// conversion. Canvas shaders write their COLOR directly to the framebuffer.
const preamble=(canvas:boolean)=>`#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DShadow;
#define RENDERER_COMPATIBILITY 0
#define CURRENT_RENDERER RENDERER_COMPATIBILITY
#define RENDERER_MOBILE 1
#define RENDERER_FORWARD_PLUS 2
#define OUTPUT_IS_SRGB ${canvas}
#define CLIP_SPACE_FAR -1.0
#define PI 3.141592653589793
#define TAU 6.283185307179586
#define E 2.718281828459045
uniform float TIME;
uniform mat4 _gdModel, VIEW_MATRIX, INV_VIEW_MATRIX, PROJECTION_MATRIX;
uniform mat4 MAIN_CAM_INV_VIEW_MATRIX;
uniform vec2 VIEWPORT_SIZE, TEXTURE_PIXEL_SIZE;
mat4 MODEL_MATRIX;
vec4 INSTANCE_CUSTOM;
uniform sampler2D TEXTURE;
#define CAMERA_POSITION_WORLD INV_VIEW_MATRIX[3].xyz
#define CAMERA_DIRECTION_WORLD INV_VIEW_MATRIX[2].xyz
#define NODE_POSITION_WORLD MODEL_MATRIX[3].xyz
#define NODE_POSITION_VIEW MODELVIEW_MATRIX[3].xyz
#define INV_PROJECTION_MATRIX inverse(PROJECTION_MATRIX)
#define MODEL_NORMAL_MATRIX transpose(inverse(mat3(MODEL_MATRIX)))
#define MODELVIEW_NORMAL_MATRIX transpose(inverse(mat3(MODELVIEW_MATRIX)))
mat4 MODELVIEW_MATRIX;
vec2 UV, UV2;
vec4 COLOR;
vec3 NORMAL,TANGENT,BINORMAL;
`
const input=`
layout(location=0) in vec3 _gdPos;
layout(location=1) in vec3 _gdNormal;
layout(location=2) in vec2 _gdUV;
layout(location=3) in vec2 _gdUV2;
layout(location=4) in vec4 _gdColor;
uniform vec4 _gdTint, _gdUVRect, _gdRect;
layout(location=5) in mat4 _gdPose;
layout(location=9) in vec4 _gdColorMul;
layout(location=10) in vec4 _gdCustom;
layout(location=11) in vec4 _gdTangent;
/*bone_inputs*/
uniform bool _gdInstanced;
#define INSTANCE_ID gl_InstanceID
#define VERTEX_ID gl_VertexID
vec4 POSITION;
float POINT_SIZE;
`
const interp=`
@ vec3 _gdEye, _gdN;
@ vec3 _gdT, _gdB;
@ vec2 _gdCoord, _gdCoord2;
@ vec4 _gdTinted;
`
const output=`
out vec4 _gdResult;
uniform vec2 _gdOrigin, _gdScale;
vec2 SCREEN_UV;
#define SCREEN_PIXEL_SIZE (1.0/VIEWPORT_SIZE)
#define FRAGCOORD gl_FragCoord
#define FRONT_FACING gl_FrontFacing
#define POINT_COORD gl_PointCoord
#define DEPTH gl_FragDepth
`
const spatial=`
#ifdef _GD_PACKED_SHADOW
uniform highp sampler2D _gdDepth;
#else
uniform mediump sampler2DShadow _gdDepth;
#endif
uniform mat4 _gdLightVP;
uniform vec3 _gdBias;
uniform vec3 _gdAmbient;
uniform vec4 _gdFog[3];
uniform float _gdOpacity, _gdExposure;
uniform int _gdLightCount;
uniform vec4 _gdLights[${lightsPerType*3*4}];
float ATTENUATION, ALPHA, ROUGHNESS, METALLIC, SPECULAR, SPECULAR_AMOUNT, AO, AO_LIGHT_AFFECT;
float NORMAL_MAP_DEPTH, ALPHA_SCISSOR_THRESHOLD, ALPHA_HASH_SCALE, RIM, RIM_TINT;
float CLEARCOAT, CLEARCOAT_ROUGHNESS;
bool LIGHT_IS_DIRECTIONAL;
const bool LIGHT_IS_AREA=false;
const vec3 LIGHT_AREA_DIFFUSE_MULTIPLIER=vec3(0.0), LIGHT_AREA_SPECULAR_MULTIPLIER=vec3(0.0);
vec3 NORMAL_MAP, BACKLIGHT;
vec4 FOG;
vec3 ALBEDO, EMISSION, LIGHT_VERTEX, DIFFUSE_LIGHT, SPECULAR_LIGHT, LIGHT, LIGHT_COLOR, VIEW;
float _gdVisibility(vec3 p) {
  if (_gdBias.z==0.0) return 1.0;
  vec4 q = _gdLightVP * INV_VIEW_MATRIX * vec4(p,1.0);
  vec3 uv = q.xyz / q.w * .5 + .5;
  if (any(lessThan(uv,vec3(0.0))) || any(greaterThan(uv,vec3(1.0)))) return 1.0;
  uv.z -= _gdBias.x;
  float sum = 0.0;
  for (int i=-1;i<=1;i++) for (int j=-1;j<=1;j++){
#ifdef _GD_PACKED_SHADOW
    vec2 rg=texture(_gdDepth,uv.xy+vec2(i,j)*_gdBias.y).rg;
    sum+=step(uv.z,dot(rg,vec2(256.0,1.0))/257.0);
#else
    sum += texture(_gdDepth,uv + vec3(vec2(i,j)*_gdBias.y,0.0));
#endif
  }
  return mix(1.0, sum/9.0, _gdBias.z);
}
vec3 _gdSRGB(vec3 c) {
  c=max(c,vec3(0.0));
  return mix(12.92*c,1.055*pow(c,vec3(1.0/2.4))-.055,step(vec3(.0031308),c));
}
float _gdFresnel(float v) {
  float s=1.0-clamp(v,0.0,1.0);
  return s*s*s*s*s;
}
float _gdGGX(float nl,float nv,float nh,float rough) {
  float a=max(rough*rough,0.002),a2=a*a;
  float d=nh*nh*(a2-1.0)+1.0;
  float geometry=0.5/max(mix(2.0*nl*nv,nl+nv,a),0.00001);
  return nl*geometry*a2/(PI*d*d);
}
vec3 _gdAtmosphere(vec3 rgb,vec3 pos,vec3 scatter) {
  if (_gdFog[2].w==0.0) return rgb;
  float dist=length(pos),density=_gdFog[0].a;
  float amount=_gdFog[1].w==1.0?
    pow(smoothstep(_gdFog[1].x,_gdFog[1].y,dist),max(.0001,_gdFog[1].z))*density:
    1.0-exp(-dist*density);
  float y=(INV_VIEW_MATRIX*vec4(pos,1.0)).y;
  amount=max(amount,1.0-exp(min(0.0,(y-_gdFog[2].x)*_gdFog[2].y)));
  return mix(rgb,_gdFog[0].rgb+scatter*_gdFog[2].z,clamp(amount,0.0,1.0));
}
`
// Store the high and low bytes of a 16-bit UNORM depth. The sampler returns
// bytes divided by 255, so decoding divides by 65535/255 = 257.
function packDepth(z:string){
  return `
  float _gdZ=floor(clamp(${z},0.0,1.0)*65535.0+0.5);
  _gdResult=vec4(floor(_gdZ/256.0),mod(_gdZ,256.0),0.0,255.0)/255.0;`
}
export function fragmentSource(source:ShaderSource,depth:boolean,packed:boolean){
  const text=depth?source.depthFragment:source.fragment
  if(text)return packed?text.replace('\n','\n#define _GD_PACKED_SHADOW\n'):text
  // Opaque casters need neither material uniforms nor lighting.
  return '#version 300 es\nprecision highp float;\n'+(packed?
    `out vec4 _gdResult; void main(){${packDepth('gl_FragCoord.z')}}`:'void main(){}')
}
// The light() hook sees the same per-light values as the built-in material.
// Colors already include PI. Keep shadow loss local to its owning light.
function lighting(modes:Set<string>,light?:string){
  if(modes.has('unshaded'))return 'vec3 _gdColorOut=ALBEDO+EMISSION;'
  const diffuse=modes.has('diffuse_lambert_wrap')?
    'max(0.0,(ndotl+ROUGHNESS)/((1.0+ROUGHNESS)*(1.0+ROUGHNESS)))':
    modes.has('diffuse_toon')?'smoothstep(-ROUGHNESS,max(ROUGHNESS,.01),ndotl)':
    modes.has('diffuse_lambert')?'nl':
    'nl*(1.0+fd*_gdFresnel(nv))*(1.0+fd*_gdFresnel(nl))'
  const standard=`
    vec3 radiance=LIGHT_COLOR*ATTENUATION;
    float ndotl=dot(NORMAL,LIGHT),nl=max(0.0,ndotl);
    vec3 halfway=normalize(LIGHT+VIEW);
    float nh=max(0.0,dot(NORMAL,halfway)),lh=max(0.0,dot(LIGHT,halfway));
    float fd=2.0*lh*lh*ROUGHNESS-.5;
    float diffuse=${diffuse};
    float coat=CLEARCOAT*(.04+.96*_gdFresnel(lh));
    if (coat>0.0) {
      SPECULAR_LIGHT+=radiance*coat*_gdGGX(nl,nv,nh,mix(.03,.32,CLEARCOAT_ROUGHNESS))*SPECULAR_AMOUNT;
      radiance*=1.0-coat;
    }
    DIFFUSE_LIGHT+=radiance*(diffuse+BACKLIGHT*(1.0-diffuse))/PI;
    if (RIM>0.0)
      DIFFUSE_LIGHT+=radiance*pow(max(.0001,1.0-nv),max(0.0,16.0*(1.0-ROUGHNESS)))*RIM*mix(vec3(1.0),ALBEDO,RIM_TINT);
    ${modes.has('specular_disabled')?'':modes.has('specular_toon')?`
      float mid=(1.0-ROUGHNESS)*(1.0-ROUGHNESS),width=max(.001,ROUGHNESS*.5);
      DIFFUSE_LIGHT+=radiance*mid*smoothstep(mid-width,mid+width,dot(reflect(-LIGHT,NORMAL),VIEW))*SPECULAR_AMOUNT;`:`
      vec3 fresnel=mix(f0,vec3(clamp(50.0*f0.g,0.0,1.0)),_gdFresnel(lh));
      SPECULAR_LIGHT+=radiance*_gdGGX(nl,nv,nh,ROUGHNESS)*fresnel*SPECULAR_AMOUNT;`}
  `
  return `
  float nv=max(0.0,dot(NORMAL,VIEW));
  vec3 f0=mix(vec3(.16*SPECULAR*SPECULAR),ALBEDO,METALLIC);
  for(int i=0;i<_gdLightCount;i++){
    int j=i*4;
    vec4 pos=_gdLights[j],dir=_gdLights[j+1],color=_gdLights[j+2],params=_gdLights[j+3];
    LIGHT_COLOR=color.rgb;
    SPECULAR_AMOUNT=color.a;
    LIGHT_IS_DIRECTIONAL=pos.w==0.0;
    if(LIGHT_IS_DIRECTIONAL){
      LIGHT=dir.xyz;
      ATTENUATION=${modes.has('shadows_disabled')?'1.0':'params.z>0.0?_gdVisibility(LIGHT_VERTEX):1.0'};
      if(_gdFog[2].z>0.0)_gdScatter+=LIGHT_COLOR*pow(max(0.0,dot(-VIEW,LIGHT)),8.0);
    }else{
      vec3 delta=pos.xyz-LIGHT_VERTEX;
      float r=max(.0001,length(delta)),t=r*pos.w;
      if(t>=1.0)continue;
      LIGHT=delta/r;
      float edge=1.0-t*t*t*t;
      ATTENUATION=edge*edge*pow(r,-params.x);
      if(dir.w>=-1.0){
        float aim=dot(LIGHT,dir.xyz);
        if(aim<=dir.w)continue;
        float rim=clamp((1.0-aim)/max(.00001,1.0-dir.w),.0001,1.0);
        ATTENUATION*=1.0-pow(rim,params.y);
      }
    }
    ${light?light+'();':standard}
  }
  vec3 ambient=${modes.has('ambient_light_disabled')?'vec3(0.0)':'_gdAmbient*AO'};
  float direct=mix(1.0,AO,AO_LIGHT_AFFECT);
  vec3 _gdColorOut=ALBEDO*(DIFFUSE_LIGHT*direct+ambient)*(1.0-METALLIC)+SPECULAR_LIGHT*direct+EMISSION;
  ${(typeof GDMINI_SPATIAL_SKY==='undefined'||GDMINI_SPATIAL_SKY)&&!modes.has('ambient_light_disabled')?
    skyLighting(!modes.has('specular_disabled')):''}
  `
}
function uniformValue(type:string,expr:string,hints:string[]){
  if(type==='sampler2D')return null
  const raw=expr.trim().replace(/^(?:[bi]?vec[234]|float|int)\(([\s\S]*)\)$/,'$1')
  if(type==='bool')return raw==='true'
  const a=raw.split(',').map(v=>Number(v.trim().replace(/f$/,'')))
  if(!a.every(Number.isFinite))throw Error('Unsupported shader default '+expr)
  const [x,y=x,z=x,w=x]=a
  if(type==='vec2')return new Vector2(x,y)
  if(type==='vec3')return new Vector3(x,y,z)
  if(type==='vec4')return hints.includes('source_color')?new Color(x,y,z,w):new Vector4(x,y,z,w)
  if(type==='float'||type==='int')return x
  throw Error('Unsupported shader uniform '+type)
}
const split=(s:string)=>s.split(',').map(x=>x.trim()).filter(Boolean)
function functions(code:string){
  const fns:{name:string,body:string}[]=[]
  const entries:Record<string,string>=Object.create(null)
  const start=/\b(?:void|bool|int|uint|float|[iub]?vec[234]|mat[234])\s+(\w+)\s*\([^;{}]*\)\s*\{/g
  let m,decl='',last=0
  while((m=start.exec(code))){
    let level=1,i=start.lastIndex
    for(;level&&i<code.length;i++){
      if(code[i]==='{')level++
      if(code[i]==='}')level--
    }
    if(level)throw Error('Missing } in '+m[1])
    const name=m[1]
    let body=code.slice(m.index,i)
    // Moving declarations above functions can put a later varying in the
    // same GLSL namespace as a stage entry. Only rename the function header
    // and our generated call, never reads or writes of the user's variable.
    if(name==='vertex'||name==='fragment'||name==='light'){
      let id='_gd_'+name
      for(let n=1;code.includes(id);n++)id='_gd_'+name+n
      entries[name]=id
      body=body.replace(name,id)
    }
    fns.push({name,body})
    decl+=code.slice(last,m.index)
    last=start.lastIndex=i
  }
  // Dependencies such as dFdx, discard, and fragment-to-light varyings
  // must stay out of the vertex stage even if the helper is never called.
  const stage=(...roots:string[])=>{
    const names=new Set(roots)
    let before
    do{
      before=names.size
      for(const fn of fns)if(names.has(fn.name)){
        const calls=/\b(\w+)\s*\(/g
        let call
        while((call=calls.exec(fn.body)))names.add(call[1])
      }
    }while(names.size!==before)
    return fns.filter(f=>names.has(f.name)).map(f=>f.body).join('\n')
  }
  return {decl:decl+code.slice(last),vertex:stage('vertex'),fragment:stage('fragment','light'),entries}
}
const cached=new Map<string,ShaderSource>()
// Godot permits several ES reserved words as identifiers. Keep the external
// uniform names intact for set_shader_parameter and per-instance overrides.
const keywords=/\b(?:cast|long|short|half|input|output|sample|filter|common|partition|active|resource|superp|namespace|using|fixed|public|static|class|union|enum|typedef|template|this|packed|goto|inline|noinline|volatile)\b/g
export function shaderIdentifier(key:string){return key.replace(keywords,'_gdId_$&')}
export function shaderSource(source:string):ShaderSource{
  const old=cached.get(source)
  if(old)return old
  let code=source.replace(/\/\*[\s\S]*?\*\//g,' ').replace(/\/\/[^\n]*/g,'')
  const head=/\bshader_type\s+(\w+)\s*;/.exec(code)
  if(!head||!['spatial','canvas_item'].includes(head[1]))throw Error('Expected spatial or canvas_item shader')
  const canvas=head[1]==='canvas_item',modes=new Set<string>()
  const prefix=preamble(canvas)
  const uniforms=new Map<string,Uniform>()
  code=code.replace(head[0],'').replace(/\brender_mode\s+([^;]+);/g,(_,list)=>{
    for(const name of split(list))modes.add(name)
    return ''
  }).replace(/\bgroup_uniforms[^;]*;/g,'')
    .replace(/\b(instance\s+)?uniform\s+(\w+)\s+(\w+)\s*(\[[^\]]+\])?\s*(?::([^;=]+))?\s*(?:=([^;]+))?;/g,
      (_,instance,type,name,dim='',hints='',expr='')=>{
        const flags=split(hints)
        let value
        if(type.startsWith('mat')){
          const identity=/^(mat[34])\s*\(\s*1(?:\.0*)?f?\s*\)$/.exec(expr.trim())
          if((type!=='mat3'&&type!=='mat4')||instance||dim||flags.length||(expr&&identity?.[1]!==type))
            throw Error('Unsupported shader matrix uniform '+type+' '+name+dim+(expr?' = '+expr.trim():''))
          value=type==='mat3'?new Basis():new Transform3D()
        }else{
          if(dim&&(type==='sampler2D'||expr))throw Error('Unsupported shader array declaration '+name)
          value=uniformValue(type,expr,flags)
        }
        uniforms.set(name,{name,type,instance:!!instance,hints:flags,value:dim?[]:value})
        return `uniform ${type} ${name}${dim};`
      })
    .replace(/\bconst\s+(\w+)(\s+\w+\s*\[\s*\d+\s*\]\s*=\s*)\{([^{}]+)\}\s*;/g,'const $1$2$1[]($3);')
  const {decl,vertex,fragment,entries}=functions(code)
  const fragmentCall=entries.fragment?entries.fragment+'();':''
  const declarations=(vert:boolean)=>decl.replace(/\bvarying\s+(?:(flat|smooth)\s+)?(\w+)\s+(\w+)\s*;/g,
    (_,style,type,name)=>{
      const varying=new RegExp('\\b'+name+'\\b').test(vertex)
      return (varying?(style?style+' ':'')+(vert?'out ':'in '):'')+type+' '+name+';'
    })
  const skip=modes.has('skip_vertex_transform')
  const world=modes.has('world_vertex_coords')
  const cutout=/\bALPHA_(?:SCISSOR_THRESHOLD|HASH_SCALE)\b/.test(fragment)
  const prepass=modes.has('depth_prepass_alpha')
  const tiling=/\bNORMAL_MAP\b/.test(fragment)
  const needsDepth=!canvas&&(cutout||prepass||/\b(?:discard|DEPTH)\b/.test(fragment))
  const coords=canvas?'vec2 VERTEX;\n':'vec3 VERTEX;\n'
  const vs=prefix+input+interp.replace(/@/g,'out')+coords+declarations(true)+'\n'+vertex+`
void main(){
  MODEL_MATRIX=_gdInstanced?_gdModel*_gdPose:_gdModel;
  INSTANCE_CUSTOM=_gdInstanced?_gdCustom:vec4(0.0);
  MODELVIEW_MATRIX=VIEW_MATRIX*MODEL_MATRIX;
  VERTEX=${canvas?'_gdRect.xy+_gdPos.xy*_gdRect.zw':'_gdPos'};
  UV=_gdUVRect.xy+_gdUV*_gdUVRect.zw;
  UV2=_gdUV2;
  NORMAL=_gdNormal;
  TANGENT=_gdTangent.xyz;
  /*bone_pose*/
  BINORMAL=cross(NORMAL,TANGENT)*_gdTangent.w;
  POINT_SIZE=1.0;
  COLOR=_gdColor*_gdTint*(_gdInstanced?_gdColorMul:vec4(1.0));
  ${world?`VERTEX=(MODEL_MATRIX*vec4(VERTEX,1.0)).xyz;NORMAL=MODEL_NORMAL_MATRIX*NORMAL;
    TANGENT=mat3(MODEL_MATRIX)*TANGENT;BINORMAL=mat3(MODEL_MATRIX)*BINORMAL;`:''}
  ${entries.vertex?entries.vertex+'();':''}
  ${canvas?
    `_gdEye=(${skip?'':'MODEL_MATRIX*'}vec4(VERTEX,0.0,1.0)).xyz;
     _gdN=NORMAL;`:
    `_gdEye=${skip?'VERTEX':'('+(world?'VIEW_MATRIX':'MODELVIEW_MATRIX')+'*vec4(VERTEX,1.0)).xyz'};
     _gdN=${skip?'NORMAL':world?'mat3(VIEW_MATRIX)*NORMAL':'transpose(inverse(mat3(MODELVIEW_MATRIX)))*NORMAL'};`}
  _gdCoord=UV;_gdCoord2=UV2;_gdTinted=COLOR;
  _gdT=${skip||canvas?'':world?'mat3(VIEW_MATRIX)*':'mat3(MODELVIEW_MATRIX)*'}TANGENT;
  _gdB=${skip||canvas?'':world?'mat3(VIEW_MATRIX)*':'mat3(MODELVIEW_MATRIX)*'}BINORMAL;
  gl_PointSize=POINT_SIZE;
  gl_Position=${/\bPOSITION\s*=/.test(vertex)?'POSITION':'PROJECTION_MATRIX*vec4(_gdEye,1.0)'};
}`
  const sky=(typeof GDMINI_SPATIAL_SKY==='undefined'||GDMINI_SPATIAL_SKY)&&!canvas&&
    !modes.has('unshaded')&&!modes.has('ambient_light_disabled')?skyHeader:''
  const tone=(typeof GDMINI_SPATIAL_ENVIRONMENT==='undefined'||GDMINI_SPATIAL_ENVIRONMENT)&&!canvas?toneShader:''
  const fs=prefix+output+interp.replace(/@/g,'in')+coords+(canvas?'uniform vec4 _gdUVClip;\n':spatial)+sky+tone+declarations(false)+'\n'+fragment+`
void main(){
  MODEL_MATRIX=_gdModel;
  MODELVIEW_MATRIX=VIEW_MATRIX*MODEL_MATRIX;
  SCREEN_UV=(gl_FragCoord.xy-_gdOrigin)*_gdScale;
  SCREEN_UV.y=1.0-SCREEN_UV.y;
  VERTEX=_gdEye${canvas?'.xy':''};
  UV=_gdCoord;UV2=_gdCoord2;
  COLOR=_gdTinted;
  NORMAL=normalize(_gdN);
  TANGENT=normalize(_gdT);BINORMAL=normalize(_gdB);
  ${canvas?
    `vec2 _gdSampleUV=_gdUVClip.x<=_gdUVClip.z?clamp(UV,_gdUVClip.xy,_gdUVClip.zw):UV;
     COLOR*=texture(TEXTURE,_gdSampleUV);
     ${fragmentCall}
     _gdResult=COLOR;`:
    `ALBEDO=vec3(1.0);ALPHA=1.0;EMISSION=vec3(0.0);METALLIC=0.0;ROUGHNESS=1.0;SPECULAR=0.5;
     LIGHT_VERTEX=VERTEX;VIEW=PROJECTION_MATRIX[3].w==1.0?vec3(0.0,0.0,1.0):normalize(-VERTEX);
     NORMAL_MAP=vec3(.5,.5,1.0);NORMAL_MAP_DEPTH=1.0;
     ALPHA_SCISSOR_THRESHOLD=0.0;ALPHA_HASH_SCALE=0.0;AO=1.0;AO_LIGHT_AFFECT=0.0;
     RIM=0.0;RIM_TINT=0.0;BACKLIGHT=vec3(0.0);CLEARCOAT=0.0;CLEARCOAT_ROUGHNESS=.5;
     FOG=vec4(0.0);
     DIFFUSE_LIGHT=vec3(0.0);SPECULAR_LIGHT=vec3(0.0);
     ${fragmentCall}
     ${cutout?`
       if(ALPHA<ALPHA_SCISSOR_THRESHOLD)discard;
       if(ALPHA_HASH_SCALE>0.0){
         vec2 cell=floor(gl_FragCoord.xy*ALPHA_HASH_SCALE);
         float threshold=fract(52.982*fract(dot(cell,vec2(.06711,.00583))));
         if(ALPHA<=threshold)discard;
       }
       ALPHA=1.0;`:''}
#ifdef _GD_DEPTH_PASS
     ${prepass?'if(ALPHA*_gdOpacity<.99)discard;':''}
#ifdef _GD_PACKED_SHADOW
     ${packDepth(/\bDEPTH\b/.test(fragment)?'gl_FragDepth':'gl_FragCoord.z')}
#endif
#else
     ${tiling?`
       vec2 mapXY=NORMAL_MAP.xy*2.0-1.0;
       vec3 mapped=mapXY.x*TANGENT+mapXY.y*BINORMAL+sqrt(max(0.0,1.0-dot(mapXY,mapXY)))*NORMAL;
       NORMAL=normalize(mix(NORMAL,mapped,NORMAL_MAP_DEPTH));`:''}
     vec3 _gdScatter=vec3(0.0);
     ${lighting(modes,entries.light)}
     ${modes.has('fog_disabled')?'':'_gdColorOut=_gdAtmosphere(_gdColorOut,VERTEX,_gdScatter);'}
     _gdColorOut=mix(_gdColorOut,FOG.rgb,FOG.a);
     _gdResult=vec4(_gdSRGB(${tone?'_gdTonemap(_gdColorOut*_gdExposure)':'_gdColorOut*_gdExposure'}),ALPHA*_gdOpacity);
#endif`}
}`
  const compiled=shaderIdentifier(fs)
  const depthFragment=needsDepth?compiled.replace('\n','\n#define _GD_DEPTH_PASS\n'):undefined
  const result={canvas,uniforms,modes,vertex:shaderIdentifier(vs),fragment:compiled,depthFragment,
    alpha:canvas||!cutout&&/\bALPHA\b/.test(fragment)}
  cached.set(source,result)
  return result
}

// Godot shader code is close to GLSL ES 3.00. Keep the authored expressions,
// split the entry points and provide the built-ins for each programmable stage.
import {Vector2,Vector3,Vector4,Color} from '../value.js'

type Uniform={name:string,type:string,instance:boolean,hints:string[],value:any}
export interface ShaderSource {
  canvas:boolean
  modes:Set<string>
  uniforms:Map<string,Uniform>
  vertex:string
  fragment:string
  alpha:boolean
}
const prefix=`#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DShadow;
#define CURRENT_RENDERER 0
#define RENDERER_MOBILE 1
#define PI 3.141592653589793
#define TAU 6.283185307179586
#define E 2.718281828459045
uniform float TIME;
uniform mat4 _gdModel, VIEW_MATRIX, INV_VIEW_MATRIX, PROJECTION_MATRIX;
uniform vec2 VIEWPORT_SIZE, TEXTURE_PIXEL_SIZE;
mat4 MODEL_MATRIX;
vec4 INSTANCE_CUSTOM;
uniform sampler2D TEXTURE;
#define CAMERA_POSITION_WORLD INV_VIEW_MATRIX[3].xyz
#define NODE_POSITION_WORLD MODEL_MATRIX[3].xyz
#define MODEL_NORMAL_MATRIX transpose(inverse(mat3(MODEL_MATRIX)))
mat4 MODELVIEW_MATRIX;
vec2 UV, UV2;
vec4 COLOR;
vec3 NORMAL;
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
uniform bool _gdInstanced;
#define INSTANCE_ID gl_InstanceID
#define VERTEX_ID gl_VertexID
vec4 POSITION;
`
const interp=`
@ vec3 _gdEye, _gdN;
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
`
const spatial=`
uniform mediump sampler2DShadow _gdDepth;
uniform mat4 _gdLightVP;
uniform vec3 _gdBias;
uniform vec3 _gdSun, _gdLight, _gdAmbient;
uniform float _gdOpacity;
float ATTENUATION, ALPHA, ROUGHNESS, METALLIC, SPECULAR;
vec3 ALBEDO, EMISSION, LIGHT_VERTEX, DIFFUSE_LIGHT, SPECULAR_LIGHT, LIGHT, LIGHT_COLOR, VIEW;
float _gdVisibility(vec3 p) {
  if (_gdBias.z==0.0) return 1.0;
  vec4 q = _gdLightVP * INV_VIEW_MATRIX * vec4(p,1.0);
  vec3 uv = q.xyz / q.w * .5 + .5;
  if (any(lessThan(uv,vec3(0.0))) || any(greaterThan(uv,vec3(1.0)))) return 1.0;
  uv.z -= _gdBias.x;
  float sum = 0.0;
  for (int i=-1;i<=1;i++) for (int j=-1;j<=1;j++)
    sum += texture(_gdDepth,uv + vec3(vec2(i,j)*_gdBias.y,0.0));
  return mix(1.0, sum/9.0, _gdBias.z);
}
vec3 _gdSRGB(vec3 c) {
  c=max(c,vec3(0.0));
  return mix(12.92*c,1.055*pow(c,vec3(1.0/2.4))-.055,step(vec3(.0031308),c));
}
`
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
  const start=/\b(?:void|bool|int|uint|float|[iub]?vec[234]|mat[234])\s+(\w+)\s*\([^;{}]*\)\s*\{/g
  let m,decl='',last=0
  while((m=start.exec(code))){
    let level=1,i=start.lastIndex
    for(;level&&i<code.length;i++){
      if(code[i]==='{')level++
      if(code[i]==='}')level--
    }
    if(level)throw Error('Missing } in '+m[1])
    fns.push({name:m[1],body:code.slice(m.index,i)})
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
  return {decl:decl+code.slice(last),vertex:stage('vertex'),fragment:stage('fragment','light'),
    light:fns.some(f=>f.name==='light'),hasFragment:fns.some(f=>f.name==='fragment')}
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
  const uniforms=new Map<string,Uniform>()
  code=code.replace(head[0],'').replace(/\brender_mode\s+([^;]+);/g,(_,list)=>{
    for(const name of split(list))modes.add(name)
    return ''
  }).replace(/\bgroup_uniforms[^;]*;/g,'')
    .replace(/\b(instance\s+)?uniform\s+(\w+)\s+(\w+)\s*(\[[^\]]+\])?\s*(?::([^;=]+))?\s*(?:=([^;]+))?;/g,
      (_,instance,type,name,dim='',hints='',expr='')=>{
        const flags=split(hints)
        if(dim&&(type==='sampler2D'||expr))throw Error('Unsupported shader array declaration '+name)
        const value=uniformValue(type,expr,flags)
        uniforms.set(name,{name,type,instance:!!instance,hints:flags,value:dim?[]:value})
        return `uniform ${type} ${name}${dim};`
      })
    .replace(/\bconst\s+(\w+)(\s+\w+\s*\[\s*\d+\s*\]\s*=\s*)\{([^{}]+)\}\s*;/g,'const $1$2$1[]($3);')
  const {decl,vertex,fragment,light,hasFragment}=functions(code)
  const declarations=(vert:boolean)=>decl.replace(/\bvarying\s+(?:(flat|smooth)\s+)?(\w+)\s+(\w+)\s*;/g,
    (_,style,type,name)=>{
      const varying=new RegExp('\\b'+name+'\\b').test(vertex)
      return (varying?(style?style+' ':'')+(vert?'out ':'in '):'')+type+' '+name+';'
    })
  const skip=modes.has('skip_vertex_transform')
  const world=modes.has('world_vertex_coords')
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
  COLOR=_gdColor*_gdTint*(_gdInstanced?_gdColorMul:vec4(1.0));
  ${world?'VERTEX=(MODEL_MATRIX*vec4(VERTEX,1.0)).xyz;NORMAL=MODEL_NORMAL_MATRIX*NORMAL;':''}
  ${vertex?'vertex();':''}
  ${canvas?
    `_gdEye=(${skip?'':'MODEL_MATRIX*'}vec4(VERTEX,0.0,1.0)).xyz;
     _gdN=NORMAL;`:
    `_gdEye=${skip?'VERTEX':'('+(world?'VIEW_MATRIX':'MODELVIEW_MATRIX')+'*vec4(VERTEX,1.0)).xyz'};
     _gdN=${skip?'NORMAL':world?'mat3(VIEW_MATRIX)*NORMAL':'transpose(inverse(mat3(MODELVIEW_MATRIX)))*NORMAL'};`}
  _gdCoord=UV;_gdCoord2=UV2;_gdTinted=COLOR;
  gl_Position=${/\bPOSITION\s*=/.test(vertex)?'POSITION':'PROJECTION_MATRIX*vec4(_gdEye,1.0)'};
}`
  const fs=prefix+output+interp.replace(/@/g,'in')+coords+(canvas?'':spatial)+declarations(false)+'\n'+fragment+`
void main(){
  MODEL_MATRIX=_gdModel;
  MODELVIEW_MATRIX=VIEW_MATRIX*MODEL_MATRIX;
  SCREEN_UV=(gl_FragCoord.xy-_gdOrigin)*_gdScale;
  SCREEN_UV.y=1.0-SCREEN_UV.y;
  VERTEX=_gdEye${canvas?'.xy':''};
  UV=_gdCoord;UV2=_gdCoord2;
  COLOR=_gdTinted;
  NORMAL=normalize(_gdN);
  ${canvas?
    `COLOR*=texture(TEXTURE,UV);
     ${hasFragment?'fragment();':''}
     _gdResult=COLOR;`:
    `ALBEDO=vec3(1.0);ALPHA=1.0;EMISSION=vec3(0.0);METALLIC=0.0;ROUGHNESS=1.0;SPECULAR=0.5;
     LIGHT_VERTEX=VERTEX;VIEW=normalize(-VERTEX);
     DIFFUSE_LIGHT=vec3(0.0);SPECULAR_LIGHT=vec3(0.0);
     ${hasFragment?'fragment();':''}
     LIGHT=_gdSun;LIGHT_COLOR=_gdLight;
     ATTENUATION=${modes.has('shadows_disabled')?'1.0':'_gdVisibility(LIGHT_VERTEX)'};
     ${modes.has('unshaded')?'DIFFUSE_LIGHT=vec3(1.0);':light?'light();':
       'DIFFUSE_LIGHT=_gdAmbient+_gdLight*max(0.0,dot(NORMAL,LIGHT))*ATTENUATION;'}
     _gdResult=vec4(_gdSRGB(ALBEDO*DIFFUSE_LIGHT+SPECULAR_LIGHT+EMISSION),ALPHA*_gdOpacity);`}
}`
  const result={canvas,uniforms,modes,vertex:shaderIdentifier(vs),fragment:shaderIdentifier(fs),alpha:canvas||/\bALPHA\b/.test(fragment)}
  cached.set(source,result)
  return result
}

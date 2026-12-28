import {Vector4} from './value.js'
import type {DrawCommand,Texture,UniformSpec,UniformValue} from './ports.js'

type Input={normal:Texture;specular?:Texture|null;shine?:Vector4;axes:Vector4;
  filter:'nearest'|'linear';repeat:boolean|'mirror';key:number}

function packed(n:number){return Math.trunc(Math.min(1,Math.max(0,n))*255)/255}

export function normalInput(cmd:DrawCommand):Input|undefined{
  if(cmd.kind==='rect')return
  const tex=cmd.kind==='image'?cmd.texture:cmd.mesh?.texture
  const maps=tex?.canvasMaps
  if(!maps?.normal_texture)return
  const [a,b,c,d]=cmd.transform,x=Math.hypot(a,b),y=Math.hypot(c,d)
  if(!x||!y)return
  const sx=(cmd.kind==='image'&&cmd.flipH?-1:1)/x,sy=(cmd.kind==='image'&&cmd.flipV?-1:1)/y
  const axis=new Vector4(a*sx,b*sx,c*sy,d*sy)
  const mode=maps.texture_repeat||cmd.repeat
  const filter=cmd.sampling??'linear',repeat=mode===3?'mirror':mode===2,spec=maps.specular_shininess<.999
  const key=1+(filter==='nearest'?1:0)+(repeat==='mirror'?8:repeat?2:0)+(spec?4:0)
  const input:Input={normal:maps.normal_texture,axes:axis,filter,repeat,key}
  if(spec){
    const s=maps.specular_color
    input.shine=new Vector4(packed(s.r),packed(s.g),packed(s.b),packed(maps.specular_shininess))
    input.specular=maps.specular_texture
  }
  return input
}

export function normalValues(input:Input,values:Map<string,UniformValue>){
  values.set('gmNormal',input.normal)
  values.set('gmAxes',input.axes)
  if(input.shine){
    values.set('gmSpecular',input.specular??null)
    values.set('gmShine',input.shine)
  }
}

// Compatibility decodes XY from the texture, flips Y and reconstructs Z.
// Godot uses the normalized basis of the item, so a nonuniform sprite scale
// changes the covered area without stretching the sampled normal.
export function normalShader(input:Input,uniforms:UniformSpec[]){
  const {filter,repeat}=input
  uniforms.push({name:'gmNormal',type:'sampler2D',filter,repeat},{name:'gmAxes',type:'vec4'})
  let header=`
uniform sampler2D gmNormal;
uniform bool gmOriginOfgmNormal;
uniform vec4 gmAxes;
`
  let setup=`
    vec2 gmXY=gmOriented(gmNormal,gmOriginOfgmNormal,UV).rg*vec2(2.0,-2.0)+vec2(-1.0,1.0);
    vec3 gmN=normalize(vec3(mat2(gmAxes.xy,gmAxes.zw)*gmXY,sqrt(max(0.0,1.0-dot(gmXY,gmXY)))));
  `
  if(input.shine){
    uniforms.push({name:'gmSpecular',type:'sampler2D',filter,repeat},{name:'gmShine',type:'vec4'})
    header+=`
uniform sampler2D gmSpecular;
uniform bool gmOriginOfgmSpecular;
uniform vec4 gmShine;
`
    setup+=`
    vec4 gmGloss=gmOriented(gmSpecular,gmOriginOfgmSpecular,UV)*gmShine;
    float gmExponent=exp2(15.0*gmGloss.a-1.0);
    `
  }
  return {header,setup}
}

export function normalContribution(i:number,point:boolean,specular:boolean){
  const toLight=point?`vec3(lamp.xy-gmPixel,gmHeight${i})`:
    `vec3(-lamp.xy*(1.0-gmHeight${i}),gmHeight${i})`
  return `
      vec3 gmDelta=${toLight};
      vec3 gmL=gmDelta/max(length(gmDelta),.000001);
      float gmLambert=max(dot(gmN,gmL),0.0);
      amount.rgb*=gmLambert;
      ${specular?`
      vec3 gmHalf=normalize(gmL+vec3(0.0,0.0,1.0));
      float gmHighlight=pow(max(dot(gmN,gmHalf),0.0),gmExponent)*(gmExponent+8.0)/(8.0*PI);
      amount.rgb+=gmGloss.rgb*energy.rgb*gmHighlight/max(4.0*max(gmN.z,0.0)*gmLambert,.75);
      `:''}
  `
}

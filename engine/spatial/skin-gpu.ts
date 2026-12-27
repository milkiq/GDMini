import type {GL,Handle} from './graphics-port.js'
import type {ShaderSource} from './shader.js'
import type {Surface} from './resources.js'
import {influences,type Palette} from './skeleton.js'

const variants=/* @__PURE__ */new WeakMap<ShaderSource,Map<number,ShaderSource>>()
export function skinShader(shader:ShaderSource,surface:Surface){
  const count=influences(surface)
  if(!count)return shader
  let byCount=variants.get(shader)
  if(!byCount){byCount=new Map();variants.set(shader,byCount)}
  const old=byCount.get(count)
  if(old)return old
  // Three RGBA texels per bind transform. This keeps the vertex uniform
  // budget independent of the number of bones in the imported character.
  const fields=`
layout(location=12) in vec4 _gdBones;
layout(location=13) in vec4 _gdWeights;
${count===8?'layout(location=14) in vec4 _gdBones2;\nlayout(location=15) in vec4 _gdWeights2;':''}
uniform highp sampler2D _gdSkeleton;
void _gdSkin(inout mat3x4 m,inout float total,vec4 bones,vec4 weights){
  for(int j=0;j<4;j++){
    int i=int(bones[j]);
    if(weights[j]<=0.0||i<0||i>=textureSize(_gdSkeleton,0).y)continue;
    m+=weights[j]*mat3x4(texelFetch(_gdSkeleton,ivec2(0,i),0),
                         texelFetch(_gdSkeleton,ivec2(1,i),0),
                         texelFetch(_gdSkeleton,ivec2(2,i),0));
    total+=weights[j];
  }
}
`
  const transform=`
  mat3x4 _gdRows=mat3x4(0.0);
  float _gdWeight=0.0;
  _gdSkin(_gdRows,_gdWeight,_gdBones,_gdWeights);
  ${count===8?'_gdSkin(_gdRows,_gdWeight,_gdBones2,_gdWeights2);':''}
  if(_gdWeight>0.0){
    VERTEX=(vec4(VERTEX,1.0)*_gdRows)/_gdWeight;
    NORMAL=normalize(vec4(NORMAL,0.0)*_gdRows);
    TANGENT=normalize(vec4(TANGENT,0.0)*_gdRows);
  }
`
  const vertex=shader.vertex.replace('/*bone_inputs*/',fields).replace('/*bone_pose*/',transform)
  const result={...shader,vertex}
  byCount.set(count,result)
  return result
}

type Upload={texture:Handle,version:number,frame:number,height:number}
export class SkinDevice {
  private readonly palettes=new Map<Palette,Upload>()
  constructor(private readonly gl:GL){}
  attributes(surface:Surface,buffers:Handle[]){
    const count=influences(surface),gl=this.gl
    if(!count)return
    for(const slot of [10,11] as const){
      const buffer=gl.createBuffer()
      if(!buffer)throw Error('Cannot allocate skin array')
      buffers.push(buffer)
      gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
      gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(surface[slot]!),gl.STATIC_DRAW)
      for(let i=0;i<count;i+=4){
        const attribute=12+slot-10+i/2
        gl.enableVertexAttribArray(attribute)
        gl.vertexAttribPointer(attribute,4,gl.FLOAT,false,count*4,i*4)
      }
    }
  }
  bind(unit:number,uniform:Handle,palette:Palette,frame:number){
    const gl=this.gl,height=palette.data.length/12
    let item=this.palettes.get(palette)
    if(!item){
      if(!height||height>Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)))throw RangeError('Skin exceeds texture height')
      const texture=gl.createTexture()
      if(!texture)throw Error('Cannot allocate skin palette')
      item={texture,version:-1,frame,height:0}
      this.palettes.set(palette,item)
    }
    item.frame=frame
    gl.activeTexture(gl.TEXTURE0+unit)
    gl.bindSampler(unit,null)
    gl.bindTexture(gl.TEXTURE_2D,item.texture)
    if(item.height!==height){
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,3,height,0,gl.RGBA,gl.FLOAT,palette.data)
      item.height=height
    }else if(item.version!==palette.version){
      gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,3,height,gl.RGBA,gl.FLOAT,palette.data)
    }
    item.version=palette.version
    gl.uniform1i(uniform,unit)
  }
  finish(cutoff:number){
    for(const [key,item] of this.palettes)if(item.frame<cutoff){
      this.gl.deleteTexture(item.texture)
      this.palettes.delete(key)
    }
  }
}

import type {GL,Handle} from './graphics-port.js'
import {Color} from '../value.js'
import type {Affine} from '../ports.js'
import {parts} from './values.js'
import {Basis,Transform3D} from './math.js'
import {fragmentSource,shaderIdentifier,type ShaderSource} from './shader.js'
import {Texture,type Surface} from './resources.js'
import type {MultiMesh} from './multi-mesh.js'
import {CanvasBatch} from './canvas-batch.js'
import {InstanceDevice} from './instance-gpu.js'
import {SkinDevice} from './skin-gpu.js'
import type {Palette} from './skeleton.js'
import type {SkyFrame} from './sky-render.js'
import {HDRTexture,uploadHDR} from './hdr.js'
declare const GDMINI_SPATIAL_SKIN:boolean
declare const GDMINI_SPATIAL_MORPH:boolean
declare const GDMINI_SPATIAL_INSTANCING:boolean
declare const GDMINI_SPATIAL_SKY:boolean
declare const GDMINI_SPATIAL_HDR:boolean
declare const GDMINI_SPATIAL_ENVIRONMENT:boolean

export type {GL} from './graphics-port.js'
export const white=new Color(1,1,1,1)
const uv=[0,0,1,1]
const canvasFilters=[[],['filter_nearest'],[],['filter_nearest_mipmap'],['filter_linear_mipmap'],
  ['filter_nearest_mipmap_anisotropic'],['filter_linear_mipmap_anisotropic']]
const identity=new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1])
const channels=[[0,3,0],[1,3,1],[4,2,2],[5,2,3],[3,4,4],[2,4,11]] as const
const noFog=Array(12).fill(0)
export function matrix2([a,b,c,d,x,y]:Affine){
  return new Float32Array([a,b,0,0,c,d,0,0,0,0,1,0,x,y,0,1])
}
export function tint(a:Color,b:Color){
  if(a===white)return b
  if(b===white)return a
  return new Color(a.r*b.r,a.g*b.g,a.b*b.b,a.a*b.a)
}
function linear(c:number){return c<=.04045?c/12.92:((c+.055)/1.055)**2.4}
export function linearRGB(c:Color,k=1){return [linear(c.r)*k,linear(c.g)*k,linear(c.b)*k]}
function components(value:any,n:number,srgb:boolean):number[]{
  const a=Array.isArray(value)?value:parts(value)
  // A spatial vector can fill the xyz lanes of a vec4 instance uniform.
  // The remaining lanes start at zero, including after reusing a program.
  if(a.length<n)return components(a.concat(Array(n-a.length).fill(0)),n,srgb)
  return srgb?[linear(a[0]),linear(a[1]),linear(a[2]),...a.slice(3,n)]:a.slice(0,n)
}

export interface Frame {
  projection:Float32Array
  view?:Float32Array
  eye?:Float32Array
  camera?:Float32Array
  width:number
  height:number
  viewport:[number,number,number,number]
  time:number
  ambient?:number[]
  fog?:number[]
  exposure?:number
  tone?:number[]
  sky?:SkyFrame
  packDepth?:boolean
  shadow?:{depth:Handle,matrix:Float32Array,bias:number[],packed:boolean}
}
export interface Draw {
  surface:Surface|CanvasBatch
  shader:ShaderSource
  model:Float32Array
  instance?:Record<string,any>
  params?:Record<string,any>
  texture?:Texture|null
  tint?:Color
  rect?:number[]
  filter?:number
  clip?:boolean
  bounds?:number[]
  opacity?:number
  lights?:number[]
  multi?:MultiMesh|null
  skin?:Palette
  path?:string
}
type ChannelStream={slot:0|1|2,buffer:Handle,data:Float32Array}
type Buffers={vao:Handle,list:Handle[],vertices:number,indices:number,frame:number,vertexBytes?:number,indexBytes?:number,
  streams?:ChannelStream[],revision?:number}
type Sample={texture:Handle,frame:number,revision?:number}
type Uniforms=Record<string,Handle>
type Program={p:Handle,uniforms:Uniforms,lengths:Record<string,number>,frame?:Frame,lights?:number[]}
// A linked program can be reused by materials with differently sized arrays.
// Cover every active element on each draw, including the unset tail.
function uniformArray(values:number[],length:number){
  if(values.length===length)return values
  if(values.length>length)return values.slice(0,length)
  return values.concat(Array(length-values.length).fill(0))
}
function must<T>(v:T|null):T{if(v==null)throw Error('WebGL resource allocation failed');return v}

function program(gl:GL,source:ShaderSource,depth:boolean,packed:boolean,path:string):Program{
  const p=must(gl.createProgram())
  for(const [stage,text] of [
    [gl.VERTEX_SHADER,source.vertex],
    [gl.FRAGMENT_SHADER,fragmentSource(source,depth,packed)]
  ] as const){
    const shader=must(gl.createShader(stage))
    gl.shaderSource(shader,text)
    gl.compileShader(shader)
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)){
      const log=gl.getShaderInfoLog(shader)
      gl.deleteShader(shader);gl.deleteProgram(p)
      throw Error(path+' '+(stage===gl.VERTEX_SHADER?'vertex':'fragment')+' '+log)
    }
    gl.attachShader(p,shader);gl.deleteShader(shader)
  }
  gl.linkProgram(p)
  if(!gl.getProgramParameter(p,gl.LINK_STATUS)){
    const log=gl.getProgramInfoLog(p)
    gl.deleteProgram(p)
    throw Error(path+' link '+log)
  }
  const uniforms:Uniforms=Object.create(null)
  const lengths:Record<string,number>=Object.create(null)
  const count=Number(gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS))
  for(let i=0;i<count;i++){
    const {name,size}=must(gl.getActiveUniform(p,i))
    const key=name.replace(/\[0\]$/,'')
    uniforms[key]=must(gl.getUniformLocation(p,name))
    lengths[key]=size
  }
  return {p,uniforms,lengths}
}

export class Device {
  private frame=0
  private bound?:Program
  private colorPrograms=[new Map<ShaderSource,Program>(),new Map<ShaderSource,Program>()]
  private depthPrograms=[new Map<ShaderSource,Program>(),new Map<ShaderSource,Program>()]
  private meshes=new Map<Surface|CanvasBatch,Buffers>()
  private readonly instances?:InstanceDevice
  private samples=[new Map<any,Sample>(),new Map<any,Sample>()]
  private readonly samplers=new Map<string,Handle>()
  private readonly shadowSlot:number
  private readonly skin?:SkinDevice
  draws=0
  triangles=0
  constructor(readonly gl:GL){
    if(typeof GDMINI_SPATIAL_INSTANCING==='undefined'||GDMINI_SPATIAL_INSTANCING)this.instances=new InstanceDevice(gl)
    if(typeof GDMINI_SPATIAL_SKIN==='undefined'||GDMINI_SPATIAL_SKIN)this.skin=new SkinDevice(gl)
    this.shadowSlot=Number(gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS))-1
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false)
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,gl.NONE)
    gl.frontFace(gl.CW)
    gl.vertexAttrib4f(4,1,1,1,1)
    gl.vertexAttrib4f(1,0,0,1,1)
    gl.vertexAttrib4f(11,1,0,0,1)
  }
  begin(){this.frame++;this.draws=this.triangles=0}
  finish(dispose=false){
    const gl=this.gl,cutoff=dispose?Infinity:this.frame-90
    gl.bindVertexArray(null)
    if(!dispose&&this.frame%30!==0)return
    this.skin?.finish(cutoff)
    for(const [key,item] of this.meshes)if(item.frame<cutoff){
      gl.deleteVertexArray(item.vao)
      for(const b of item.list)gl.deleteBuffer(b)
      this.meshes.delete(key)
    }
    this.instances?.finish(cutoff)
    for(const samples of this.samples)for(const [key,item] of samples)if(item.frame<cutoff){
      gl.deleteTexture(item.texture)
      samples.delete(key)
    }
    if(dispose){
      for(const programs of [...this.colorPrograms,...this.depthPrograms]){
        for(const item of programs.values())gl.deleteProgram(item.p)
        programs.clear()
      }
      for(const sampler of this.samplers.values())gl.deleteSampler(sampler)
      this.samplers.clear()
      this.bound=undefined
    }
  }
  private batchBuffers(batch:CanvasBatch){
    const gl=this.gl
    let entry=this.meshes.get(batch)
    if(!entry){
      const vao=must(gl.createVertexArray()),list:Handle[]=[]
      try{
        list.push(must(gl.createBuffer()))
        list.push(must(gl.createBuffer()))
        gl.bindVertexArray(vao)
        gl.bindBuffer(gl.ARRAY_BUFFER,list[0])
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,list[1])
        gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.FLOAT,false,24,0)
        gl.enableVertexAttribArray(4);gl.vertexAttribPointer(4,4,gl.FLOAT,false,24,8)
      }catch(error){
        gl.deleteVertexArray(vao)
        for(const buffer of list)gl.deleteBuffer(buffer)
        throw error
      }
      entry={list,vao,vertices:0,indices:0,frame:this.frame}
      this.meshes.set(batch,entry)
    }else{
      gl.bindVertexArray(entry.vao)
      entry.frame=this.frame
    }
    if(entry.revision!==batch.revision){
      const vertices=batch.vertices,indices=batch[12]
      gl.bindBuffer(gl.ARRAY_BUFFER,entry.list[0])
      if(vertices.buffer.byteLength>(entry.vertexBytes??0)){
        gl.bufferData(gl.ARRAY_BUFFER,vertices.buffer.byteLength,gl.DYNAMIC_DRAW)
        entry.vertexBytes=vertices.buffer.byteLength
      }
      if(indices.buffer.byteLength>(entry.indexBytes??0)){
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices.buffer.byteLength,gl.DYNAMIC_DRAW)
        entry.indexBytes=indices.buffer.byteLength
      }
      gl.bufferSubData(gl.ARRAY_BUFFER,0,vertices)
      gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER,0,indices)
      entry.vertices=vertices.length/6
      entry.indices=indices.length
      entry.revision=batch.revision
    }
    return entry
  }
  private buffers(surface:Surface|CanvasBatch){
    if(surface instanceof CanvasBatch)return this.batchBuffers(surface)
    const gl=this.gl
    let entry=this.meshes.get(surface)
    if(!entry){
      const list:Handle[]=[],vao=must(gl.createVertexArray())
      let streams:ChannelStream[]|undefined
      gl.bindVertexArray(vao)
      const vertices=surface[0].length/3,indices=surface[12]?.length??0
      if(!vertices||!Number.isInteger(vertices))throw Error('Invalid vertex buffer')
      for(const [slot,width,i] of channels){
        const data=surface[slot]
        if(!data?.length)continue
        if(data.length!==vertices*width)throw Error('Invalid mesh channel '+slot)
        const buffer=must(gl.createBuffer());list.push(buffer)
        gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
        const values=new Float32Array(data)
        if((typeof GDMINI_SPATIAL_MORPH==='undefined'||GDMINI_SPATIAL_MORPH)&&
            surface.streamVersion!==undefined&&(slot===0||slot===1||slot===2)){
          (streams??=[]).push({slot,buffer,data:values})
          gl.bufferData(gl.ARRAY_BUFFER,values,gl.DYNAMIC_DRAW)
        }else gl.bufferData(gl.ARRAY_BUFFER,values,gl.STATIC_DRAW)
        gl.enableVertexAttribArray(i)
        gl.vertexAttribPointer(i,width,gl.FLOAT,false,0,0)
      }
      this.skin?.attributes(surface,list)
      if(indices){
        if(surface[12]!.some(i=>i<0||i>=vertices||!Number.isInteger(i)))throw Error('Triangle index out of range')
        const buffer=must(gl.createBuffer());list.push(buffer)
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,buffer)
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint32Array(surface[12]!),gl.STATIC_DRAW)
      }
      entry={list,vao,vertices,indices,frame:this.frame,streams,revision:surface.streamVersion}
      this.meshes.set(surface,entry)
    }else{
      entry.frame=this.frame
      gl.bindVertexArray(entry.vao)
      if((typeof GDMINI_SPATIAL_MORPH==='undefined'||GDMINI_SPATIAL_MORPH)&&
          entry.streams&&entry.revision!==surface.streamVersion){
        for(const {slot,buffer,data} of entry.streams){
          data.set(surface[slot]!)
          gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
          gl.bufferSubData(gl.ARRAY_BUFFER,0,data)
        }
        entry.revision=surface.streamVersion
      }
    }
    return entry
  }
  private texture(unit:number,tex:Texture|null|undefined,srgb:boolean,hints:string[]){
    const gl=this.gl
    gl.activeTexture(gl.TEXTURE0+unit)
    const external=tex?.$viewport?.$target?.color
    const repeat=hints.includes('repeat_enable'),nearest=hints.some(h=>h.startsWith('filter_nearest'))
    const mip=!external&&hints.some(h=>h.includes('mipmap'))
    const key=[repeat,nearest,mip].join()
    let sampler=this.samplers.get(key)
    if(!sampler){
      sampler=must(gl.createSampler())
      gl.samplerParameteri(sampler,gl.TEXTURE_WRAP_S,repeat?gl.REPEAT:gl.CLAMP_TO_EDGE)
      gl.samplerParameteri(sampler,gl.TEXTURE_WRAP_T,repeat?gl.REPEAT:gl.CLAMP_TO_EDGE)
      gl.samplerParameteri(sampler,gl.TEXTURE_MAG_FILTER,nearest?gl.NEAREST:gl.LINEAR)
      gl.samplerParameteri(sampler,gl.TEXTURE_MIN_FILTER,mip?(nearest?gl.NEAREST_MIPMAP_LINEAR:gl.LINEAR_MIPMAP_LINEAR):
        nearest?gl.NEAREST:gl.LINEAR)
      this.samplers.set(key,sampler)
    }
    gl.bindSampler(unit,sampler)
    if(external){gl.bindTexture(gl.TEXTURE_2D,external);return}
    const image=tex?.source()
    const map=this.samples[+srgb],id=image??(hints.includes('hint_default_black')?'black':'white')
    let item=map.get(id)
    if(item){
      item.frame=this.frame
      gl.bindTexture(gl.TEXTURE_2D,item.texture)
      if(image?.rgba8&&item.revision!==image.revision){
        gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,image.width,image.height,gl.RGBA,gl.UNSIGNED_BYTE,image.rgba8)
        gl.generateMipmap(gl.TEXTURE_2D)
        item.revision=image.revision
      }
      return
    }
    item={texture:must(gl.createTexture()),frame:this.frame,revision:image?.revision}
    map.set(id,item);gl.bindTexture(gl.TEXTURE_2D,item.texture)
    if((typeof GDMINI_SPATIAL_HDR==='undefined'||GDMINI_SPATIAL_HDR)&&tex instanceof HDRTexture){
      uploadHDR(gl,tex,image?.rgba8)
      return
    }
    const fmt=srgb?gl.SRGB8_ALPHA8:gl.RGBA8
    if(image?.rgba8){
      gl.texImage2D(gl.TEXTURE_2D,0,fmt,image.width,image.height,0,gl.RGBA,gl.UNSIGNED_BYTE,image.rgba8)
    }else if(image){
      gl.texImage2D(gl.TEXTURE_2D,0,fmt,gl.RGBA,gl.UNSIGNED_BYTE,image)
    }else{
      const c=id==='black'?0:255
      gl.texImage2D(gl.TEXTURE_2D,0,fmt,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([c,c,c,255]))
    }
    gl.generateMipmap(gl.TEXTURE_2D)
  }
  private setFrame(p:Program,f:Frame){
    const gl=this.gl,u=p.uniforms
    if(u.VIEW_MATRIX)gl.uniformMatrix4fv(u.VIEW_MATRIX,false,f.view??identity)
    if(u.INV_VIEW_MATRIX)gl.uniformMatrix4fv(u.INV_VIEW_MATRIX,false,f.eye??identity)
    if(u.MAIN_CAM_INV_VIEW_MATRIX)gl.uniformMatrix4fv(u.MAIN_CAM_INV_VIEW_MATRIX,false,f.camera??f.eye??identity)
    if(u.PROJECTION_MATRIX)gl.uniformMatrix4fv(u.PROJECTION_MATRIX,false,f.projection)
    if(u.TIME)gl.uniform1f(u.TIME,f.time%3600)
    const [x,y,w,h]=f.viewport
    if(u.VIEWPORT_SIZE)gl.uniform2f(u.VIEWPORT_SIZE,f.width,f.height)
    if(u._gdOrigin)gl.uniform2f(u._gdOrigin,x,y)
    if(u._gdScale)gl.uniform2f(u._gdScale,1/w,1/h)
    if(u._gdAmbient)gl.uniform3fv(u._gdAmbient,f.ambient??[.25,.25,.25])
    if(u._gdExposure)gl.uniform1f(u._gdExposure,f.exposure??1)
    if((typeof GDMINI_SPATIAL_ENVIRONMENT==='undefined'||GDMINI_SPATIAL_ENVIRONMENT)&&u._gdTone)
      gl.uniform4fv(u._gdTone,f.tone??[0,1,0,0])
    if(u._gdFog)gl.uniform4fv(u._gdFog,f.fog??noFog)
    if((typeof GDMINI_SPATIAL_SKY==='undefined'||GDMINI_SPATIAL_SKY)&&u._gdSky)
      gl.uniform4fv(u._gdSky,f.sky?uniformArray(f.sky.data,p.lengths._gdSky*4):[0,0,0,0])
    if(u._gdDepth){
      gl.activeTexture(gl.TEXTURE0+this.shadowSlot)
      gl.bindSampler(this.shadowSlot,null)
      gl.bindTexture(gl.TEXTURE_2D,f.shadow?.depth??null)
      gl.uniform1i(u._gdDepth,this.shadowSlot)
      gl.uniformMatrix4fv(u._gdLightVP,false,f.shadow?.matrix??identity)
      gl.uniform3fv(u._gdBias,f.shadow?.bias??[0,0,0])
    }
    p.frame=f
  }
  draw(f:Frame,cmd:Draw,depth=false){
    const gl=this.gl,{shader,surface}=cmd
    const multi=(typeof GDMINI_SPATIAL_INSTANCING==='undefined'||GDMINI_SPATIAL_INSTANCING)?cmd.multi:null
    const count=multi?(multi.visible_instance_count<0?multi.instance_count:
        Math.min(multi.instance_count,multi.visible_instance_count)):1
    if(!count)return
    // A material may be used with different shadow samplers across viewports.
    // Keep the camera's depth prepass separate from packed shadow writes.
    const packed=!!(depth?f.packDepth:f.shadow?.packed)
    const table=(depth?this.depthPrograms:this.colorPrograms)[+packed]
    let p=table.get(shader)
    if(!p){
      p=program(gl,shader,depth,packed,cmd.path??'material')
      table.set(shader,p)
    }
    if(this.bound!==p){gl.useProgram(p.p);this.bound=p}
    if(p.frame!==f)this.setFrame(p,f)
    const u=p.uniforms,target=cmd.texture,paint=cmd.tint??white
    if(u._gdLightCount&&p.lights!==cmd.lights){
      p.lights=cmd.lights
      gl.uniform1i(u._gdLightCount,(cmd.lights?.length??0)/16)
      if(u._gdLights&&cmd.lights?.length)gl.uniform4fv(u._gdLights,cmd.lights)
    }
    if(u._gdModel)gl.uniformMatrix4fv(u._gdModel,false,cmd.model)
    if(u._gdTint)gl.uniform4f(u._gdTint,paint.r,paint.g,paint.b,paint.a)
    if(u._gdUVRect)gl.uniform4fv(u._gdUVRect,cmd.rect??uv)
    if(u._gdUVClip){
      if(cmd.clip&&target&&cmd.rect){
        const [x,y,w,h]=cmd.rect
        const dx=Math.min(Math.abs(w),1/target.get_width())*.5,dy=Math.min(Math.abs(h),1/target.get_height())*.5
        gl.uniform4f(u._gdUVClip,Math.min(x,x+w)+dx,Math.min(y,y+h)+dy,Math.max(x,x+w)-dx,Math.max(y,y+h)-dy)
      }else gl.uniform4f(u._gdUVClip,1,1,0,0)
    }
    if(u._gdRect)gl.uniform4fv(u._gdRect,cmd.bounds??uv)
    if(u._gdOpacity)gl.uniform1f(u._gdOpacity,cmd.opacity??1)
    if(u._gdInstanced)gl.uniform1i(u._gdInstanced,multi?1:0)
    if(u.TEXTURE_PIXEL_SIZE)gl.uniform2f(u.TEXTURE_PIXEL_SIZE,1/(target?.get_width()||1),1/(target?.get_height()||1))
    let unit=0
    if(cmd.skin&&u._gdSkeleton)this.skin?.bind(unit++,u._gdSkeleton,cmd.skin,this.frame)
    if((typeof GDMINI_SPATIAL_SKY==='undefined'||GDMINI_SPATIAL_SKY)&&u._gdSkyMap){
      this.texture(unit,f.sky?.texture,true,[f.sky?.nearest?'filter_nearest':'filter_linear_mipmap',
        'repeat_enable','hint_default_black'])
      gl.uniform1i(u._gdSkyMap,unit++)
    }
    if(u.TEXTURE){
      this.texture(unit,target,!shader.canvas,canvasFilters[cmd.filter??0]??canvasFilters[0])
      gl.uniform1i(u.TEXTURE,unit++)
    }
    for(const spec of shader.uniforms.values()){
      const key=shaderIdentifier(spec.name),loc=u[key]
      if(!loc)continue
      const v=(spec.instance?cmd.instance:cmd.params)?.[spec.name]??spec.value
      const srgb=!shader.canvas&&spec.hints.includes('source_color')
      const count=p.lengths[key]
      switch(spec.type){
        case 'mat3':{
          if(!(v instanceof Basis))throw TypeError('mat3 '+spec.name+' expects Basis')
          const {x,y,z}=v
          gl.uniformMatrix3fv(loc,false,new Float32Array([x.x,x.y,x.z,y.x,y.y,y.z,z.x,z.y,z.z]))
          break
        }
        case 'mat4':
          if(!(v instanceof Transform3D))throw TypeError('mat4 '+spec.name+' expects Transform3D')
          gl.uniformMatrix4fv(loc,false,v.matrix())
          break
        case 'sampler2D':
          if(unit>=this.shadowSlot)throw Error('Texture unit limit exceeded')
          this.texture(unit,v,srgb,spec.hints)
          gl.uniform1i(loc,unit++)
          break
        case 'float':if(Array.isArray(v))gl.uniform1fv(loc,uniformArray(v,count));else gl.uniform1f(loc,v);break
        case 'bool':case 'int':if(Array.isArray(v))gl.uniform1iv(loc,uniformArray(v,count));else gl.uniform1i(loc,+v);break
        default:{
          const n=Number(spec.type.slice(-1))
          let a:number[]
          if(Array.isArray(v)&&typeof v[0]!=='number'){
            const values:number[]=[]
            for(const entry of v)values.push(...components(entry,n,srgb))
            a=uniformArray(values,count*n)
          }else a=components(v,n,srgb)
          if(n===2)gl.uniform2fv(loc,a)
          else if(n===3)gl.uniform3fv(loc,a)
          else gl.uniform4fv(loc,a)
        }
      }
    }
    const {vertices,indices}=this.buffers(surface)
    const type=surface.primitive??3
    const mode=type===3?gl.TRIANGLES:[gl.POINTS,gl.LINES,gl.LINE_STRIP,gl.TRIANGLES,gl.TRIANGLE_STRIP][type]
    if(mode==null)throw Error('Unsupported mesh primitive '+type)
    if(multi){
      this.instances!.bind(multi,count,this.frame)
      if(indices)gl.drawElementsInstanced(mode,indices,gl.UNSIGNED_INT,0,count)
      else gl.drawArraysInstanced(mode,0,vertices,count)
      for(let i=5;i<11;i++)gl.disableVertexAttribArray(i)
    }else if(indices)gl.drawElements(mode,indices,gl.UNSIGNED_INT,0)
    else gl.drawArrays(mode,0,vertices)
    this.draws++
    if(type===3)this.triangles+=Math.floor((indices||vertices)/3)*count
    else if(type===4)this.triangles+=Math.max(0,(indices||vertices)-2)*count
  }
}

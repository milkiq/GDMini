import type {GL,Handle} from './graphics-port.js'
import {Color,Vector2,Vector3} from '../value.js'
import type {Affine} from '../ports.js'
import {Transform2D} from '../affine.js'
import {parts} from './values.js'
import {shaderIdentifier,type ShaderSource} from './shader.js'
import {Texture,type MultiMesh,type Surface} from './resources.js'

export type {GL} from './graphics-port.js'
export const white=new Color(1,1,1,1)
const uv=[0,0,1,1]
const identity=new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1])
const channels=[[0,3],[1,3],[4,2],[5,2],[3,4]] as const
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
  width:number
  height:number
  viewport:[number,number,number,number]
  time:number
  sun?:Vector3
  light?:number[]
  ambient?:number[]
  shadow?:{depth:Handle,matrix:Float32Array,bias:number[]}
}
export interface Draw {
  surface:Surface
  shader:ShaderSource
  model:Float32Array
  instance?:Record<string,any>
  params?:Record<string,any>
  texture?:Texture|null
  tint?:Color
  rect?:number[]
  bounds?:number[]
  opacity?:number
  multi?:MultiMesh|null
  path?:string
}
type Buffers={vao:Handle,list:Handle[],vertices:number,indices:number,frame:number}
type Sample={texture:Handle,frame:number}
type InstanceBuffer={buffer:Handle,frame:number,values:Float32Array}
type Uniforms=Record<string,Handle>
type Program={p:Handle,uniforms:Uniforms,lengths:Record<string,number>,frame?:Frame}
// A linked program can be reused by materials with differently sized arrays.
// Cover every active element on each draw, including the unset tail.
function uniformArray(values:number[],length:number){
  if(values.length===length)return values
  if(values.length>length)return values.slice(0,length)
  return values.concat(Array(length-values.length).fill(0))
}
function must<T>(v:T|null):T{if(v==null)throw Error('WebGL resource allocation failed');return v}

function program(gl:GL,source:ShaderSource,depth:boolean,path:string):Program{
  const p=must(gl.createProgram())
  for(const [stage,text] of [
    [gl.VERTEX_SHADER,source.vertex],
    [gl.FRAGMENT_SHADER,depth?'#version 300 es\nprecision highp float;\nvoid main(){}':source.fragment]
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
  private colorPrograms=new Map<ShaderSource,Program>()
  private depthPrograms=new Map<ShaderSource,Program>()
  private meshes=new Map<Surface,Buffers>()
  private instances=new Map<MultiMesh,InstanceBuffer>()
  private samples=[new Map<any,Sample>(),new Map<any,Sample>()]
  private readonly samplers=new Map<string,Handle>()
  private readonly shadowSlot:number
  draws=0
  triangles=0
  constructor(readonly gl:GL){
    this.shadowSlot=Number(gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS))-1
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false)
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,gl.NONE)
    gl.frontFace(gl.CW)
    gl.vertexAttrib4f(4,1,1,1,1)
    gl.vertexAttrib3f(1,0,0,1)
  }
  begin(){this.frame++;this.draws=this.triangles=0}
  finish(dispose=false){
    const gl=this.gl,cutoff=dispose?Infinity:this.frame-90
    gl.bindVertexArray(null)
    if(!dispose&&this.frame%30!==0)return
    for(const [key,item] of this.meshes)if(item.frame<cutoff){
      gl.deleteVertexArray(item.vao)
      for(const b of item.list)gl.deleteBuffer(b)
      this.meshes.delete(key)
    }
    for(const [key,item] of this.instances)if(item.frame<cutoff){
      gl.deleteBuffer(item.buffer)
      this.instances.delete(key)
    }
    for(const samples of this.samples)for(const [key,item] of samples)if(item.frame<cutoff){
      gl.deleteTexture(item.texture)
      samples.delete(key)
    }
    if(dispose){
      for(const programs of [this.colorPrograms,this.depthPrograms]){
        for(const item of programs.values())gl.deleteProgram(item.p)
        programs.clear()
      }
      for(const sampler of this.samplers.values())gl.deleteSampler(sampler)
      this.samplers.clear()
      this.bound=undefined
    }
  }
  private buffers(surface:Surface){
    const gl=this.gl
    let entry=this.meshes.get(surface)
    if(!entry){
      const list:Handle[]=[],vao=must(gl.createVertexArray())
      gl.bindVertexArray(vao)
      const vertices=surface[0].length/3,indices=surface[12]?.length??0
      if(!vertices||!Number.isInteger(vertices))throw Error('Invalid vertex buffer')
      for(let i=0;i<channels.length;i++){
        const [slot,width]=channels[i],data=surface[slot]
        if(!data?.length)continue
        if(data.length!==vertices*width)throw Error('Invalid mesh channel '+slot)
        const buffer=must(gl.createBuffer());list.push(buffer)
        gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
        gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),gl.STATIC_DRAW)
        gl.enableVertexAttribArray(i)
        gl.vertexAttribPointer(i,width,gl.FLOAT,false,0,0)
      }
      if(indices){
        if(surface[12]!.some(i=>i<0||i>=vertices||!Number.isInteger(i)))throw Error('Triangle index out of range')
        const buffer=must(gl.createBuffer());list.push(buffer)
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,buffer)
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint32Array(surface[12]!),gl.STATIC_DRAW)
      }
      entry={list,vao,vertices,indices,frame:this.frame}
      this.meshes.set(surface,entry)
    }else{
      entry.frame=this.frame
      gl.bindVertexArray(entry.vao)
    }
    return entry
  }
  private bindInstances(multi:MultiMesh){
    const gl=this.gl,n=multi.instance_count
    let item=this.instances.get(multi)
    if(!item){
      item={frame:-1,buffer:must(gl.createBuffer()),values:new Float32Array(n*24)}
      this.instances.set(multi,item)
    }
    gl.bindBuffer(gl.ARRAY_BUFFER,item.buffer)
    if(item.frame!==this.frame){
      item.frame=this.frame
      if(item.values.length!==n*24)item.values=new Float32Array(n*24)
      for(let i=0;i<n;i++){
        const t=multi.$poses[i],offset=i*24
        item.values.set(t instanceof Transform2D?matrix2(t.affine):t.matrix(),offset)
        item.values.set(parts(multi.$colors[i]),offset+16)
        item.values.set(parts(multi.$custom[i]),offset+20)
      }
      gl.bufferData(gl.ARRAY_BUFFER,item.values,gl.DYNAMIC_DRAW)
    }
    for(let i=0;i<6;i++){
      gl.enableVertexAttribArray(5+i)
      gl.vertexAttribPointer(5+i,4,gl.FLOAT,false,96,i*16)
      gl.vertexAttribDivisor(5+i,1)
    }
  }
  private texture(unit:number,tex:Texture|null|undefined,srgb:boolean,hints:string[]){
    const gl=this.gl
    gl.activeTexture(gl.TEXTURE0+unit)
    const external=tex?.$viewport?.$target?.color
    const repeat=hints.includes('repeat_enable'),nearest=hints.includes('filter_nearest')
    const mip=!external&&hints.some(h=>h.includes('mipmap'))
    const key=[repeat,nearest,mip].join()
    let sampler=this.samplers.get(key)
    if(!sampler){
      sampler=must(gl.createSampler())
      gl.samplerParameteri(sampler,gl.TEXTURE_WRAP_S,repeat?gl.REPEAT:gl.CLAMP_TO_EDGE)
      gl.samplerParameteri(sampler,gl.TEXTURE_WRAP_T,repeat?gl.REPEAT:gl.CLAMP_TO_EDGE)
      gl.samplerParameteri(sampler,gl.TEXTURE_MAG_FILTER,nearest?gl.NEAREST:gl.LINEAR)
      gl.samplerParameteri(sampler,gl.TEXTURE_MIN_FILTER,mip?gl.LINEAR_MIPMAP_LINEAR:nearest?gl.NEAREST:gl.LINEAR)
      this.samplers.set(key,sampler)
    }
    gl.bindSampler(unit,sampler)
    if(external){gl.bindTexture(gl.TEXTURE_2D,external);return}
    const image=tex?.source()
    const map=this.samples[+srgb],id=image??(hints.includes('hint_default_black')?'black':'white')
    let item=map.get(id)
    if(item){
      item.frame=this.frame;gl.bindTexture(gl.TEXTURE_2D,item.texture);return
    }
    item={texture:must(gl.createTexture()),frame:this.frame}
    map.set(id,item);gl.bindTexture(gl.TEXTURE_2D,item.texture)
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
    if(u.PROJECTION_MATRIX)gl.uniformMatrix4fv(u.PROJECTION_MATRIX,false,f.projection)
    if(u.TIME)gl.uniform1f(u.TIME,f.time%3600)
    const [x,y,w,h]=f.viewport
    if(u.VIEWPORT_SIZE)gl.uniform2f(u.VIEWPORT_SIZE,f.width,f.height)
    if(u._gdOrigin)gl.uniform2f(u._gdOrigin,x,y)
    if(u._gdScale)gl.uniform2f(u._gdScale,1/w,1/h)
    if(u._gdSun&&f.sun)gl.uniform3f(u._gdSun,f.sun.x,f.sun.y,f.sun.z)
    if(u._gdLight)gl.uniform3fv(u._gdLight,f.light??[1,1,1])
    if(u._gdAmbient)gl.uniform3fv(u._gdAmbient,f.ambient??[.25,.25,.25])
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
    const gl=this.gl,{shader,surface,multi}=cmd
    const count=multi?(multi.visible_instance_count<0?multi.instance_count:
        Math.min(multi.instance_count,multi.visible_instance_count)):1
    if(!count)return
    const table=depth?this.depthPrograms:this.colorPrograms
    let p=table.get(shader)
    if(!p){
      p=program(gl,shader,depth,cmd.path??'material')
      table.set(shader,p)
    }
    if(this.bound!==p){gl.useProgram(p.p);this.bound=p}
    if(p.frame!==f)this.setFrame(p,f)
    const u=p.uniforms,target=cmd.texture,paint=cmd.tint??white
    if(u._gdModel)gl.uniformMatrix4fv(u._gdModel,false,cmd.model)
    if(u._gdTint)gl.uniform4f(u._gdTint,paint.r,paint.g,paint.b,paint.a)
    if(u._gdUVRect)gl.uniform4fv(u._gdUVRect,cmd.rect??uv)
    if(u._gdRect)gl.uniform4fv(u._gdRect,cmd.bounds??uv)
    if(u._gdOpacity)gl.uniform1f(u._gdOpacity,cmd.opacity??1)
    if(u._gdInstanced)gl.uniform1i(u._gdInstanced,multi?1:0)
    if(u.TEXTURE_PIXEL_SIZE)gl.uniform2f(u.TEXTURE_PIXEL_SIZE,1/(target?.get_width()||1),1/(target?.get_height()||1))
    let unit=0
    if(u.TEXTURE){
      this.texture(unit,target,!shader.canvas,[])
      gl.uniform1i(u.TEXTURE,unit++)
    }
    for(const spec of shader.uniforms.values()){
      const key=shaderIdentifier(spec.name),loc=u[key]
      if(!loc)continue
      const v=(spec.instance?cmd.instance:cmd.params)?.[spec.name]??spec.value
      const srgb=!shader.canvas&&spec.hints.includes('source_color')
      const count=p.lengths[key]
      switch(spec.type){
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
    if(multi){
      this.bindInstances(multi)
      if(indices)gl.drawElementsInstanced(gl.TRIANGLES,indices,gl.UNSIGNED_INT,0,count)
      else gl.drawArraysInstanced(gl.TRIANGLES,0,vertices,count)
      for(let i=5;i<11;i++)gl.disableVertexAttribArray(i)
    }else if(indices)gl.drawElements(gl.TRIANGLES,indices,gl.UNSIGNED_INT,0)
    else gl.drawArrays(gl.TRIANGLES,0,vertices)
    this.draws++;this.triangles+=(indices||vertices)/3*count
  }
}

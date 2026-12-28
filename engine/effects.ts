import type {CanvasEffect,CanvasProgram,UniformSpec,UniformValue,Affine,Texture,TriangleMesh} from './ports.js'
import type {Vector2} from './value.js'
import type {WebGL2Surface} from './webgl.js'

type Handle=object
interface EffectGL extends WebGL2Surface<unknown> {
  readonly RGB:number
  getContextAttributes?():{alpha:boolean}|null
  readonly NEAREST_MIPMAP_NEAREST:number;readonly LINEAR_MIPMAP_LINEAR:number
  uniform1i(location:Handle,x:number):void
  uniform1f(location:Handle,x:number):void
  uniform4f(location:Handle,x:number,y:number,z:number,w:number):void
  createSampler?():Handle|null
  bindSampler?(unit:number,value:Handle|null):void
  samplerParameteri?(sampler:Handle,key:number,value:number):void
  deleteSampler?(value:Handle):void
  copyTexImage2D(target:number,level:number,format:number,x:number,y:number,width:number,height:number,border:number):void
  copyTexSubImage2D(target:number,level:number,left:number,top:number,x:number,y:number,width:number,height:number):void
  generateMipmap(target:number):void
}
type Image={id:Handle;w:number;h:number}
type Box=readonly [number,number,number,number]
type Linked={program:Handle;uniforms:Map<string,Handle>}
export type EffectGeometry={points:readonly Vector2[];mesh:TriangleMesh}
const prefix=`#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform vec2 gmView;
uniform vec4 gmViewport;
uniform vec2 TEXTURE_PIXEL_SIZE;
uniform sampler2D TEXTURE;
uniform bool gmFlip;
uniform float TIME;
const float PI=3.141592653589793, TAU=6.283185307179586, E=2.718281828459045;
vec2 UV;
vec4 COLOR;
vec4 gmRead(sampler2D t,vec2 uv){
  vec4 s=texture(t,uv);
  return s.a>0.0?vec4(s.rgb/s.a,s.a):s;
}
vec4 gmOriented(sampler2D t,bool invertY,vec2 uv){return gmRead(t,invertY?vec2(uv.x,1.0-uv.y):uv);}
vec4 gmScreen(sampler2D t,vec2 uv){return gmRead(t,vec2(uv.x,1.0-uv.y));}
`
const vs=`
out vec2 gmUV;
out vec4 gmColor;
uniform vec4 gmDestination,gmSource,gmTint,gmBasis;
uniform vec2 gmOrigin;
uniform bool gmSnap;
vec2 VERTEX;
mat4 MODEL_MATRIX;
#ifdef GM_MESH
layout(location=0) in vec4 gmPointUV;
layout(location=1) in vec4 gmVertexTint;
#else
const vec2 gmCorners[6]=vec2[6](vec2(0),vec2(1,0),vec2(1),vec2(0),vec2(1),vec2(0,1));
#endif
void gmVertex();
void main(){
  #ifdef GM_MESH
  VERTEX=gmPointUV.xy;
  UV=gmSource.xy+gmPointUV.zw*gmSource.zw;
  COLOR=gmTint*gmVertexTint;
  #else
  vec2 p=gmCorners[gl_VertexID];
  VERTEX=gmDestination.xy+p*gmDestination.zw;
  UV=gmSource.xy+p*gmSource.zw;
  COLOR=gmTint;
  #endif
  MODEL_MATRIX=mat4(vec4(gmBasis.xy,0.0,0.0),vec4(gmBasis.zw,0.0,0.0),vec4(0.0,0.0,1.0,0.0),vec4(gmOrigin,0.0,1.0));
  gmVertex();
  gmUV=UV;
  gmColor=COLOR;
  vec2 screen=mat2(gmBasis.xy,gmBasis.zw)*VERTEX+gmOrigin;
  if(gmSnap)screen=floor(screen+vec2(.5));
  gl_Position=vec4((screen/gmView*2.0-1.0)*vec2(1,-1),0,1);
}
void gmVertex(){
`
const fs=`
vec4 gmScreenLod(sampler2D t,vec2 uv,float level){
  return textureLod(t,vec2(uv.x,1.0-uv.y),level);
}
in vec2 gmUV;
in vec4 gmColor;
out vec4 gmResult;
vec2 SCREEN_PIXEL_SIZE, SCREEN_UV;
vec4 FRAGCOORD;
void gmFragment();
void main(){
  FRAGCOORD=vec4(vec2(gl_FragCoord.x,gmView.y-gl_FragCoord.y)-gmViewport.xy,gl_FragCoord.zw);
  SCREEN_PIXEL_SIZE=1.0/gmViewport.zw;
  SCREEN_UV=FRAGCOORD.xy*SCREEN_PIXEL_SIZE;
  UV=gmUV;
  COLOR=gmOriented(TEXTURE,gmFlip,UV)*gmColor;
  gmFragment();
  gmResult=vec4(COLOR.rgb*clamp(COLOR.a,0.0,1.0),COLOR.a);
}
void gmFragment(){
`
const prefix1=`#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 gmView;
uniform vec4 gmViewport;
uniform vec2 TEXTURE_PIXEL_SIZE;
uniform sampler2D TEXTURE;
uniform bool gmFlip;
uniform float TIME;
const float PI=3.141592653589793, TAU=6.283185307179586, E=2.718281828459045;
vec2 UV;
vec4 COLOR;
vec4 gmRead(sampler2D t,vec2 uv){
  vec4 s=texture2D(t,uv);
  return s.a>0.0?vec4(s.rgb/s.a,s.a):s;
}
vec4 gmOriented(sampler2D t,bool invertY,vec2 uv){return gmRead(t,invertY?vec2(uv.x,1.0-uv.y):uv);}
vec4 gmScreen(sampler2D t,vec2 uv){return gmRead(t,vec2(uv.x,1.0-uv.y));}
`
const vs1=`
#ifdef GM_MESH
attribute vec4 gmPointUV;
attribute vec4 gmVertexTint;
#else
attribute vec2 gmCorner;
#endif
varying vec2 gmUV;
varying vec4 gmColor;
uniform vec4 gmDestination,gmSource,gmTint,gmBasis;
uniform vec2 gmOrigin;
uniform bool gmSnap;
vec2 VERTEX;
mat4 MODEL_MATRIX;
void gmVertex();
void main(){
  #ifdef GM_MESH
  VERTEX=gmPointUV.xy;
  UV=gmSource.xy+gmPointUV.zw*gmSource.zw;
  COLOR=gmTint*gmVertexTint;
  #else
  vec2 p=gmCorner;
  VERTEX=gmDestination.xy+p*gmDestination.zw;
  UV=gmSource.xy+p*gmSource.zw;
  COLOR=gmTint;
  #endif
  MODEL_MATRIX=mat4(vec4(gmBasis.xy,0.0,0.0),vec4(gmBasis.zw,0.0,0.0),vec4(0.0,0.0,1.0,0.0),vec4(gmOrigin,0.0,1.0));
  gmVertex();
  gmUV=UV;
  gmColor=COLOR;
  vec2 screen=mat2(gmBasis.xy,gmBasis.zw)*VERTEX+gmOrigin;
  if(gmSnap)screen=floor(screen+vec2(.5));
  gl_Position=vec4((screen/gmView*2.0-1.0)*vec2(1,-1),0,1);
}
void gmVertex(){
`
const fs1=`
varying vec2 gmUV;
varying vec4 gmColor;
vec2 SCREEN_PIXEL_SIZE, SCREEN_UV;
vec4 FRAGCOORD;
void gmFragment();
void main(){
  FRAGCOORD=vec4(vec2(gl_FragCoord.x,gmView.y-gl_FragCoord.y)-gmViewport.xy,gl_FragCoord.zw);
  SCREEN_PIXEL_SIZE=1.0/gmViewport.zw;
  SCREEN_UV=FRAGCOORD.xy*SCREEN_PIXEL_SIZE;
  UV=gmUV;
  COLOR=gmOriented(TEXTURE,gmFlip,UV)*gmColor;
  gmFragment();
  gl_FragColor=vec4(COLOR.rgb*clamp(COLOR.a,0.0,1.0),COLOR.a);
}
void gmFragment(){
`
const isPot=(w:number,h:number)=>w>0&&h>0&&(w&(w-1))===0&&(h&(h-1))===0
const quadCorners=new Float32Array([0,0,1,0,1,1,0,0,1,1,0,1])

// Keep the loop exactly as authored. Uniform defaults and editor hints do
// not constrain runtime values, so neither can supply a fallback trip count.
const scalarLiteral=/^[+-]?\s*(?:0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)$/
function staticLoop(src:string,constants:ReadonlyMap<string,boolean>){
  const header=/^for\s*\(\s*(?:(?:highp|mediump|lowp)\s+)?(?:int|float)\s+(\w+)\s*=\s*([^;]+);\s*\1\s*(?:[<>!=]=|[<>])\s*([^;]+);\s*([^)]+)\)/.exec(src)
  const fixed=(s:string)=>scalarLiteral.test(s.trim())||constants.get(s.trim())===true
  if(!header||!fixed(header[2])||!fixed(header[3]))return false
  const index=header[1],step=header[4].replace(/\s+/g,'')
  if([index+'++','++'+index,index+'--','--'+index].includes(step))return true
  const stride=/^(\w+)[+-]=(.+)$/.exec(step)
  return !!stride&&stride[1]===index&&fixed(stride[2])
}
function lowerGLSL1(src:string,path:string,stage:string,common=''):string{
  const out=src.replace(/(\b\d+\.\d*|\.\d+|\b\d+[eE][+-]?\d+)[fF]\b/g,'$1')
  if(!/\b(?:for|while|do)\b/.test(out))return out
  // A local const in another helper must not certify a parameter of the
  // same name. Only accept unambiguous, literal-initialized declarations.
  const constants=new Map<string,boolean>()
  const declarations=/\b(const\s+)?(?:(?:highp|mediump|lowp)\s+)?(?:int|float)\s+(\w+)(?:\s*=\s*([^;]+);)?/g
  for(const [,qualifier,name,value] of (common+'\n'+out).matchAll(declarations))
    constants.set(name,!constants.has(name)&&!!qualifier&&!!value&&scalarLiteral.test(value.trim()))
  for(const token of out.matchAll(/\b(?:for|while|do)\b/g)){
    if(!staticLoop(out.slice(token.index),constants))
      throw Error(path+' ('+stage+'): shader loop requires WebGL 2. WebGL 1 needs a verifiable constant range and step.')
  }
  return out
}

function need(obj:Handle|null){
  if(!obj)throw Error('WebGL2 effect allocation failed')
  return obj
}
function link(g:EffectGL,e:CanvasEffect,gl2:boolean,mesh:boolean):Linked{
  const source=e.program
  const names=['gmView','gmViewport','TEXTURE_PIXEL_SIZE','TEXTURE','gmFlip','TIME','gmDestination','gmSource',
    'gmTint','gmBasis','gmOrigin','gmSnap',...source.uniforms.map(s=>s.name)]
  for(const slot of source.uniforms)if(slot.type==='sampler2D'&&!slot.screen)names.push('gmOriginOf'+slot.name)
  const vsVary=gl2?(source.varyings??[]).map(v=>(v.interp?v.interp+' ':'')+'out '+v.type+' '+v.name+';\n').join('')
    :(source.varyings??[]).map(v=>'varying '+v.type+' '+v.name+';\n').join('')
  const fsVary=gl2?(source.varyings??[]).map(v=>(v.interp?v.interp+' ':'')+'in '+v.type+' '+v.name+';\n').join('')
    :vsVary
  if(!gl2&&source.fragment.includes('gmScreenLod('))throw Error(e.path+': screen textureLod requires WebGL 2')
  const head=gl2?prefix:prefix1
  const common=gl2?source.common:lowerGLSL1(source.common,e.path,'common')
  const vBody=gl2?source.vertex:lowerGLSL1(source.vertex,e.path,'vertex',common)
  const fBody=gl2?source.fragment:lowerGLSL1(source.fragment,e.path,'fragment',common)
  const program=need(g.createProgram())
  function stage(kind:number,varyDecls:string,shader:string){
    const h=need(g.createShader(kind))
    try{
      g.shaderSource(h,head+varyDecls+common+shader+'\n}')
      g.compileShader(h)
      if(!g.getShaderParameter(h,g.COMPILE_STATUS))throw Error(e.path+' '+g.getShaderInfoLog(h))
      g.attachShader(program,h)
    }finally{g.deleteShader(h)}
  }
  try{
    stage(g.VERTEX_SHADER,vsVary,(mesh?'\n#define GM_MESH\n':'')+(gl2?vs:vs1)+vBody)
    stage(g.FRAGMENT_SHADER,fsVary,(gl2?fs:fs1)+fBody)
    if(!gl2){
      g.bindAttribLocation?.(program,0,mesh?'gmPointUV':'gmCorner')
      if(mesh)g.bindAttribLocation?.(program,1,'gmVertexTint')
    }
    g.linkProgram(program)
    if(!g.getProgramParameter(program,g.LINK_STATUS))throw Error(e.path+' '+g.getProgramInfoLog(program))
    const uniforms=new Map<string,Handle>()
    for(const name of names){
      const loc=g.getUniformLocation(program,name)
      if(loc!==null)uniforms.set(name,loc)
    }
    return {program,uniforms}
  }catch(err){g.deleteProgram(program);throw err}
}

export class CanvasEffects {
  readonly #gl2:boolean
  readonly #cache=new Map<CanvasProgram,Linked>()
  readonly #meshPrograms=new Map<CanvasProgram,Linked>()
  #mesh?:Handle
  #vertices?:Float32Array
  readonly #samplers=new Map<number,Handle>()
  #quad?:Handle
  #copy?:(Image&{format:number})
  #offscreen=false
  #captured=false
  #mips=false
  constructor(private g:EffectGL){
    this.#gl2=typeof g.createSampler==='function'&&typeof g.texStorage2D==='function'
  }
  get count(){return this.#copy?1:0}
  get bufferBytes(){return (this.#vertices?.byteLength??0)+(this.#quad?quadCorners.byteLength:0)}
  get bytes(){
    if(!this.#copy)return 0
    let {w,h}=this.#copy,bytes=w*h*4
    if(this.#mips)while(w>1||h>1){w=Math.max(1,w>>1);h=Math.max(1,h>>1);bytes+=w*h*4}
    return bytes
  }
  dispose(){
    for(const p of this.#cache.values())this.g.deleteProgram(p.program)
    for(const p of this.#meshPrograms.values())this.g.deleteProgram(p.program)
    this.#meshPrograms.clear()
    if(this.#mesh){this.g.deleteBuffer(this.#mesh);this.#mesh=undefined;this.#vertices=undefined}
    if(this.#gl2)for(const sampler of this.#samplers.values())this.g.deleteSampler!(sampler)
    if(this.#quad){this.g.deleteBuffer(this.#quad);this.#quad=undefined}
    if(this.#copy)this.g.deleteTexture(this.#copy.id)
    this.#cache.clear();this.#samplers.clear()
    this.#copy=undefined
  }
  // All screen readers in a canvas pass use the image from immediately
  // before the first one. Subsequent draws cannot feed back into the copy.
  beginPass(offscreen:boolean){this.#captured=false;this.#mips=false;this.#offscreen=offscreen}
  #screen(view:Box,height:number,mips:boolean):Image{
    const g=this.g,t=g.TEXTURE_2D
    // Screen-space shaders sample only the active viewport. Attachment
    // coordinates include the host's bars and start at the bottom left.
    const [x,top,w,h]=view,y=height-top-h
    if(!this.#captured){
      const c=this.#copy
      const id=c?.id??need(g.createTexture())
      g.bindTexture(t,id)
      // An opaque default framebuffer cannot be copied into RGBA in WebGL2.
      // Render targets remain RGBA even on an alpha:false context.
      const format=this.#offscreen||g.getContextAttributes?.()?.alpha?g.RGBA:g.RGB
      if(!c||c.w!==w||c.h!==h||c.format!==format)g.copyTexImage2D(t,0,format,x,y,w,h,0)
      else g.copyTexSubImage2D(t,0,0,0,x,y,w,h)
      this.#copy={id,w,h,format}
      this.#captured=true
    }
    if(mips&&!this.#mips&&(this.#gl2||isPot(w,h))){
      g.bindTexture(t,this.#copy!.id)
      g.generateMipmap(t);this.#mips=true
    }
    return this.#copy!
  }
  #sample(unit:number,img:Image,filter:number,repeat:boolean|'mirror',mips:boolean){
    const g=this.g
    const mode=repeat==='mirror'?g.MIRRORED_REPEAT??0x8370:g.REPEAT
    if(!this.#gl2){
      const pot=isPot(img.w,img.h)
      const wrap=repeat&&pot?mode:g.CLAMP_TO_EDGE
      const useMips=mips&&pot
      g.activeTexture(g.TEXTURE0+unit)
      g.bindTexture(g.TEXTURE_2D,img.id)
      g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,useMips?
        filter===g.LINEAR?g.LINEAR_MIPMAP_LINEAR:g.NEAREST_MIPMAP_NEAREST:filter)
      g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,filter)
      g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_S,wrap)
      g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_T,wrap)
      return
    }
    const wrap=repeat?mode:g.CLAMP_TO_EDGE
    const key=filter*8+(repeat==='mirror'?4:repeat?2:0)+Number(mips)
    let sampler=this.#samplers.get(key)
    if(!sampler){
      sampler=need(g.createSampler!())
      g.samplerParameteri!(sampler,g.TEXTURE_MIN_FILTER,mips?
        filter===g.LINEAR?g.LINEAR_MIPMAP_LINEAR:g.NEAREST_MIPMAP_NEAREST:filter)
      g.samplerParameteri!(sampler,g.TEXTURE_MAG_FILTER,filter)
      g.samplerParameteri!(sampler,g.TEXTURE_WRAP_S,wrap)
      g.samplerParameteri!(sampler,g.TEXTURE_WRAP_T,wrap)
      this.#samplers.set(key,sampler)
    }
    g.activeTexture(g.TEXTURE0+unit)
    g.bindTexture(g.TEXTURE_2D,img.id)
    g.bindSampler!(unit,sampler)
  }
  #bindQuad(){
    const g=this.g
    if(!this.#quad){
      this.#quad=need(g.createBuffer())
      g.bindBuffer(g.ARRAY_BUFFER,this.#quad)
      g.bufferData(g.ARRAY_BUFFER,quadCorners.byteLength,g.DYNAMIC_DRAW)
      g.bufferSubData(g.ARRAY_BUFFER,0,quadCorners)
    }else g.bindBuffer(g.ARRAY_BUFFER,this.#quad)
    g.enableVertexAttribArray(0)
    g.vertexAttribPointer(0,2,g.FLOAT,false,0,0)
    g.disableVertexAttribArray?.(1)
    g.disableVertexAttribArray?.(2)
  }
  #bindMesh({points,mesh}:EffectGeometry){
    const g=this.g,count=mesh.indices.length*8
    this.#mesh??=need(g.createBuffer())
    g.bindBuffer(g.ARRAY_BUFFER,this.#mesh)
    if(!this.#vertices||this.#vertices.length<count){
      this.#vertices=new Float32Array(Math.max(48,count))
      g.bufferData(g.ARRAY_BUFFER,this.#vertices.byteLength,g.DYNAMIC_DRAW)
    }
    const data=this.#vertices
    let i=0
    for(const k of mesh.indices){
      const p=points[k],uv=mesh.uv?.[k],c=mesh.colors?.[k]
      data[i++]=p.x;data[i++]=p.y;data[i++]=uv?.x??0;data[i++]=uv?.y??0
      data[i++]=c?.r??1;data[i++]=c?.g??1;data[i++]=c?.b??1;data[i++]=c?.a??1
    }
    g.bufferSubData(g.ARRAY_BUFFER,0,data.subarray(0,count))
    for(let i=0;i<2;i++){
      g.enableVertexAttribArray(i)
      g.vertexAttribPointer(i,4,g.FLOAT,false,32,i*16)
    }
    g.disableVertexAttribArray?.(2)
  }
  draw(e:CanvasEffect,w:number,h:number,m:Affine,dst:Box,src:Box,tint:Box,tex:Image,filter:number,
       snap:boolean,flip:boolean,load:(asset:Texture)=>Image,white:Image,flipped:(asset:Texture)=>boolean,view:Box,
       geometry?:EffectGeometry,repeat:boolean|'mirror'=false){
    const g=this.g
    const cache=geometry?this.#meshPrograms:this.#cache
    let linked=cache.get(e.program)
    if(!linked){linked=link(g,e,this.#gl2,!!geometry);cache.set(e.program,linked)}
    g.useProgram(linked.program)
    const u=linked.uniforms
    const vec=(k:string,v:Box)=>{const l=u.get(k);if(l)g.uniform4f(l,...v)}
    const pair=(k:string,a:number,b:number)=>{const l=u.get(k);if(l)g.uniform2f(l,a,b)}
    const integer=(k:string,a:number)=>{const l=u.get(k);if(l)g.uniform1i(l,a)}
    vec('gmDestination',dst);vec('gmSource',src);vec('gmTint',tint);vec('gmViewport',view)
    vec('gmBasis',[m[0],m[1],m[2],m[3]]);pair('gmOrigin',m[4],m[5])
    pair('gmView',w,h);pair('TEXTURE_PIXEL_SIZE',1/tex.w,1/tex.h)
    integer('gmSnap',+snap);integer('gmFlip',+flip);integer('TEXTURE',0)
    if(u.has('TIME'))g.uniform1f(u.get('TIME')!,e.time)
    let unit=0
    try{
      this.#sample(0,tex,filter,repeat,false)
      for(const s of e.program.uniforms){
        const l=u.get(s.name)
        if(!l)continue
        const value=e.values.get(s.name)??null
        if(s.type==='sampler2D'){
          // Upload helpers bind to the active unit. Reserve it before either
          // copying the screen or allocating a new image for this parameter.
          g.activeTexture(g.TEXTURE0+(++unit))
          const mips=!!s.filter?.endsWith('_mipmap')&&(!e.groupScreen||!!e.groupMipmaps)
          const asset=value&&typeof value==='object'&&'asset' in value?value:null
          if(!s.screen)integer('gmOriginOf'+s.name,asset&&flipped(asset)?1:0)
          const img=s.screen?(e.groupScreen?tex:this.#screen(view,h,mips)):asset?load(asset):white
          this.#sample(unit,img,s.filter?.startsWith('nearest')?g.NEAREST:g.LINEAR,s.repeat??false,mips)
          g.uniform1i(l,unit)
        }else this.#set(l,s,value)
      }
      if(geometry)this.#bindMesh(geometry)
      else if(!this.#gl2)this.#bindQuad()
      g.drawArrays(g.TRIANGLES,0,geometry?.mesh.indices.length??6)
    }finally{
      if(this.#gl2)for(let i=0;i<=unit;i++)g.bindSampler!(i,null)
      else if(repeat||unit)for(let i=0;i<=unit;i++){
        g.activeTexture(g.TEXTURE0+i)
        g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE)
        g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE)
      }
      g.activeTexture(g.TEXTURE0)
    }
  }
  #set(l:Handle,s:UniformSpec,v:UniformValue){
    const g=this.g
    if(typeof v==='boolean')g.uniform1i(l,+v)
    else if(typeof v==='number'){
      if(s.type==='int')g.uniform1i(l,v)
      else g.uniform1f(l,v)
    }else if(v&&'r' in v)g.uniform4f(l,v.r,v.g,v.b,v.a)
    else if(v&&'w' in v)g.uniform4f(l,v.x,v.y,v.z,v.w)
    else if(v&&'x' in v)g.uniform2f(l,v.x,v.y)
    else throw TypeError('Invalid shader uniform '+s.name)
  }
}

import type {CanvasEffect,CanvasProgram,UniformSpec,UniformValue,Affine,Texture} from './ports.js'
import type {WebGL2Surface} from './webgl.js'

type Handle=object
interface EffectGL extends WebGL2Surface<unknown> {
  readonly RGB:number
  getContextAttributes?():{alpha:boolean}|null
  readonly NEAREST_MIPMAP_NEAREST:number;readonly LINEAR_MIPMAP_LINEAR:number
  uniform1i(location:Handle,x:number):void
  uniform1f(location:Handle,x:number):void
  uniform4f(location:Handle,x:number,y:number,z:number,w:number):void
  createSampler():Handle|null
  bindSampler(unit:number,value:Handle|null):void
  samplerParameteri(sampler:Handle,key:number,value:number):void
  deleteSampler(value:Handle):void
  copyTexImage2D(target:number,level:number,format:number,x:number,y:number,width:number,height:number,border:number):void
  copyTexSubImage2D(target:number,level:number,left:number,top:number,x:number,y:number,width:number,height:number):void
  generateMipmap(target:number):void
}
type Image={id:Handle;w:number;h:number}
type Box=readonly [number,number,number,number]
type Linked={program:Handle;uniforms:Map<string,Handle>}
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
const vec2 gmCorners[6]=vec2[6](vec2(0),vec2(1,0),vec2(1),vec2(0),vec2(1),vec2(0,1));
void gmVertex();
void main(){
  vec2 p=gmCorners[gl_VertexID];
  VERTEX=gmDestination.xy+p*gmDestination.zw;
  UV=gmSource.xy+p*gmSource.zw;
  COLOR=gmTint;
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

function need(obj:Handle|null){
  if(!obj)throw Error('WebGL2 effect allocation failed')
  return obj
}
function link(g:EffectGL,e:CanvasEffect):Linked{
  const program=need(g.createProgram())
  const source=e.program
  const names=['gmView','gmViewport','TEXTURE_PIXEL_SIZE','TEXTURE','gmFlip','TIME','gmDestination','gmSource',
    'gmTint','gmBasis','gmOrigin','gmSnap',...source.uniforms.map(s=>s.name)]
  for(const slot of source.uniforms)if(slot.type==='sampler2D'&&!slot.screen)names.push('gmOriginOf'+slot.name)
  function stage(kind:number,shader:string){
    const h=need(g.createShader(kind))
    try{
      g.shaderSource(h,prefix+source.common+shader+'\n}')
      g.compileShader(h)
      if(!g.getShaderParameter(h,g.COMPILE_STATUS))throw Error(e.path+' '+g.getShaderInfoLog(h))
      g.attachShader(program,h)
    }finally{g.deleteShader(h)}
  }
  try{
    stage(g.VERTEX_SHADER,vs+source.vertex)
    stage(g.FRAGMENT_SHADER,fs+source.fragment)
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
  readonly #cache=new Map<CanvasProgram,Linked>()
  readonly #samplers=new Map<number,Handle>()
  #copy?:(Image&{format:number})
  #offscreen=false
  #captured=false
  #mips=false
  constructor(private g:EffectGL){}
  get count(){return this.#copy?1:0}
  get bytes(){
    if(!this.#copy)return 0
    let {w,h}=this.#copy,bytes=w*h*4
    if(this.#mips)while(w>1||h>1){w=Math.max(1,w>>1);h=Math.max(1,h>>1);bytes+=w*h*4}
    return bytes
  }
  dispose(){
    for(const p of this.#cache.values())this.g.deleteProgram(p.program)
    for(const sampler of this.#samplers.values())this.g.deleteSampler(sampler)
    if(this.#copy)this.g.deleteTexture(this.#copy.id)
    this.#cache.clear();this.#samplers.clear()
    this.#copy=undefined
  }
  // All screen readers in a canvas pass use the image from immediately
  // before the first one. Subsequent draws cannot feed back into the copy.
  beginPass(offscreen:boolean){this.#captured=false;this.#mips=false;this.#offscreen=offscreen}
  #screen(view:Box,height:number,mips:boolean){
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
    if(mips&&!this.#mips){
      g.bindTexture(t,this.#copy!.id)
      g.generateMipmap(t);this.#mips=true
    }
    return this.#copy!.id
  }
  #sample(unit:number,texture:Handle,filter:number,repeat:boolean,mips:boolean){
    const g=this.g,wrap=repeat?g.REPEAT:g.CLAMP_TO_EDGE
    const key=filter*4+Number(repeat)*2+Number(mips)
    let sampler=this.#samplers.get(key)
    if(!sampler){
      sampler=need(g.createSampler())
      g.samplerParameteri(sampler,g.TEXTURE_MIN_FILTER,mips?
        filter===g.LINEAR?g.LINEAR_MIPMAP_LINEAR:g.NEAREST_MIPMAP_NEAREST:filter)
      g.samplerParameteri(sampler,g.TEXTURE_MAG_FILTER,filter)
      g.samplerParameteri(sampler,g.TEXTURE_WRAP_S,wrap)
      g.samplerParameteri(sampler,g.TEXTURE_WRAP_T,wrap)
      this.#samplers.set(key,sampler)
    }
    g.activeTexture(g.TEXTURE0+unit)
    g.bindTexture(g.TEXTURE_2D,texture)
    g.bindSampler(unit,sampler)
  }
  draw(e:CanvasEffect,w:number,h:number,m:Affine,dst:Box,src:Box,tint:Box,tex:Image,filter:number,
       snap:boolean,flip:boolean,load:(asset:Texture)=>Image,white:Image,flipped:(asset:Texture)=>boolean,view:Box){
    const g=this.g
    let linked=this.#cache.get(e.program)
    if(!linked){linked=link(g,e);this.#cache.set(e.program,linked)}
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
      this.#sample(0,tex.id,filter,false,false)
      for(const s of e.program.uniforms){
        const l=u.get(s.name)
        if(!l)continue
        const value=e.values.get(s.name)??null
        if(s.type==='sampler2D'){
          // Upload helpers bind to the active unit. Reserve it before either
          // copying the screen or allocating a new image for this parameter.
          g.activeTexture(g.TEXTURE0+(++unit))
          const mips=!!s.filter?.endsWith('_mipmap')
          const asset=value&&typeof value==='object'&&'asset' in value?value:null
          if(!s.screen)integer('gmOriginOf'+s.name,asset&&flipped(asset)?1:0)
          const id=s.screen?this.#screen(view,h,mips):asset?load(asset).id:white.id
          this.#sample(unit,id,s.filter?.startsWith('nearest')?g.NEAREST:g.LINEAR,!!s.repeat,mips)
          g.uniform1i(l,unit)
        }else this.#set(l,s,value)
      }
      g.drawArrays(g.TRIANGLES,0,6)
    }finally{
      for(let i=0;i<=unit;i++)g.bindSampler(i,null)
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

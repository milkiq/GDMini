import {GlyphCache,type DrawCommand,type FrameCommands,type RuntimePixels,type Texture} from './ports.js'
import {ViewportMapping} from './viewport.js'
import {RenderTargets} from './targets.js'
import {MaskTarget} from './mask-target.js'
import {CanvasEffects,type EffectGeometry} from './effects.js'
import {triangulate,type Mesh,type Point} from './triangulate.js'
import {pixelAlignedSprite,pixelBoundary,rectangularFill} from './coverage.js'

// The host owns the context, resize events and decoded images. This subset can
// be implemented by a browser or a mini-game without pulling in DOM typings.
type Handle=object
declare const GDMINI_MATERIALS:boolean
declare const GDMINI_FONTS:boolean
declare const GDMINI_SHADERS:boolean
const shaders=typeof GDMINI_SHADERS==='undefined'||GDMINI_SHADERS
declare const GDMINI_SUBVIEWPORTS:boolean
declare const GDMINI_LINES:boolean
declare const GDMINI_CANVAS_REPEAT:boolean
declare const GDMINI_MASKS:boolean
const lineMeshes=typeof GDMINI_LINES==='undefined'||GDMINI_LINES
const subviews=typeof GDMINI_SUBVIEWPORTS==='undefined'||GDMINI_SUBVIEWPORTS
export interface WebGL2Surface<Image> {
  readonly SUBPIXEL_BITS?:number
  readonly VERTEX_SHADER:number;readonly FRAGMENT_SHADER:number
  readonly COMPILE_STATUS:number;readonly LINK_STATUS:number
  readonly ARRAY_BUFFER:number;readonly DYNAMIC_DRAW:number
  readonly FLOAT:number;readonly TRIANGLES:number
  readonly COLOR_BUFFER_BIT:number;readonly BLEND:number
  readonly FUNC_ADD:number;readonly ONE:number;readonly ONE_MINUS_SRC_ALPHA:number
  readonly SCISSOR_TEST:number;readonly CULL_FACE:number;readonly DEPTH_TEST:number
  readonly STENCIL_TEST:number;readonly DITHER:number
  readonly TEXTURE_2D:number;readonly TEXTURE0:number;readonly MAX_TEXTURE_SIZE:number
  readonly TEXTURE_WRAP_S:number;readonly TEXTURE_WRAP_T:number;readonly CLAMP_TO_EDGE:number;readonly REPEAT:number
  readonly MIRRORED_REPEAT?:number
  readonly TEXTURE_MIN_FILTER:number;readonly TEXTURE_MAG_FILTER:number
  readonly NEAREST:number;readonly LINEAR:number;readonly RGBA:number;readonly UNSIGNED_BYTE:number
  readonly UNPACK_FLIP_Y_WEBGL:number;readonly UNPACK_PREMULTIPLY_ALPHA_WEBGL:number
  createShader(type:number):Handle|null
  shaderSource(shader:Handle,source:string):void
  compileShader(shader:Handle):void
  getShaderParameter(shader:Handle,key:number):unknown
  getShaderInfoLog(shader:Handle):string|null
  deleteShader(shader:Handle):void
  createProgram():Handle|null
  attachShader(program:Handle,shader:Handle):void
  linkProgram(program:Handle):void
  getProgramParameter(program:Handle,key:number):unknown
  getProgramInfoLog(program:Handle):string|null
  deleteProgram(program:Handle):void
  useProgram(program:Handle|null):void
  getUniformLocation(program:Handle,name:string):Handle|null
  uniform2f(location:Handle,x:number,y:number):void
  bindAttribLocation?(program:Handle,index:number,name:string):void
  createVertexArray?():Handle|null
  bindVertexArray?(vao:Handle|null):void
  deleteVertexArray?(vao:Handle):void
  getExtension?(name:string):unknown
  texStorage2D?(target:number,levels:number,format:number,w:number,h:number):void
  createBuffer():Handle|null
  deleteBuffer(buffer:Handle):void
  bindBuffer(target:number,buffer:Handle|null):void
  bufferData(target:number,bytes:number,usage:number):void
  bufferSubData(target:number,offset:number,data:Float32Array):void
  enableVertexAttribArray(index:number):void
  disableVertexAttribArray?(index:number):void
  vertexAttribPointer(index:number,size:number,type:number,normalized:boolean,stride:number,offset:number):void
  createTexture():Handle|null
  activeTexture(unit:number):void
  bindTexture(target:number,texture:Handle|null):void
  deleteTexture(texture:Handle):void
  texParameteri(target:number,key:number,value:number):void
  texImage2D(target:number,level:number,internal:number,format:number,type:number,image:Image):void
  texImage2D(target:number,level:number,internal:number,width:number,height:number,border:number,
             format:number,type:number,pixels:Uint8Array):void
  pixelStorei(key:number,value:number):void
  getParameter(key:number):unknown
  enable(cap:number):void
  disable(cap:number):void
  blendEquation(mode:number):void
  blendFunc(source:number,destination:number):void
  viewport(x:number,y:number,w:number,h:number):void
  scissor(x:number,y:number,w:number,h:number):void
  clearColor(r:number,g:number,b:number,a:number):void
  clear(mask:number):void
  drawArrays(mode:number,first:number,count:number):void
  isContextLost?():boolean
}

// The quad buffer uses physical top-left pixel coordinates. A texel-centre
// clamp bounds bilinear filtering to each sprite, even in a shared batch.
const vertex=`#version 300 es
layout(location=0) in vec4 positionUV;
layout(location=1) in vec4 color;
layout(location=2) in vec4 clipUV;
uniform vec2 scale;
out vec2 uv;
${lineMeshes?'':'flat '}out vec4 tint;
flat out vec4 limits;
void main(){
  gl_Position=vec4(positionUV.xy*scale+vec2(-1.,1.),0.,1.);
  uv=positionUV.zw;
  tint=color;
  limits=clipUV;
}`
const fragment=`#version 300 es
precision highp float;
uniform sampler2D sprite;
${typeof GDMINI_MASKS==='undefined'||GDMINI_MASKS?'uniform sampler2D maskImage; uniform bool maskOn;':''}
in vec2 uv;
${lineMeshes?'':'flat '}in vec4 tint;
flat in vec4 limits;
out vec4 result;
void main(){
  vec4 s=texture(sprite,clamp(uv,limits.xy,limits.zw));
  result=vec4(min(s.rgb*tint.rgb,vec3(s.a)),s.a)*clamp(tint.a,0.,1.);
  ${typeof GDMINI_MASKS==='undefined'||GDMINI_MASKS?'if(maskOn)result=texelFetch(maskImage,ivec2(gl_FragCoord.xy),0)*result.a;':''}
}`
const vertex1=`attribute vec4 positionUV;
attribute vec4 color;
attribute vec4 clipUV;
uniform vec2 scale;
varying vec2 uv;
varying vec4 tint;
varying vec4 limits;
void main(){
  gl_Position=vec4(positionUV.xy*scale+vec2(-1.,1.),0.,1.);
  uv=positionUV.zw;
  tint=color;
  limits=clipUV;
}`
const fragment1=`#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D sprite;
${typeof GDMINI_MASKS==='undefined'||GDMINI_MASKS?'uniform sampler2D maskImage; uniform bool maskOn; uniform vec2 maskInvSize;':''}
varying vec2 uv;
varying vec4 tint;
varying vec4 limits;
${(typeof GDMINI_CANVAS_REPEAT==='undefined'||GDMINI_CANVAS_REPEAT)?`
// WebGL 1 only accepts CLAMP_TO_EDGE for non-power-of-two textures.
// Wrap texel centers separately to keep linear filtering across the seam.
uniform vec2 gmRepeat;
uniform vec2 gmSize;
vec2 gmWrap(vec2 p){
  return gmRepeat.x>2.5 ? 1.0-abs(mod(p,2.0)-1.0) : fract(p);
}
vec4 gmSample(vec2 p){
  if(gmRepeat.x==0.0)return texture2D(sprite,p);
  if(gmRepeat.y==0.0)return texture2D(sprite,gmWrap(p));
  vec2 at=p*gmSize-0.5;
  vec2 s=(floor(at)+0.5)/gmSize,t=s+1.0/gmSize,f=fract(at);
  return mix(mix(texture2D(sprite,gmWrap(s)),texture2D(sprite,gmWrap(vec2(t.x,s.y))),f.x),
             mix(texture2D(sprite,gmWrap(vec2(s.x,t.y))),texture2D(sprite,gmWrap(t)),f.x),f.y);
}
`:''}
void main(){
  vec4 s=${(typeof GDMINI_CANVAS_REPEAT==='undefined'||GDMINI_CANVAS_REPEAT)?'gmSample(':'texture2D(sprite,'}clamp(uv,limits.xy,limits.zw));
  vec4 result=vec4(min(s.rgb*tint.rgb,vec3(s.a)),s.a)*clamp(tint.a,0.,1.);
  ${typeof GDMINI_MASKS==='undefined'||GDMINI_MASKS?'if(maskOn)result=texture2D(maskImage,gl_FragCoord.xy*maskInvSize)*result.a;':''}
  gl_FragColor=result;
}`

const stride=12, maxVertices=6*1024
const whiteColor={r:1,g:1,b:1,a:1}
const clamp=(x:number)=>Math.min(1,Math.max(0,x))
type Source={width:number;height:number}
declare const GDMINI_GRADIENT_TEXTURE:boolean
declare const GDMINI_IMAGE_TEXTURE:boolean
const liveImages=typeof GDMINI_GRADIENT_TEXTURE==='undefined'||GDMINI_GRADIENT_TEXTURE
type Resident={id:Handle;w:number;h:number;filter:number;owner?:string;pixels?:RuntimePixels}
type VaoExt={createVertexArrayOES():Handle|null;bindVertexArrayOES(vao:Handle|null):void;deleteVertexArrayOES(vao:Handle):void}
type Gpu={program:Handle;scale:Handle;buffer:Handle;vao?:Handle;vaoExt?:VaoExt;gl2:boolean;white:Resident;maxSize:number;bytes:number;subpixel?:number;
  repeat?:Handle;size?:Handle}
export type WebGL2Stats=Readonly<{
  drawCalls:number;vertices:number;triangles:number;uploads:number
  textures:number;textureBytes:number;bufferBytes:number
}>

function allocated(handle:Handle|null){
  if(!handle)throw Error('WebGL2 resource allocation failed')
  return handle
}

function upload<Image>(g:WebGL2Surface<Image>,source?:Image & Source):Resident{
  const id=allocated(g.createTexture()),t=g.TEXTURE_2D
  try{
    g.bindTexture(t,id)
    g.texParameteri(t,g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE)
    g.texParameteri(t,g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE)
    if(source){
      g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL,0)
      g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL,1)
      g.texImage2D(t,0,g.RGBA,g.RGBA,g.UNSIGNED_BYTE,source)
    }else g.texImage2D(t,0,g.RGBA,1,1,0,g.RGBA,g.UNSIGNED_BYTE,new Uint8Array([255,255,255,255]))
    return {id,w:source?.width??1,h:source?.height??1,filter:0}
  }catch(error){g.deleteTexture(id);throw error}
}

function bindAttribs<Image>(g:WebGL2Surface<Image>,gpu:Gpu){
  if(gpu.gl2){g.bindVertexArray!(gpu.vao!);return}
  if(gpu.vaoExt&&gpu.vao){gpu.vaoExt.bindVertexArrayOES(gpu.vao);return}
  g.bindBuffer(g.ARRAY_BUFFER,gpu.buffer)
  for(let i=0;i<3;i++){
    g.enableVertexAttribArray(i)
    g.vertexAttribPointer(i,4,g.FLOAT,false,stride*4,i*16)
  }
}
function unbindAttribs<Image>(g:WebGL2Surface<Image>,gpu:Gpu){
  if(gpu.gl2)g.bindVertexArray!(null)
  else if(gpu.vaoExt)gpu.vaoExt.bindVertexArrayOES(null)
}

function initialize<Image>(g:WebGL2Surface<Image>):Gpu{
  const gl2=typeof g.createVertexArray==='function'&&typeof g.texStorage2D==='function'
  const vaoExt=!gl2?(g.getExtension?.('OES_vertex_array_object') as VaoExt|null|undefined)??undefined:undefined
  const program=allocated(g.createProgram())
  let vao:Handle|undefined,buffer:Handle|undefined
  function attach(type:number,source:string){
    const shader=allocated(g.createShader(type))
    try{
      g.shaderSource(shader,source)
      g.compileShader(shader)
      if(!g.getShaderParameter(shader,g.COMPILE_STATUS))throw Error('WebGL2 shader: '+g.getShaderInfoLog(shader))
      g.attachShader(program,shader)
    }finally{g.deleteShader(shader)}
  }
  try{
    attach(g.VERTEX_SHADER,gl2?vertex:vertex1)
    attach(g.FRAGMENT_SHADER,gl2?fragment:fragment1)
    if(!gl2){
      g.bindAttribLocation?.(program,0,'positionUV')
      g.bindAttribLocation?.(program,1,'color')
      g.bindAttribLocation?.(program,2,'clipUV')
    }
    g.linkProgram(program)
    if(!g.getProgramParameter(program,g.LINK_STATUS))throw Error('WebGL2 link: '+g.getProgramInfoLog(program))
    const scale=allocated(g.getUniformLocation(program,'scale'))
    buffer=allocated(g.createBuffer())
    if(gl2){
      vao=allocated(g.createVertexArray!())
      g.bindVertexArray!(vao)
      g.bindBuffer(g.ARRAY_BUFFER,buffer)
      for(let i=0;i<3;i++){
        g.enableVertexAttribArray(i)
        g.vertexAttribPointer(i,4,g.FLOAT,false,stride*4,i*16)
      }
      g.bindVertexArray!(null)
    }else if(vaoExt){
      vao=allocated(vaoExt.createVertexArrayOES())
      vaoExt.bindVertexArrayOES(vao)
      g.bindBuffer(g.ARRAY_BUFFER,buffer)
      for(let i=0;i<3;i++){
        g.enableVertexAttribArray(i)
        g.vertexAttribPointer(i,4,g.FLOAT,false,stride*4,i*16)
      }
      vaoExt.bindVertexArrayOES(null)
    }
    g.activeTexture(g.TEXTURE0)
    const maxSize=Number(g.getParameter(g.MAX_TEXTURE_SIZE))
    const gpu:Gpu={program,scale,vao,vaoExt,gl2,buffer,maxSize,bytes:0,white:upload(g)}
    if((typeof GDMINI_CANVAS_REPEAT==='undefined'||GDMINI_CANVAS_REPEAT)&&!gl2){
      gpu.repeat=allocated(g.getUniformLocation(program,'gmRepeat'))
      gpu.size=allocated(g.getUniformLocation(program,'gmSize'))
    }
    if(lineMeshes)gpu.subpixel=2**-Math.max(4,Math.min(16,Number(g.SUBPIXEL_BITS&&g.getParameter(g.SUBPIXEL_BITS))||8))
    return gpu
  }catch(error){
    if(buffer)g.deleteBuffer(buffer)
    if(vao){if(gl2)g.deleteVertexArray!(vao);else vaoExt?.deleteVertexArrayOES(vao)}
    g.deleteProgram(program)
    throw error
  }
}


export class WebGL2Renderer<Image>{
  private gpu?:Gpu
  private targets?:RenderTargets
  private maskTarget?:MaskTarget
  private effects?:CanvasEffects
  private closed=false
  private readonly images=new Map<string,Resident>()
  private readonly transient=typeof GDMINI_IMAGE_TEXTURE==='undefined'||GDMINI_IMAGE_TEXTURE?
    new Map<string,boolean>():undefined
  private readonly glyphs=typeof GDMINI_FONTS==='undefined'||GDMINI_FONTS?
    new GlyphCache<Resident>((_,entry)=>this.deleteImage(entry)):undefined
  private readonly polygons=new WeakMap<Point[],Mesh>()
  private buffer=new Float32Array(stride*6*32)
  private imageBytes=0
  private draws=0
  private vertices=0
  private uploads=0
  // Infer the image type from the loader. Browser texImage2D also has a
  // numeric buffer-offset overload which would otherwise infer Image=number.
  constructor(private gl:WebGL2Surface<NoInfer<Image>>,private readonly image:(key:string)=>Image & Source,
              private readonly clear:readonly [number,number,number,number]){
    this.gpu=initialize(gl)
  }
  get stats():WebGL2Stats{
    const maskBytes=(typeof GDMINI_MASKS==='undefined'||GDMINI_MASKS)?this.maskTarget?.bytes??0:0
    return {drawCalls:this.draws,vertices:this.vertices,triangles:this.vertices/3,uploads:this.uploads,
      textures:this.images.size+(this.glyphs?.size??0)+(this.targets?.count??0)+(shaders?this.effects?.count??0:0)+(maskBytes?1:0),
      textureBytes:this.imageBytes+(this.targets?.bytes??0)+(shaders?this.effects?.bytes??0:0)+maskBytes,
      bufferBytes:(this.gpu?.bytes??0)+(shaders?this.effects?.bufferBytes??0:0)}
  }
  private cacheFor(asset:string){
    return this.glyphs&&asset.startsWith('\0g:')?this.glyphs:this.images
  }
  private cacheImage(asset:string,image:Image & Source){
    const texture=upload(this.gl,image)
    const pixels=texture.w*texture.h
    const cache=this.cacheFor(asset)
    if(cache===this.glyphs)cache.set(asset,texture,pixels)
    else this.images.set(asset,texture)
    this.imageBytes+=4*pixels
    return texture
  }
  private deleteImage(texture:Resident){
    this.imageBytes-=4*texture.w*texture.h
    this.gl.deleteTexture(texture.id)
  }
  preloadTexture(asset:string){
    if(this.closed||!this.gpu||this.cacheFor(asset).get(asset))return
    if(this.gl.isContextLost?.()){this.contextLost();return}
    if(subviews&&this.targets?.get(asset))return
    const image=this.image(asset)
    if(!image||!Number.isInteger(image.width)||!Number.isInteger(image.height)||
       image.width<1||image.height<1||image.width>this.gpu.maxSize||image.height>this.gpu.maxSize)return
    this.cacheImage(asset,image)
    this.glyphs?.trim()
  }
  releaseTexture(asset:string){
    this.transient?.delete(asset)
    if(this.glyphs?.delete(asset))return
    if(liveImages)for(const [key,entry] of this.images){
      if(entry.owner!==asset)continue
      this.images.delete(key)
      this.deleteImage(entry)
    }
    const texture=this.images.get(asset)
    if(!texture)return
    this.images.delete(asset)
    this.deleteImage(texture)
  }
  contextLost(){
    this.gpu=undefined
    this.targets=undefined
    if(typeof GDMINI_MASKS==='undefined'||GDMINI_MASKS)this.maskTarget=undefined
    if(shaders)this.effects=undefined
    this.images.clear()
    this.transient?.clear()
    this.glyphs?.clear(false)
    this.imageBytes=this.draws=this.vertices=this.uploads=0
  }
  contextRestored(gl=this.gl){
    if(this.closed)throw Error('WebGL2 renderer disposed')
    this.release()
    this.gl=gl
    this.gpu=initialize(gl)
  }
  private release(){
    const g=this.gl,resources=this.gpu
    if(!resources)return
    if(!g.isContextLost?.()){
      if(subviews)this.targets?.dispose()
      if(typeof GDMINI_MASKS==='undefined'||GDMINI_MASKS)this.maskTarget?.dispose()
      if(shaders)this.effects?.dispose()
      for(const t of this.images.values())g.deleteTexture(t.id)
      this.glyphs?.clear()
      g.deleteTexture(resources.white.id)
      g.deleteBuffer(resources.buffer)
      if(resources.vao){if(resources.gl2)g.deleteVertexArray!(resources.vao);else resources.vaoExt?.deleteVertexArrayOES(resources.vao)}
      g.useProgram(null)
      g.deleteProgram(resources.program)
    }
    this.contextLost()
  }
  dispose(){
    this.release()
    this.buffer=new Float32Array(0)
    this.closed=true
  }
  private texture(input:string|Texture,maxSize:number,flush?:()=>void){
    const asset=typeof input==='string'?input:input.asset
    if(liveImages&&typeof input!=='string'){
      const pixels=input.runtimePixels?.()
      if(pixels){
        const {id,width:w,height:h,data}=pixels
        if(pixels.transient)this.transient?.set(id,true)
        if(w<1||h<1||w>maxSize||h>maxSize||data.length!==w*h*4)
          throw Error('Invalid generated texture dimensions for '+asset)
        const old=this.images.get(id)
        if(old?.pixels===pixels)return old
        const g=this.gl,t=g.TEXTURE_2D
        const entry=old??{id:allocated(g.createTexture()),w,h,filter:0,owner:asset,pixels}
        // Typed-array uploads are straight RGBA. The sprite shader consumes
        // premultiplied texels, just like ordinary decoded package images.
        try{
          const buffer=new Uint8Array(data.length)
          for(let i=0;i<data.length;i+=4){
            const k=data[i+3]/255
            buffer[i]=Math.round(data[i]*k)
            buffer[i+1]=Math.round(data[i+1]*k)
            buffer[i+2]=Math.round(data[i+2]*k)
            buffer[i+3]=data[i+3]
          }
          g.bindTexture(t,entry.id)
          g.texParameteri(t,g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE)
          g.texParameteri(t,g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE)
          g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL,0)
          g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL,0)
          g.texImage2D(t,0,g.RGBA,w,h,0,g.RGBA,g.UNSIGNED_BYTE,buffer)
        }catch(err){if(!old)g.deleteTexture(entry.id);throw err}
        this.imageBytes+=4*(w*h-(old?old.w*old.h:0))
        entry.pixels=pixels;entry.w=w;entry.h=h;entry.owner=asset
        this.images.set(id,entry)
        this.uploads++
        return entry
      }
    }
    if(subviews&&this.targets){
      const target=this.targets.get(asset)
      if(target)return target
    }
    const cache=this.cacheFor(asset)
    const prior=cache.get(asset)
    if(prior)return prior
    // A large glyph can evict even the immediately preceding texture. Submit
    // its queued vertices before the cache is allowed to delete that handle.
    if(cache===this.glyphs)flush?.()
    const image=this.image(asset)
    if(!image||!Number.isInteger(image.width)||!Number.isInteger(image.height)||
       image.width<1||image.height<1||image.width>maxSize||image.height>maxSize)
      throw Error('Invalid texture dimensions for '+asset)
    const texture=this.cacheImage(asset,image)
    ++this.uploads
    return texture
  }
  present(view:ViewportMapping,items:readonly DrawCommand[]):void{
    if(this.closed)throw Error('WebGL2 renderer disposed')
    const g=this.gl,gpu=this.gpu
    this.draws=this.vertices=this.uploads=0
    if(!gpu)return
    if(g.isContextLost?.()){this.contextLost();return}
    if(typeof GDMINI_MASKS==='undefined'||GDMINI_MASKS){
      if(this.maskTarget&&!items.some(item=>item.mask)&&!(items as FrameCommands).passes?.some(pass=>pass.items.some(item=>item.mask))){
        this.maskTarget.dispose()
        this.maskTarget=undefined
      }
    }
    // Keep global gates directly around constructors so single-pass esbuild
    // can remove the imported class, including its private-field helpers.
    if(typeof GDMINI_SUBVIEWPORTS==='undefined'||GDMINI_SUBVIEWPORTS){
      const passes=(items as FrameCommands).passes
      if(passes?.length){
        const targets=this.targets??=new RenderTargets(g as unknown as ConstructorParameters<typeof RenderTargets>[0])
        targets.draw(passes,gpu.maxSize,p=>this.render(gpu,new ViewportMapping(p.logicalSize?.x??p.width,p.logicalSize?.y??p.height,p.width,p.height,'ignore'),p.items,p.transparent,true))
      }else if(this.targets){this.targets.dispose();this.targets=undefined}
    }
    this.render(gpu,view,items,false)
    // Runtime images may have no resource path or explicit unload. Retain
    // only the revisions referenced by this frame, including offscreen draws.
    if((typeof GDMINI_IMAGE_TEXTURE==='undefined'||GDMINI_IMAGE_TEXTURE)&&this.transient)for(const [id,used] of this.transient){
      if(used){this.transient.set(id,false);continue}
      const entry=this.images.get(id)
      if(entry){this.images.delete(id);this.deleteImage(entry)}
      this.transient.delete(id)
    }
  }
  private render(gpu:Gpu,view:ViewportMapping,items:readonly DrawCommand[],transparent:boolean,offscreen=false){
    const g=this.gl
    let effectCanvas:number|undefined
    const {pixelWidth:width,pixelHeight:height}=view
    const [sx,,,sy,tx,ty]=view.matrix
    // Scissor rectangles are half-open in top-left pixel-centre coordinates.
    const left=Math.max(0,Math.ceil(tx-.5)),top=Math.max(0,Math.ceil(ty-.5))
    const right=Math.min(width,Math.ceil(tx+sx*view.width-.5))
    const bottom=Math.min(height,Math.ceil(ty+sy*view.height-.5))
    g.viewport(0,0,width,height)
    g.disable(g.DEPTH_TEST);g.disable(g.CULL_FACE);g.disable(g.STENCIL_TEST);g.disable(g.DITHER)
    g.disable(g.SCISSOR_TEST)
    const r=16/255,green=24/255,b=32/255
    g.clearColor(r,green,b,1);g.clear(g.COLOR_BUFFER_BIT)
    g.enable(g.SCISSOR_TEST)
    g.scissor(left,height-bottom,right-left,bottom-top)
    const alpha=clamp(this.clear[3])
    if(subviews&&transparent)g.clearColor(0,0,0,0)
    else g.clearColor(clamp(this.clear[0])*alpha+r*(1-alpha),clamp(this.clear[1])*alpha+green*(1-alpha),
                      clamp(this.clear[2])*alpha+b*(1-alpha),1)
    g.clear(g.COLOR_BUFFER_BIT)
    g.enable(g.BLEND);g.blendEquation(g.FUNC_ADD);g.blendFunc(g.ONE,g.ONE_MINUS_SRC_ALPHA)
    g.activeTexture(g.TEXTURE0)
    g.useProgram(gpu.program);g.uniform2f(gpu.scale,2/width,-2/height)
    bindAttribs(g,gpu);g.bindBuffer(g.ARRAY_BUFFER,gpu.buffer)
    let tex=gpu.white,filter=g.NEAREST,clipLeft=left,clipTop=top,clipBottom=bottom,clipRight=right
    let data=this.buffer,n=0
    let additive=false,multiply=false
    let repeat=0
    const wrap=(value:number)=>{
      g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_S,value)
      g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_T,value)
    }
    // No sorting. Only contiguous draws with exactly matching state can merge.
    const flush=()=>{
      if(!n)return
      g.bindTexture(g.TEXTURE_2D,tex.id)
      if(tex.filter!==filter){
        g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,filter)
        g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,filter)
        tex.filter=filter
      }
      if(gpu.bytes<data.byteLength){
        g.bufferData(g.ARRAY_BUFFER,data.byteLength,g.DYNAMIC_DRAW)
        gpu.bytes=data.byteLength
      }
      g.bufferSubData(g.ARRAY_BUFFER,0,data.subarray(0,n*stride))
      // CanvasTextures can share an image while requiring different wrap.
      // Restore the resident texture before a sprite or a surface reuses it.
      const manual=(typeof GDMINI_CANVAS_REPEAT==='undefined'||GDMINI_CANVAS_REPEAT)&&repeat&&!gpu.gl2&&!!((tex.w&(tex.w-1))||(tex.h&(tex.h-1)))
      if((typeof GDMINI_CANVAS_REPEAT==='undefined'||GDMINI_CANVAS_REPEAT)&&!gpu.gl2){
        g.uniform2f(gpu.repeat!,manual?repeat:0,filter===g.LINEAR?1:0)
        if(manual)g.uniform2f(gpu.size!,tex.w,tex.h)
      }
      if((typeof GDMINI_CANVAS_REPEAT==='undefined'||GDMINI_CANVAS_REPEAT)&&repeat&&!manual){
        wrap(repeat===3?g.MIRRORED_REPEAT??0x8370:g.REPEAT)
        try{g.drawArrays(g.TRIANGLES,0,n)}finally{wrap(g.CLAMP_TO_EDGE)}
      }else g.drawArrays(g.TRIANGLES,0,n)
      ++this.draws;this.vertices+=n;n=0
    }
    let xx=0,xy=0,yx=0,yy=0,ox=0,oy=0,snap=false,solidBox=false
    let uMin=0,vMin=0,uMax=1,vMax=1,color=whiteColor
    const vertexAt=(x:number,y:number,u=0,v=0,mesh=false)=>{
      if(n===maxVertices)flush()
      let pos=n*stride
      if(pos===data.length){
        const larger=new Float32Array(data.length*2)
        larger.set(data)
        data=this.buffer=larger
      }
      const px=x*xx+y*yx+ox,py=x*xy+y*yy+oy
      data[pos++]=snap?Math.floor(px+.5):solidBox?pixelBoundary(px):px
      // The GL viewport flips Y. At an exact pixel-centre edge its coverage
      // tie goes to the opposite side from Godot's top-left line rasterizer.
      // Shift that tie by one raster subpixel, leaving logical geometry intact.
      data[pos++]=snap?Math.floor(py+.5):solidBox?pixelBoundary(py):
        lineMeshes&&mesh&&py-Math.floor(py)===.5?py-gpu.subpixel!:py
      data[pos++]=u;data[pos++]=v
      data[pos++]=color.r;data[pos++]=color.g;data[pos++]=color.b;data[pos++]=color.a
      data[pos++]=uMin;data[pos++]=vMin;data[pos++]=uMax;data[pos]=vMax
      n++
    }
    const paint=(commands:readonly DrawCommand[],inside=false):void=>{
      for(const item of commands){
        if(typeof GDMINI_MASKS==='undefined'||GDMINI_MASKS){
          if(item.mask&&!inside){
            const group=item.mask
            if(transparent)throw Error('clip_children requires an opaque viewport')
            if(width>gpu.maxSize||height>gpu.maxSize)throw Error('clip_children exceeds MAX_TEXTURE_SIZE')
            flush()
            const target=this.maskTarget??=new MaskTarget(g as unknown as ConstructorParameters<typeof MaskTarget>[0],gpu.program)
            target.paint(width,height,()=>{paint(group.items,true);flush()},()=>{paint([item],true);flush()})
            continue
          }
        }
        let x0=left,y0=top,x1=right,y1=bottom
        if(item.clip){
          const [x,y,width,height]=item.clip
          x0=Math.max(left,Math.ceil(tx+x*sx-.5));y0=Math.max(top,Math.ceil(ty+y*sy-.5))
          x1=Math.min(right,Math.ceil(tx+(x+width)*sx-.5));y1=Math.min(bottom,Math.ceil(ty+(y+height)*sy-.5))
        }
        if(x0>=x1||y0>=y1)continue
        const [a,b,c,d,e,f]=item.transform
        xx=a*sx;xy=b*sy;yx=c*sx;yy=d*sy;ox=e*sx+tx;oy=f*sy+ty
        snap=!!item.snap
        let x=0,y=0,dx=0,dy=0
        if(item.kind!=='polygon'){
          if(item.kind==='image'){
            x=item.offset.x;y=item.offset.y
            dx=item.size?.x??item.texture.width;dy=item.size?.y??item.texture.height
          }else{dx=item.size.x;dy=item.size.y}
          // Compute the bounds before realizing a texture. Both transformed axes
          // can contribute to either extent, including mirrored or rotated quads.
          const px=xx*x+yx*y+ox,py=xy*x+yy*y+oy
          if(!dx||!dy||(!(shaders&&item.effect?.program.vertex)&&(px+Math.max(0,xx*dx)+Math.max(0,yx*dy)<=x0||
             px+Math.min(0,xx*dx)+Math.min(0,yx*dy)>=x1||
             py+Math.max(0,xy*dx)+Math.max(0,yy*dy)<=y0||
             py+Math.min(0,xy*dx)+Math.min(0,yy*dy)>=y1)))continue
          // Most tile sprites are culled or already land on integer pixels.
          solidBox=(!Number.isInteger(px)||!Number.isInteger(py))&&pixelAlignedSprite(item,view.matrix)
        }else solidBox=!(lineMeshes&&item.mesh)&&rectangularFill(item)
        const strip=lineMeshes&&item.kind==='polygon'?item.mesh:undefined
        const texture=item.kind==='image'?item.texture:strip?.texture
        const next=texture?this.texture(texture,gpu.maxSize,flush):gpu.white
        const address=(typeof GDMINI_CANVAS_REPEAT==='undefined'||GDMINI_CANVAS_REPEAT)&&texture?(item.repeat??texture.texture_repeat??texture.repeat):undefined
        const tile=address===2||address===3?address:0
        if((typeof GDMINI_MATERIALS==='undefined'||GDMINI_MATERIALS)&&
           (!!item.additive!==additive||(shaders&&!!item.effect?.program.multiply!==multiply))){
          flush()
          additive=!!item.additive
          multiply=!!(shaders&&item.effect?.program.multiply)
          // With premultiplied output DST_COLOR preserves the destination
          // alpha and interpolates between no tint and full multiplication.
          g.blendFunc(multiply?0x0306:g.ONE,additive?g.ONE:g.ONE_MINUS_SRC_ALPHA)
        }
        const mode=texture&&item.kind!=='rect'&&item.sampling!=='nearest'?g.LINEAR:g.NEAREST
        const clip=x0!==clipLeft||y0!==clipTop||x1!==clipRight||y1!==clipBottom
        if(clip||tex!==next||filter!==mode||((typeof GDMINI_CANVAS_REPEAT==='undefined'||GDMINI_CANVAS_REPEAT)&&repeat!==tile)){
          flush()
          if(clip){
            clipLeft=x0;clipTop=y0;clipRight=x1;clipBottom=y1
            g.scissor(x0,height-y1,x1-x0,y1-y0)
          }
          tex=next;filter=mode
          if(typeof GDMINI_CANVAS_REPEAT==='undefined'||GDMINI_CANVAS_REPEAT)repeat=tile
        }
        color=item.kind==='image'?item.tint??whiteColor:item.color
        uMin=vMin=0;uMax=vMax=1
        let u=0,v=0,endU=1,endV=1
        if(texture){
          if((typeof GDMINI_CANVAS_REPEAT==='undefined'||GDMINI_CANVAS_REPEAT)&&repeat){uMin=vMin=-65504;uMax=vMax=65504}
          const src=texture.source
          if(src){
            const [px,py,pw,ph]=src
            const extended=(typeof GDMINI_CANVAS_REPEAT==='undefined'||GDMINI_CANVAS_REPEAT)&&texture.wrapSize
            if(!(pw>0&&ph>0&&Number.isFinite(px+py+pw+ph)&&
                (extended||px>=0&&py>=0&&px+pw<=tex.w&&py+ph<=tex.h)))
              throw Error('Invalid texture source region: '+texture.asset)
            u=px/tex.w;v=py/tex.h;endU=(px+pw)/tex.w;endV=(py+ph)/tex.h
            if(texture.filterClip!==false){
              const du=Math.min(1,pw)/(2*tex.w),dv=Math.min(1,ph)/(2*tex.h)
              uMin=u+du;vMin=v+dv;uMax=endU-du;vMax=endV-dv
            }
          }
          if(item.kind==='image'&&item.flipH){const tmp=u;u=endU;endU=tmp}
          if(item.kind==='image'&&item.flipV){const tmp=v;v=endV;endV=tmp}
          if(subviews&&this.targets?.get(texture.asset)&&!(shaders&&item.effect)){
            v=1-v;endV=1-endV
            const old=vMin;vMin=1-vMax;vMax=1-old
          }
        }
        let geometry:EffectGeometry|undefined
        if(item.kind==='polygon'){
          if(lineMeshes&&strip){
            if(shaders&&item.effect)geometry={points:item.points,mesh:strip}
            else{
              const c=item.color
              for(const k of strip.indices){
                const p=item.points[k],uv=strip.uv?.[k],t=strip.colors?.[k]
                if(t)color={r:t.r*c.r,g:t.g*c.g,b:t.b*c.b,a:t.a*c.a}
                vertexAt(p.x,p.y,u+(uv?.x??0)*(endU-u),v+(uv?.y??0)*(endV-v),true)
              }
              continue
            }
          }else{
            const mesh=triangulate(item.points,this.polygons.get(item.points))
            this.polygons.set(item.points,mesh)
            if(shaders&&item.effect)geometry={points:item.points,mesh:{indices:mesh.indices,uv:item.uv}}
            else{
              for(const k of mesh.indices)vertexAt(item.points[k].x,item.points[k].y)
              continue
            }
          }
          if(!geometry.mesh.indices.length)continue
        }
        if((typeof GDMINI_SHADERS==='undefined'||GDMINI_SHADERS)&&item.effect){
          flush()
          this.effects??=new CanvasEffects(g as unknown as ConstructorParameters<typeof CanvasEffects>[0])
          const order=item.effectCanvas??0
          if(order!==effectCanvas){
            this.effects.beginPass(offscreen)
            effectCanvas=order
          }
          const effects=this.effects
          const flip=!!(subviews&&texture&&this.targets?.get(texture.asset))
          if(!gpu.gl2||geometry)unbindAttribs(g,gpu)
          try{
            effects.draw(item.effect,width,height,[xx,xy,yx,yy,ox,oy],[x,y,dx,dy],[u,v,endU-u,endV-v],
              [color.r,color.g,color.b,color.a],tex,filter,snap,flip,k=>this.texture(k,gpu.maxSize),gpu.white,
              k=>!!(subviews&&this.targets?.get(k.asset)),[left,top,right-left,bottom-top],geometry,tile===3?'mirror':tile===2)
            ++this.draws;this.vertices+=geometry?.mesh.indices.length??6
          }finally{
            g.useProgram(gpu.program)
            if(!gpu.gl2||geometry){bindAttribs(g,gpu);g.bindBuffer(g.ARRAY_BUFFER,gpu.buffer)}
            if(!gpu.gl2)tex.filter=0
          }
          continue
        }
        vertexAt(x,y,u,v);vertexAt(x+dx,y,endU,v);vertexAt(x+dx,y+dy,endU,endV)
        vertexAt(x,y,u,v);vertexAt(x+dx,y+dy,endU,endV);vertexAt(x,y+dy,u,endV)
      }
    }
    try{paint(items);flush()}finally{this.glyphs?.trim();unbindAttribs(g,gpu)}
  }
}

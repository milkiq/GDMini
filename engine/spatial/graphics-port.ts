import type {WebGL2Surface} from '../webgl.js'

// The host supplies native handles. Require the WebGL 2 instancing, depth and
// framebuffer operations used here without depending on browser lib.dom types.
export type Handle=object
type MoreConstants='ACTIVE_UNIFORMS'|'BACK'|'COLOR_ATTACHMENT0'|'COMPARE_REF_TO_TEXTURE'|'CW'|
  'DEPTH_ATTACHMENT'|'DEPTH_BUFFER_BIT'|'DEPTH_COMPONENT'|'DEPTH_COMPONENT16'|'DEPTH_COMPONENT24'|'DST_COLOR'|
  'ELEMENT_ARRAY_BUFFER'|'FRAMEBUFFER'|'FRAMEBUFFER_COMPLETE'|'FRONT'|'LEQUAL'|'LINEAR_MIPMAP_LINEAR'|
  'MAX_TEXTURE_IMAGE_UNITS'|'NONE'|'POLYGON_OFFSET_FILL'|'RENDERBUFFER'|'RGBA8'|'RGBA32F'|'SRC_ALPHA'|
  'SRGB8_ALPHA8'|'STATIC_DRAW'|'TEXTURE_COMPARE_FUNC'|'TEXTURE_COMPARE_MODE'|'UNPACK_COLORSPACE_CONVERSION_WEBGL'|
  'UNSIGNED_INT'|'UNSIGNED_SHORT'|'ZERO'|'drawingBufferWidth'|'drawingBufferHeight'|'RGB9_E5'|'RGB'|'UNSIGNED_INT_5_9_9_9_REV'|
  'POINTS'|'LINES'|'LINE_STRIP'|'TRIANGLE_STRIP'|'NEAREST_MIPMAP_LINEAR'|'FUNC_REVERSE_SUBTRACT'|'GREATER'

export interface GL extends WebGL2Surface<unknown>,Readonly<Record<MoreConstants,number>> {
  createVertexArray():Handle|null
  bindVertexArray(vao:Handle|null):void
  deleteVertexArray(vao:Handle):void
  createFramebuffer():Handle|null
  bindFramebuffer(target:number,framebuffer:Handle|null):void
  deleteFramebuffer(framebuffer:Handle):void
  checkFramebufferStatus(target:number):number
  framebufferTexture2D(target:number,attachment:number,textarget:number,texture:Handle|null,level:number):void
  framebufferRenderbuffer(target:number,attachment:number,renderbufferTarget:number,renderbuffer:Handle|null):void
  createRenderbuffer():Handle|null
  bindRenderbuffer(target:number,buffer:Handle|null):void
  deleteRenderbuffer(buffer:Handle):void
  renderbufferStorage(target:number,format:number,width:number,height:number):void
  createSampler():Handle|null
  deleteSampler(sampler:Handle):void
  bindSampler(unit:number,sampler:Handle|null):void
  samplerParameteri(sampler:Handle,key:number,value:number):void
  generateMipmap(target:number):void
  texImage2D(target:number,level:number,internal:number,format:number,type:number,image:unknown):void
  texImage2D(target:number,level:number,internal:number,width:number,height:number,border:number,
             format:number,type:number,pixels:Uint8Array|Uint32Array|Float32Array|null):void
  texSubImage2D(target:number,level:number,x:number,y:number,width:number,height:number,
                format:number,type:number,pixels:Float32Array|Uint8Array):void
  getActiveUniform(program:Handle,index:number):{name:string,size:number}|null
  bufferData(target:number,bytes:number|Uint32Array|Float32Array,usage:number):void
  bufferSubData(target:number,offset:number,data:Float32Array|Uint32Array):void
  pixelStorei(key:number,value:number|boolean):void
  disableVertexAttribArray(i:number):void
  vertexAttrib4f(i:number,x:number,y:number,z:number,w:number):void
  vertexAttribDivisor(index:number,divisor:number):void
  uniform1i(loc:Handle,x:number):void
  uniform1f(loc:Handle,x:number):void
  uniform3f(loc:Handle,x:number,y:number,z:number):void
  uniform4f(loc:Handle,x:number,y:number,z:number,w:number):void
  uniform1fv(loc:Handle,values:number[]):void
  uniform1iv(loc:Handle,values:number[]):void
  uniform2fv(loc:Handle,values:number[]):void
  uniform3fv(loc:Handle,values:number[]):void
  uniform4fv(loc:Handle,values:number[]):void
  uniformMatrix3fv(loc:Handle,transpose:boolean,values:Float32Array):void
  uniformMatrix4fv(loc:Handle,transpose:boolean,values:Float32Array):void
  blendFuncSeparate(srcRGB:number,dstRGB:number,srcAlpha:number,dstAlpha:number):void
  frontFace(mode:number):void
  cullFace(mode:number):void
  depthMask(write:boolean):void
  colorMask(r:boolean,g:boolean,b:boolean,a:boolean):void
  depthFunc(mode:number):void
  polygonOffset(factor:number,units:number):void
  drawArraysInstanced(mode:number,first:number,count:number,instances:number):void
  drawElementsInstanced(mode:number,n:number,type:number,offset:number,instances:number):void
  drawElements(mode:number,n:number,type:number,offset:number):void
  drawBuffers?(buffers:number[]):void
  readBuffer?(buffer:number):void
}

export interface PaintContext {
  font:string
  lineJoin:string
  lineWidth:number
  textAlign:string
  textBaseline:string
  fillStyle:string
  strokeStyle:string
  shadowColor:string
  shadowBlur:number
  shadowOffsetX:number
  shadowOffsetY:number
  fillText(text:string,x:number,y:number):void
  strokeText(text:string,x:number,y:number):void
  beginPath():void
  closePath():void
  moveTo(x:number,y:number):void
  lineTo(x:number,y:number):void
  quadraticCurveTo(x1:number,y1:number,x2:number,y2:number):void
  fill():void
}

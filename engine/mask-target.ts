import type {TargetsGL} from './targets.js'

type Handle=object
type MaskGL=TargetsGL&{
  TEXTURE0:number;FRAMEBUFFER_BINDING:number
  enable(cap:number):void;disable(cap:number):void
  getParameter(param:number):unknown
  activeTexture(unit:number):void
  getUniformLocation(program:Handle,name:string):Handle|null
  uniform1i(location:Handle,value:number):void
  uniform2f?(location:Handle,x:number,y:number):void
  clearColor(r:number,g:number,b:number,a:number):void
  clear(mask:number):void
}

// A draw list may contain many sibling masks. No nesting, so only one
// transient premultiplied RGBA8 target is needed for the current dimensions.
// Compositing this target over an opaque framebuffer with the shape's alpha
// is equivalent to the compatibility renderer's backbuffer copy + mix.
export class MaskTarget {
  private readonly sampler:Handle
  private readonly enabled:Handle
  private readonly invSize:Handle|null
  private surface?:{texture:Handle;frame:Handle;width:number;height:number}
  constructor(private readonly g:MaskGL,program:Handle){
    const sampler=g.getUniformLocation(program,'maskImage'),enabled=g.getUniformLocation(program,'maskOn')
    if(!sampler||!enabled)throw Error('Missing WebGL2 clip_children sampler')
    this.sampler=sampler;this.enabled=enabled
    this.invSize=g.getUniformLocation(program,'maskInvSize')
  }
  get bytes(){return this.surface?4*this.surface.width*this.surface.height:0}
  dispose(){
    if(!this.surface)return
    this.g.deleteFramebuffer(this.surface.frame)
    this.g.deleteTexture(this.surface.texture)
    this.surface=undefined
  }
  private prepare(width:number,height:number){
    const g=this.g
    if(this.surface?.width===width&&this.surface.height===height){
      g.bindFramebuffer(g.FRAMEBUFFER,this.surface.frame)
      return this.surface
    }
    this.dispose()
    const texture=g.createTexture(),frame=g.createFramebuffer()
    try{
      if(!texture||!frame)throw Error('Failed to allocate a WebGL2 clip_children target')
      const t=g.TEXTURE_2D
      g.bindTexture(t,texture)
      g.texParameteri(t,g.TEXTURE_MIN_FILTER,g.NEAREST)
      g.texParameteri(t,g.TEXTURE_MAG_FILTER,g.NEAREST)
      g.texParameteri(t,g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE)
      g.texParameteri(t,g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE)
      if(typeof g.texStorage2D==='function'&&g.RGBA8)g.texStorage2D(t,1,g.RGBA8,width,height)
      else g.texImage2D(t,0,g.RGBA,width,height,0,g.RGBA,g.UNSIGNED_BYTE,null)
      g.bindTexture(t,null)
      g.bindFramebuffer(g.FRAMEBUFFER,frame)
      g.framebufferTexture2D(g.FRAMEBUFFER,g.COLOR_ATTACHMENT0,t,texture,0)
      if(g.checkFramebufferStatus(g.FRAMEBUFFER)!==g.FRAMEBUFFER_COMPLETE)
        throw Error('Incomplete WebGL2 clip_children framebuffer')
      return this.surface={texture,frame,width,height}
    }catch(error){
      if(frame)g.deleteFramebuffer(frame)
      if(texture)g.deleteTexture(texture)
      throw error
    }
  }
  paint(width:number,height:number,draw:()=>void,composite:()=>void){
    const g=this.g
    const previous=g.getParameter(g.FRAMEBUFFER_BINDING) as Handle|null
    let texture:Handle
    try{
      texture=this.prepare(width,height).texture
      g.disable(g.SCISSOR_TEST)
      try{g.clearColor(0,0,0,0);g.clear(g.COLOR_BUFFER_BIT)}
      finally{g.enable(g.SCISSOR_TEST)}
      draw()
    }finally{g.bindFramebuffer(g.FRAMEBUFFER,previous)}
    try{
      g.activeTexture(g.TEXTURE0+1)
      g.bindTexture(g.TEXTURE_2D,texture)
      g.activeTexture(g.TEXTURE0)
      g.uniform1i(this.sampler,1)
      g.uniform1i(this.enabled,1)
      if(this.invSize&&g.uniform2f)g.uniform2f(this.invSize,1/width,1/height)
      composite()
    }finally{
      g.uniform1i(this.enabled,0)
      g.uniform1i(this.sampler,0)
      g.activeTexture(g.TEXTURE0+1)
      g.bindTexture(g.TEXTURE_2D,null)
      g.activeTexture(g.TEXTURE0)
    }
  }
}

import type {SurfacePass} from './ports.js'

// Only required by projects which render into SubViewport textures. All
// operations run on the exporting host's one GL2 context, without readbacks.
type Handle=object
export type TargetsGL={
  FRAMEBUFFER:number;COLOR_ATTACHMENT0:number
  FRAMEBUFFER_COMPLETE:number;RGBA8?:number;RGBA:number;UNSIGNED_BYTE:number
  TEXTURE_2D:number;COLOR_BUFFER_BIT:number;NEAREST:number;CLAMP_TO_EDGE:number;SCISSOR_TEST:number
  TEXTURE_WRAP_S:number;TEXTURE_WRAP_T:number;TEXTURE_MIN_FILTER:number;TEXTURE_MAG_FILTER:number
  createTexture():Handle|null;bindTexture(target:number,texture:Handle|null):void
  texStorage2D?(target:number,levels:number,format:number,w:number,h:number):void
  texImage2D(target:number,level:number,internal:number,width:number,height:number,border:number,
             format:number,type:number,pixels:Uint8Array|null):void
  texParameteri(target:number,key:number,value:number):void
  generateMipmap?(target:number):void
  createFramebuffer():Handle|null
  checkFramebufferStatus(target:number):number
  bindFramebuffer(target:number,id:Handle|null):void
  deleteFramebuffer(id:Handle):void;deleteTexture(id:Handle):void
  framebufferTexture2D(target:number,type:number,kind:number,id:Handle,level:number):void
}
type Target={id:Handle;w:number;h:number;filter:number;resolve:Handle;mipmaps:boolean}

function requireObject(id:Handle|null){
  if(!id)throw Error('WebGL2 failed to allocate a SubViewport target')
  return id
}

export class RenderTargets{
  readonly #live=new Map<string,Target>()
  constructor(private gl:TargetsGL){}
  get(key:string){return this.#live.get(key)}
  get count(){return this.#live.size}
  get bytes(){
    let result=0
    for(const {w,h} of this.#live.values())result+=w*h*4
    return result
  }
  #free(t:Target){
    const g=this.gl
    g.deleteFramebuffer(t.resolve)
    g.deleteTexture(t.id)
  }
  dispose(){
    for(const target of this.#live.values())this.#free(target)
    this.#live.clear()
  }
  #allocate(pass:SurfacePass){
    const {width:w,height:h}=pass
    const g=this.gl,texture=g.TEXTURE_2D,fb=g.FRAMEBUFFER
    const complete=()=>{
      if(g.checkFramebufferStatus(fb)!==g.FRAMEBUFFER_COMPLETE)throw Error('Incomplete SubViewport framebuffer')
    }
    const resolve=requireObject(g.createFramebuffer())
    const id=g.createTexture()
    if(!id){g.deleteFramebuffer(resolve);throw Error('SubViewport allocation failed')}
    const result:Target={id,w,h,filter:g.NEAREST,resolve,mipmaps:!!pass.mipmaps}
    try{
      g.bindTexture(texture,id)
      if(typeof g.texStorage2D==='function'&&g.RGBA8)g.texStorage2D(texture,pass.mipmaps?1+Math.floor(Math.log2(Math.max(w,h))):1,g.RGBA8,w,h)
      else g.texImage2D(texture,0,g.RGBA,w,h,0,g.RGBA,g.UNSIGNED_BYTE,null)
      g.texParameteri(texture,g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE)
      g.texParameteri(texture,g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE)
      g.texParameteri(texture,g.TEXTURE_MIN_FILTER,g.NEAREST)
      g.texParameteri(texture,g.TEXTURE_MAG_FILTER,g.NEAREST)
      g.bindFramebuffer(fb,result.resolve)
      g.framebufferTexture2D(fb,g.COLOR_ATTACHMENT0,texture,id,0)
      complete()
      return result
    }catch(e){this.#free(result);throw e}
  }
  draw(passes:readonly SurfacePass[],maxSize:number,render:(pass:SurfacePass)=>void){
    const g=this.gl,used=new Set<string>()
    if(typeof g.createFramebuffer!=='function')throw Error('This host lacks WebGL2 framebuffer support')
    try{
      for(const p of passes){
        if(p.width>maxSize||p.height>maxSize)throw Error('SubViewport exceeds device size limit')
        if(p.samples!==1)throw Error('Compatibility SubViewport requires single-sample 2D')
        if(used.has(p.asset))throw Error('Duplicate SubViewport pass')
        used.add(p.asset)
        let target=this.#live.get(p.asset)
        if(target&&(target.w!==p.width||target.h!==p.height||target.mipmaps!==!!p.mipmaps)){
          this.#free(target)
          this.#live.delete(p.asset)
          target=undefined
        }
        if(!target){
          target=this.#allocate(p)
          this.#live.set(p.asset,target)
        }
        g.bindFramebuffer(g.FRAMEBUFFER,target.resolve)
        render(p)
        if(p.mipmaps){
          if(!g.generateMipmap)throw Error('CanvasGroup mipmaps require WebGL2')
          g.bindFramebuffer(g.FRAMEBUFFER,null)
          g.bindTexture(g.TEXTURE_2D,target.id)
          g.generateMipmap(g.TEXTURE_2D)
        }
      }
      for(const [key,target] of this.#live)if(!used.has(key)){
        this.#free(target)
        this.#live.delete(key)
      }
    }finally{g.bindFramebuffer(g.FRAMEBUFFER,null)}
  }
}

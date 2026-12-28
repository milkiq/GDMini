import type {DrawCommand,Affine,RuntimePixels} from './ports.js'
import type {ViewportMapping} from './viewport.js'
import {pixelAlignedSprite,pixelBoundary,rectangularFill} from './coverage.js'
import {LineRaster} from './line-raster.js'

type Source=readonly [number,number,number,number]
declare const GDMINI_MATERIALS:boolean
declare const GDMINI_GRADIENT_TEXTURE:boolean
declare const GDMINI_SHADERS:boolean
declare const GDMINI_SUBVIEWPORTS:boolean
declare const GDMINI_LINES:boolean
declare const GDMINI_MASKS:boolean
declare const GDMINI_CANVAS_REPEAT:boolean
type MaskSurface<Image>=Image&{width:number;height:number;getContext(kind:'2d'):CanvasSurface<Image>|null}
type RegionFilter<Image>=(image:Image,source:Source)=>{image:Image;source:Source}

// Structural subset shared by the browser and mini-game 2D contexts.
// No DOM constructors, image decoding or device queries in the renderer.
export interface CanvasSurface<Image> {
  fillStyle:unknown
  imageSmoothingEnabled:boolean
  globalAlpha?:number
  globalCompositeOperation?:string
  save():void
  restore():void
  setTransform(...matrix:Affine):void
  transform(...matrix:Affine):void
  fillRect(x:number,y:number,w:number,h:number):void
  clearRect?(x:number,y:number,w:number,h:number):void
  rect(x:number,y:number,w:number,h:number):void
  beginPath():void
  moveTo(x:number,y:number):void
  lineTo(x:number,y:number):void
  closePath():void
  clip():void
  fill():void
  createPattern?(image:Image,repetition:'repeat'):unknown
  drawImage(image:Image,x:number,y:number,...dimensions:number[]):void
}

type Span={start:number;length:number;source:number;extent:number;flip?:boolean}
// The drawImage-only fallback is also used for explicitly clamped overscan.
// Stretch the first and last texels instead of discarding the outside area.
function textureSpans(start:number,length:number,size:number,mode:number):Span[]{
  const end=start+length,spans:Span[]=[]
  if(mode<2){
    if(start<0)spans.push({start,length:Math.min(0,end)-start,source:0,extent:1})
    const a=Math.max(0,start),b=Math.min(size,end)
    if(a<b)spans.push({start:a,length:b-a,source:a,extent:b-a})
    if(end>size)spans.push({start:Math.max(start,size),length:end-Math.max(start,size),source:size-1,extent:1})
  }else{
    const first=Math.floor(start/size),last=Math.ceil(end/size)
    if(last-first>65536)throw RangeError('Canvas tile extent requires createPattern')
    for(let i=first;i<last;i++){
      const a=Math.max(start,i*size),b=Math.min(end,(i+1)*size),flip=mode===3&&!!(i&1)
      if(b>a)spans.push({start:a,length:b-a,source:flip?(i+1)*size-b:a-i*size,extent:b-a,flip})
    }
  }
  return spans
}

type PeriodImage<Image>=(image:Image,w:number,h:number,mirror:boolean)=>Image
function drawRepeated<Image>(ctx:CanvasSurface<Image>,image:Image,item:Extract<DrawCommand,{kind:'image'}>,
                             width:number,height:number,period?:PeriodImage<Image>){
  const {texture,offset}=item,mode=item.repeat??texture.texture_repeat??texture.repeat??0
  const src=texture.source
  if(!texture.wrapSize&&(mode!==2||item.sampling==='nearest'||src&&texture.filterClip!==false))return false
  const input=image as Image&{width?:number;height?:number}
  const [tw,th]=texture.wrapSize??[input.width??texture.width,input.height??texture.height]
  let [x,y,w,h]=src??[0,0,tw,th]
  if(mode>=2){
    const factor=mode===3?2:1
    x%=tw*factor;y%=th*factor
  }
  const sx=width/w,sy=height/h
  ctx.transform(sx,0,0,sy,offset.x-x*sx,offset.y-y*sy)
  // Use one hardware pattern for large scrolling backgrounds. A mirrored
  // pattern's period is twice the source on each axis.
  if(mode>=2&&ctx.createPattern&&(mode===2||period&&tw*th<=1048576)){
    const pattern=ctx.createPattern(mode===3?period!(image,tw,th,true):image,'repeat')
    if(pattern){
      ctx.fillStyle=pattern
      ctx.fillRect(x,y,w,h)
      return true
    }
  }
  const xs=textureSpans(x,w,tw,mode),ys=textureSpans(y,h,th,mode)
  if(xs.length*ys.length>65536)throw RangeError('Canvas tile extent requires createPattern')
  // drawImage clamps at an image edge. Supply the opposite edge as a
  // one-texel guard when a mini-game surface has no pattern implementation.
  const pad=mode===2&&item.sampling!=='nearest'&&period&&tw*th<=1048576?1:0
  if(pad)image=period!(image,tw,th,false)
  for(const b of ys)for(const a of xs){
    const flip=a.flip||b.flip
    if(flip)ctx.save()
    try{
      if(flip)ctx.transform(a.flip?-1:1,0,0,b.flip?-1:1,a.flip?2*a.start+a.length:0,b.flip?2*b.start+b.length:0)
      ctx.drawImage(image,a.source+pad,b.source+pad,a.extent,b.extent,a.start,b.start,a.length,b.length)
    }finally{
      if(flip)ctx.restore()
    }
  }
  return true
}
function periodImage<Image>(create:()=>Image):PeriodImage<Image>{
  let last:Image|undefined,cached:MaskSurface<Image>|undefined,mirrored=false
  return (image,w,h,mirror)=>{
    if(cached&&image===last&&mirror===mirrored)return cached
    const surface=cached??=create() as MaskSurface<Image>
    surface.width=mirror?w*2:w+2;surface.height=mirror?h*2:h+2
    const ctx=surface.getContext('2d')
    if(!ctx)throw Error('Tiling requires a 2D surface')
    if(mirror){
      for(const x of [1,-1])for(const y of [1,-1]){
        ctx.setTransform(x,0,0,y,x<0?w*2:0,y<0?h*2:0)
        ctx.drawImage(image,0,0)
      }
    }else{
      for(const x of [1-w,1,1+w])for(const y of [1-h,1,1+h])ctx.drawImage(image,x,y)
    }
    mirrored=mirror
    // ViewportTexture and generated image surfaces can change in place.
    last=(image as Partial<MaskSurface<Image>>).getContext?undefined:image
    return surface
  }
}

function rgba(r:number,g:number,b:number,a:number){
  return 'rgba('+[r,g,b].map(c=>Math.round(c*255)).join(',')+','+a+')'
}
export class Canvas2DRenderer<Image> {
  readonly #background:string
  #lines?:LineRaster<Image>
  private createMask?:()=>Image
  private mask?:MaskSurface<Image>
  private period?:PeriodImage<Image>
  constructor(private readonly ctx:CanvasSurface<Image>,
              private readonly image:(key:string,tint?:{r:number;g:number;b:number},pixels?:RuntimePixels)=>Image,
              clear:readonly [number,number,number,number],
              private readonly filterRegion?:RegionFilter<Image>,createSurface?:()=>Image){
    this.#background=rgba(...clear)
    if(typeof GDMINI_MASKS==='undefined'||GDMINI_MASKS)this.createMask=createSurface
    if((typeof GDMINI_CANVAS_REPEAT==='undefined'||GDMINI_CANVAS_REPEAT)&&createSurface)this.period=periodImage(createSurface)
    if((typeof GDMINI_LINES==='undefined'||GDMINI_LINES)&&createSurface)this.#lines=new LineRaster(createSurface,image)
  }
  present(view:ViewportMapping,items:readonly DrawCommand[],transparent=false){
    const ctx=this.ctx
    ctx.save()
    try{
      ctx.setTransform(1,0,0,1,0,0)
      const clear=(typeof GDMINI_SUBVIEWPORTS==='undefined'||GDMINI_SUBVIEWPORTS)&&transparent
      if(clear){
        if(!ctx.clearRect)throw Error('Transparent SubViewport requires clearRect')
        ctx.clearRect(0,0,view.pixelWidth,view.pixelHeight)
      }else{
        ctx.fillStyle='#101820'
        ctx.fillRect(0,0,view.pixelWidth,view.pixelHeight)
      }
      ctx.setTransform(...view.matrix)
      ctx.beginPath();ctx.rect(0,0,view.width,view.height);ctx.clip()
      if(!clear){
        ctx.fillStyle=this.#background
        ctx.fillRect(0,0,view.width,view.height)
      }
      const paint=(ctx:CanvasSurface<Image>,commands:readonly DrawCommand[],inside=false):void=>{
      for(const item of commands){
        if(typeof GDMINI_MASKS==='undefined'||GDMINI_MASKS){
          if(item.mask&&!inside){
            if(clear)throw Error('clip_children requires an opaque viewport')
            if(!this.createMask)throw Error('clip_children needs an offscreen canvas provider')
            const surface=this.mask??=this.createMask() as MaskSurface<Image>
            if(surface.width!==view.pixelWidth)surface.width=view.pixelWidth
            if(surface.height!==view.pixelHeight)surface.height=view.pixelHeight
            const layer=surface.getContext('2d')
            if(!layer?.clearRect||typeof layer.globalCompositeOperation!=='string')
              throw Error('Canvas destination-in required for clip_children')
            layer.save()
            try{
              layer.setTransform(1,0,0,1,0,0)
              layer.clearRect(0,0,view.pixelWidth,view.pixelHeight)
              layer.setTransform(...view.matrix)
              paint(layer,item.mask.items,true)
              layer.globalCompositeOperation='destination-in'
              if(layer.globalCompositeOperation!=='destination-in')throw Error('Canvas destination-in unavailable')
              paint(layer,[item],true)
            }finally{layer.restore()}
            ctx.save()
            try{
              if(item.clip){ctx.beginPath();ctx.rect(...item.clip);ctx.clip()}
              ctx.setTransform(1,0,0,1,0,0)
              ctx.drawImage(surface,0,0)
            }finally{ctx.restore()}
            continue
          }
        }
        if((typeof GDMINI_SHADERS==='undefined'||GDMINI_SHADERS)&&item.effect)throw Error('ShaderMaterial requires WebGL2')
        if(item.kind==='image'&&((item.size?.x??item.texture.width)<=0||(item.size?.y??item.texture.height)<=0))continue
        ctx.save()
        try{
          if((typeof GDMINI_MATERIALS==='undefined'||GDMINI_MATERIALS)&&item.additive){
            if(typeof ctx.globalCompositeOperation!=='string')throw Error('Canvas ADD unavailable')
            ctx.globalCompositeOperation='lighter'
            if(ctx.globalCompositeOperation!=='lighter')throw Error('Canvas ADD unavailable')
          }
          if(item.clip){
            ctx.beginPath();ctx.rect(...item.clip);ctx.clip()
          }
          if((typeof GDMINI_LINES==='undefined'||GDMINI_LINES)&&item.kind==='polygon'&&item.mesh){
            if(!this.#lines)throw Error('Line2D needs an offscreen canvas provider')
            ctx.setTransform(1,0,0,1,0,0)
            this.#lines.draw(ctx,view,item)
            continue
          }
          // Transform snapping happens in the scene. Vertex snapping operates on
          // final framebuffer coordinates, including the host's viewport scale.
          const solidBox=rectangularFill(item,view.matrix)||pixelAlignedSprite(item,view.matrix)
          if(item.snap||solidBox){
            const [a,b,c,d,x,y]=item.transform,[sx,,,sy,tx,ty]=view.matrix
            const round=solidBox?pixelBoundary:(p:number)=>Math.floor(p+.5)
            const point=(u:number,v:number):[number,number]=>[
              round((u*a+v*c+x)*sx+tx),round((u*b+v*d+y)*sy+ty)]
            if(item.kind==='image'){
              const w=item.size?.x??item.texture.width,h=item.size?.y??item.texture.height,{x:u,y:v}=item.offset
              const [left,top]=point(u,v),[right,rise]=point(u+w,v),[run,bottom]=point(u,v+h)
              const xx=(right-left)/w,xy=(rise-top)/w,yx=(run-left)/h,yy=(bottom-top)/h
              ctx.setTransform(xx,xy,yx,yy,left-u*xx-v*yx,top-u*xy-v*yy)
            }else{
              ctx.setTransform(1,0,0,1,0,0)
              const {r,g,b:blue,a:alpha}=item.color
              ctx.fillStyle=rgba(r,g,blue,alpha)
              const points=item.kind==='polygon'?item.points:
                [{x:0,y:0},{x:item.size.x,y:0},item.size,{x:0,y:item.size.y}]
              ctx.beginPath()
              for(let i=0;i<points.length;i++){
                const p=point(points[i].x,points[i].y)
                if(i)ctx.lineTo(...p);else ctx.moveTo(...p)
              }
              ctx.closePath();ctx.fill();continue
            }
          }else ctx.transform(...item.transform)
          if(item.kind==='image'){
            ctx.imageSmoothingEnabled=item.sampling!=='nearest'
            const {texture,offset,flipH,flipV}=item
            const width=item.size?.x??texture.width,height=item.size?.y??texture.height
            if(flipH||flipV){
              ctx.transform(flipH?-1:1,0,0,flipV?-1:1,
                flipH?2*offset.x+width:0,flipV?2*offset.y+height:0)
            }
            if(item.tint)ctx.globalAlpha=Math.max(0,Math.min(1,item.tint.a))
            const image=typeof GDMINI_GRADIENT_TEXTURE==='undefined'||GDMINI_GRADIENT_TEXTURE?
              this.image(texture.asset,item.tint,texture.runtimePixels?.()):this.image(texture.asset,item.tint)
            if((typeof GDMINI_CANVAS_REPEAT==='undefined'||GDMINI_CANVAS_REPEAT)&&
              drawRepeated(ctx,image,item,width,height,this.period))continue
            if(texture.source){
              // Canvas drawImage can bilinearly sample pixels *outside* its
              // source rectangle. The host can supply an edge-padded region.
              // Rotated Canvas2D quads also sample neighboring atlas cells in
              // antialiased edge fragments even with nearest interpolation.
              const rotatedCut=texture.filterClip===true&&(item.transform[1]!==0||item.transform[2]!==0)
              const cut=(rotatedCut||item.sampling!=='nearest'&&texture.filterClip!==false)&&this.filterRegion
                ?this.filterRegion(image,texture.source):undefined
              ctx.drawImage(cut?.image??image,...(cut?.source??texture.source),offset.x,offset.y,width,height)
            }
            else if(item.size)ctx.drawImage(image,offset.x,offset.y,width,height)
            else ctx.drawImage(image,offset.x,offset.y)
          }else{
            const {r,g,b,a}=item.color
            ctx.fillStyle=rgba(r,g,b,a)
            if(item.kind==='rect'){
              ctx.fillRect(0,0,item.size.x,item.size.y)
            }else{
              const [first,...points]=item.points
              ctx.beginPath();ctx.moveTo(first.x,first.y)
              for(const p of points)ctx.lineTo(p.x,p.y)
              ctx.closePath();ctx.fill()
            }
          }
        }finally{ctx.restore()}
      }
      }
      if(typeof GDMINI_MASKS==='undefined'||GDMINI_MASKS){
        if(this.mask&&!items.some(item=>item.mask))this.mask=undefined
      }
      paint(ctx,items)
    }finally{ctx.restore()}
  }
}

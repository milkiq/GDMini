import type {DrawCommand} from './ports.js'
import type {ViewportMapping} from './viewport.js'
declare const GDMINI_GRADIENT_TEXTURE:boolean

type Pixels={data:Uint8ClampedArray;width:number;height:number}
type Surface={width:number;height:number;getContext(k:'2d'):{
  drawImage(image:unknown,x:number,y:number):void
  getImageData(x:number,y:number,w:number,h:number):Pixels
  createImageData?(w:number,h:number):Pixels
  putImageData(image:Pixels,x:number,y:number):void
}}
type Vertex={x:number;y:number}
const edge=(a:Vertex,b:Vertex,x:number,y:number)=>(b.x-a.x)*(y-a.y)-(b.y-a.y)*(x-a.x)
const inside=(v:number,left:boolean)=>v>0||(!v&&left)
const topLeft=(a:Vertex,b:Vertex)=>a.y>b.y||(a.y===b.y&&a.x<b.x)
function range(i:number,n:number,mode:number){
  if(mode<2)return Math.max(0,Math.min(n-1,i))
  const period=mode===3?n*2:n
  const k=(i%period+period)%period
  return k<n?k:period-1-k
}
const unit=(n:number)=>Math.max(0,Math.min(1,n))

// Canvas2D has no interpolated-vertex or repeating mesh primitive. Resolve
// just the clipped bounds in physical pixels, keeping the live framebuffer
// write-only. This also avoids antialiasing seams on shared triangle edges.
export class LineRaster<Image> {
  #textures=new WeakMap<object,Pixels>()
  #work?:Image&Surface
  constructor(private readonly create:()=>Image,private readonly lookup:(key:string)=>Image){}
  #surface(){
    const surface=this.create() as Image&Surface
    if(!surface?.getContext)throw Error('Line2D needs a readable offscreen Canvas2D surface')
    return surface
  }
  #texture(key:string,w:number,h:number){
    const image=this.lookup(key) as Image&Partial<Surface>
    // Atlas views carry the logical cut size. Read/cache the full backing
    // image once so different cuts and whole-image draws share its pixels.
    w=image.width??w;h=image.height??h
    const prior=this.#textures.get(image)
    if(prior&&prior.width===w&&prior.height===h)return prior
    const canvas=this.#surface()
    canvas.width=w;canvas.height=h
    const ctx=canvas.getContext('2d')
    if(!ctx?.getImageData)throw Error('Line2D texture requires getImageData')
    ctx.drawImage(image,0,0)
    const pixels=ctx.getImageData(0,0,w,h)
    // ViewportTexture canvas objects update without changing identity.
    if(!image.getContext)this.#textures.set(image,pixels)
    return pixels
  }
  draw(ctx:{drawImage(image:Image,x:number,y:number):void},view:ViewportMapping,item:Extract<DrawCommand,{kind:'polygon'}>){
    const {points,mesh,color}=item
    if(!mesh)return
    const {texture,indices,colors,uv}=mesh
    const [a,b,c,d,ox,oy]=item.transform,[sx,,,sy,tx,ty]=view.matrix
    const snap=item.snap?(x:number)=>Math.floor(x+.5):(x:number)=>x
    let x0=view.pixelWidth,y0=view.pixelHeight,x1=0,y1=0
    const vertices=points.map(p=>{
      const x=snap((a*p.x+c*p.y+ox)*sx+tx),y=snap((b*p.x+d*p.y+oy)*sy+ty)
      x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y)
      return {x,y}
    })
    x0=Math.max(0,Math.floor(x0));y0=Math.max(0,Math.floor(y0))
    x1=Math.min(view.pixelWidth,Math.ceil(x1));y1=Math.min(view.pixelHeight,Math.ceil(y1))
    const w=x1-x0,h=y1-y0
    if(w<=0||h<=0)return
    const target=this.#work??=this.#surface()
    if(target.width!==w)target.width=w
    if(target.height!==h)target.height=h
    const surface=target.getContext('2d')
    if(!surface?.putImageData||!surface.getImageData)throw Error('Line2D requires Canvas2D pixel access')
    const output=surface.createImageData?.(w,h)??surface.getImageData(0,0,w,h)
    const pixels=output.data
    if(!surface.createImageData)pixels.fill(0)
    const generated=(typeof GDMINI_GRADIENT_TEXTURE==='undefined'||GDMINI_GRADIENT_TEXTURE)?
      texture?.runtimePixels?.():undefined
    const image=generated??(texture&&this.#texture(texture.asset,texture.width,texture.height))
    const repeat=item.repeat??texture?.texture_repeat??texture?.repeat??0
    const src=texture?.source,clip=src&&texture?.filterClip!==false
    const [u0,v0,du,dv]=src??[0,0,image?.width??1,image?.height??1]
    const padU=Math.min(1,du)/2,padV=Math.min(1,dv)/2
    let r=0,g=0,blue=0,alpha=0
    function texel(x:number,y:number,weight:number){
      if(!image||!weight)return
      const k=4*(range(y,image.height,repeat)*image.width+range(x,image.width,repeat))
      const amount=image.data[k+3]/255*weight
      alpha+=amount
      r+=amount*image.data[k];g+=amount*image.data[k+1];blue+=amount*image.data[k+2]
    }
    for(let j=0;j<indices.length;j+=3){
      const i=indices[j]
      let m=indices[j+1],n=indices[j+2]
      const p=vertices[i]
      let q=vertices[m],s=vertices[n],area=edge(p,q,s.x,s.y)
      if(!area)continue
      if(area<0){[m,n]=[n,m];[q,s]=[s,q];area=-area}
      const e0=topLeft(q,s),e1=topLeft(s,p),e2=topLeft(p,q)
      const left=Math.max(x0,Math.floor(Math.min(p.x,q.x,s.x))),right=Math.min(x1,Math.ceil(Math.max(p.x,q.x,s.x)))
      const top=Math.max(y0,Math.floor(Math.min(p.y,q.y,s.y))),bottom=Math.min(y1,Math.ceil(Math.max(p.y,q.y,s.y)))
      for(let row=top;row<bottom;row++)for(let col=left;col<right;col++){
        const x=col+.5,y=row+.5
        const pa=edge(q,s,x,y),pb=edge(s,p,x,y),pc=edge(p,q,x,y)
        if(!inside(pa,e0)||!inside(pb,e1)||!inside(pc,e2))continue
        const l=pa/area,k=pb/area,t=pc/area
        if(image){
          r=g=blue=alpha=0
          let u=u0+(uv?(l*uv[i].x+k*uv[m].x+t*uv[n].x)*du:0)
          let v=v0+(uv?(l*uv[i].y+k*uv[m].y+t*uv[n].y)*dv:0)
          if(clip){
            u=Math.max(u0+padU,Math.min(u0+du-padU,u))
            v=Math.max(v0+padV,Math.min(v0+dv-padV,v))
          }
          if(item.sampling==='nearest')texel(Math.floor(u),Math.floor(v),1)
          else{
            const h0=Math.floor(u-.5),v0=Math.floor(v-.5),dx=u-.5-h0,dy=v-.5-v0
            texel(h0,v0,(1-dx)*(1-dy));texel(h0+1,v0,dx*(1-dy))
            texel(h0,v0+1,(1-dx)*dy);texel(h0+1,v0+1,dx*dy)
          }
        }else{r=g=blue=255;alpha=1}
        let red=color.r,green=color.g,bv=color.b,opacity=color.a
        if(colors){
          const p=colors[i],q=colors[m],s=colors[n]
          red*=l*p.r+k*q.r+t*s.r;green*=l*p.g+k*q.g+t*s.g
          bv*=l*p.b+k*q.b+t*s.b;opacity*=l*p.a+k*q.a+t*s.a
        }
        opacity=unit(opacity)
        const at=4*((row-y0)*w+col-x0),src=alpha*opacity
        const dst=pixels[at+3]/255*(item.additive?1:1-src),sum=unit(src+dst)
        if(!sum)continue
        const limit=alpha*255
        pixels[at]=(Math.min(r*red,limit)*opacity+pixels[at]*dst)/sum
        pixels[at+1]=(Math.min(g*green,limit)*opacity+pixels[at+1]*dst)/sum
        pixels[at+2]=(Math.min(blue*bv,limit)*opacity+pixels[at+2]*dst)/sum
        pixels[at+3]=255*sum
      }
    }
    surface.putImageData(output,0,0)
    ctx.drawImage(target,x0,y0)
  }
}

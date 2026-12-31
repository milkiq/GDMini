import {Rect2,Vector2,Color} from '../value.js'
import {compose,local,identity,type Bounds} from '../affine.js'
import type {Affine} from '../ports.js'
import {childrenOf} from '../tree.js'
import {CanvasBatch} from './canvas-batch.js'
import {CanvasNode,type DrawOp} from './canvas.js'
import {Texture,Style,type Mesh,type Surface} from './resources.js'
import type {MultiMesh} from './multi-mesh.js'
import {Device,white,tint,matrix2,type Frame} from './gpu.js'
import {shaderSource} from './shader.js'
import {Paint,themeOf} from './paint.js'
import {SpatialWindow} from './nodes.js'
import {triangulate} from './geometry.js'
import {frameRegion,textureRegion} from './texture-region.js'

export interface CanvasItem {
  node:CanvasNode
  layer:number
  z:number
  matrix:Affine
  color:Color
  clip?:Bounds
}
const zero=new Vector2(),one=new Vector2(1,1)
const unit:Surface={0:[0,0,0,1,0,0,0,1,0,1,1,0],4:[0,0,1,0,0,1,1,1],12:[0,1,2,1,3,2]}
const basic=shaderSource('shader_type canvas_item;')
function flat(points:Vector2[],stride:2|3){
  const values:number[]=[]
  for(const p of points){
    values.push(p.x,p.y)
    if(stride===3)values.push(0)
  }
  return values
}
function polygon(points:Vector2[],uv?:Vector2[]):Surface{
  // A closing vertex used by a shared polyline would block ear clipping.
  if(points.length>1&&points[0].equals(points[points.length-1])){
    if(uv?.length===points.length)uv=uv.slice(0,-1)
    points=points.slice(0,-1)
  }
  return {0:flat(points,3),4:uv&&flat(uv,2),12:triangulate(points)}
}
function lines(points:Vector2[],width:number,continuous:boolean):Surface{
  const vertices:number[]=[],indices:number[]=[]
  for(let i=1;i<points.length;i+=continuous?1:2){
    const a=points[i-1],b=points[i]
    const d=b.minus(a),len=d.length()
    if(len===0)continue
    const x=-d.y*width/(2*len),y=d.x*width/(2*len)
    const k=vertices.length/3
    vertices.push(a.x+x,a.y+y,0,a.x-x,a.y-y,0,b.x+x,b.y+y,0,b.x-x,b.y-y,0)
    indices.push(k,k+1,k+2,k+1,k+2,k+3)
  }
  return {0:vertices,12:indices}
}
function box(x:number,y:number,w:number,h:number){return new Rect2(new Vector2(x,y),new Vector2(w,h))}
function circle(at:Vector2,r:number,start:number,end:number,count:number){
  return Array.from({length:count},(_,i)=>{
    const a=start+(end-start)*i/(count-1)
    return new Vector2(at.x+Math.cos(a)*r,at.y+Math.sin(a)*r)
  })
}

// Upper bound before tessellation. Oversized commands use the ordinary path.
function batchSize({name,args}:DrawOp){
  switch(name){
    case 'draw_circle':return 160
    case 'draw_arc':return 4*args[4]
    case 'draw_line':return 4
    case 'draw_multiline':case 'draw_polyline':return 4*args[0].length
    default:return 0
  }
}

export class CanvasRenderer {
  private batches=new WeakMap<CanvasNode,CanvasBatch[]>()
  private shapes=new WeakMap<DrawOp|Vector2[],Surface>()
  constructor(readonly device:Device,readonly paint:Paint){}
  private shape(key:DrawOp|Vector2[],fn:()=>Surface){
    if(!this.shapes.has(key))this.shapes.set(key,fn())
    return this.shapes.get(key)!
  }
  private geometry(op:DrawOp){
    const [a,b,c,d,e,f,g]=op.args
    switch(op.name){
      case 'draw_circle':{
        const pts=()=>circle(a,b,0,Math.PI*2,41)
        return {surface:this.shape(op,()=>d===false?lines(pts(),Math.max(1,e??1),true):polygon(pts().slice(0,-1))),ink:c}
      }
      case 'draw_arc':return {surface:this.shape(op,()=>lines(circle(a,b,c,d,e),Math.max(1,g??1),true)),ink:f}
      case 'draw_line':return {surface:this.shape(op,()=>lines([a,b],Math.max(1,d??1),true)),ink:c}
      case 'draw_multiline':case 'draw_polyline':
        return {surface:this.shape(op,()=>lines(a,Math.max(1,c??1),op.name==='draw_polyline')),ink:b}
      default:throw Error('Unsupported spatial draw command '+op.name)
    }
  }
  render(frame:Frame,items:CanvasItem[]){
    const gl=this.device.gl
    gl.enable(gl.BLEND);gl.disable(gl.DEPTH_TEST);gl.disable(gl.CULL_FACE)
    for(const item of items){
      const clip=item.clip
      if(clip){
        const [x,y,w,h]=frame.viewport,dx=w/frame.width,dy=h/frame.height
        gl.enable(gl.SCISSOR_TEST)
        gl.scissor(x+Math.round(clip[0]*dx),y+h-Math.round((clip[1]+clip[3])*dy),
          Math.max(0,Math.ceil(clip[2]*dx)),Math.max(0,Math.ceil(clip[3]*dy)))
      }else gl.disable(gl.SCISSOR_TEST)
      this.item(frame,item)
    }
    gl.disable(gl.SCISSOR_TEST)
  }
  private item(frame:Frame,{node:n,color,matrix,clip:scissor}:CanvasItem){
    n.$redraw()
    const style=n.material,shader=style?.shader?.code?shaderSource(style.shader.code):basic
    const gl=this.device.gl
    if(shader.modes.has('blend_add'))gl.blendFunc(gl.SRC_ALPHA,gl.ONE)
    else if(shader.modes.has('blend_mul'))gl.blendFunc(gl.DST_COLOR,gl.ZERO)
    else gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
    const size=n.size,w=size.x,h=size.y,full=new Rect2(zero,size)
    let filter=n.texture_filter
    for(let p=n.get_parent();!filter&&p instanceof CanvasNode;p=p.get_parent())filter=p.texture_filter
    let transform=matrix
    const draw=(surface:Surface,texture?:Texture|null,ink=white,bounds?:number[],rect?:number[],
                multi?:MultiMesh,custom?:Affine,clip=false)=>{
      if(!surface[0]?.length||!ink.a)return
      this.device.draw(frame,{surface,texture,shader,model:matrix2(custom??transform),tint:tint(color,ink),
        params:style?.$params,instance:n.$params,multi,rect,bounds,filter,clip,path:style?.shader?.resource_path})
    }
    const rect=(where:Rect2,texture?:Texture|null,ink=white,src?:Rect2,flipX=false,flipY=false,clip=false)=>{
      const {position:p,size:s}=where
      if(!s.x||!s.y)return
      if(texture){
        const area=textureRegion(texture,where,src,flipX,flipY,false,clip)
        if(area)draw(unit,area.image,ink,[area.x,area.y,area.w,area.h],area.rect,undefined,undefined,area.clip)
      }else draw(unit,texture,ink,[p.x,p.y,s.x,s.y])
    }
    const padded=(where:Rect2,tex:Texture|null)=>{
      if(!tex)return
      const p=tex.$padding??0
      rect(box(where.position.x-p,where.position.y-p,tex.width,tex.height),tex)
    }
    const panel=(style:Style|undefined,where=full)=>{
      if(!style||where.size.x<=0||where.size.y<=0)return
      if(style.$kind==='StyleBoxFlat'){
        padded(where,this.paint.style(style,where.size.x,where.size.y))
      }else if(style.$kind==='StyleBoxTexture'&&style.texture){
        const texture:Texture=style.texture
        const source=texture.get_size()
        const {position:p,size:s}=where
        const [l,t,r,b]=['left','top','right','bottom'].map(k=>style['texture_margin_'+k])
        const dx=Math.min(1,s.x/(l+r||1)),dy=Math.min(1,s.y/(t+b||1))
        const x=[0,l*dx,s.x-r*dx,s.x],y=[0,t*dy,s.y-b*dy,s.y]
        const u=[0,l,source.x-r,source.x],v=[0,t,source.y-b,source.y]
        for(let i=0;i<3;i++)for(let j=0;j<3;j++){
          if(x[i]>=x[i+1]||y[j]>=y[j+1]||!style.draw_center&&i===1&&j===1)continue
          rect(box(p.x+x[i],p.y+y[j],x[i+1]-x[i],y[j+1]-y[j]),texture,style.modulate_color,
            box(u[i],v[j],u[i+1]-u[i],v[j+1]-v[j]))
        }
      }
    }
    const mesh=(m:Mesh,tex:Texture,ink:Color,mt?:Affine,mm?:MultiMesh)=>{
      if(m)for(const s of m.get_surfaces())draw(s,tex,ink,undefined,undefined,mm,mt)
    }
    const state=n.disabled?'disabled':n.$pressed?'pressed':'normal'
    const skin=(key:string)=>n.$styles[key]??themeOf(n)?.$styles[n.$kind+'/'+key]
    switch(n.$kind){
      case 'ColorRect':rect(full,null,n.color);break
      case 'PanelContainer':case 'Panel':panel(skin('panel'));break
      case 'TextureButton':case 'Button':{
        const style=skin(state)??skin('normal')
        const tex=n['texture_'+state]??n.texture_normal
        if(tex)rect(full,tex)
        else if(style)panel(style)
        else if(!n.flat)rect(full,null,new Color(.16,.17,.22,.94))
        if(n.text){
          const top=Math.max(0,style?.content_margin_top??0),bottom=Math.max(0,style?.content_margin_bottom??0)
          padded(box(0,(top-bottom)/2,w,h),this.paint.text(n))
        }
        break
      }
      case 'Label':if(n.text)padded(full,this.paint.text(n));break
      case 'ProgressBar':{
        panel(skin('background'))
        const part=Math.min(1,Math.max(0,((n.value??0)-(n.min_value??0))/((n.max_value??100)-(n.min_value??0))))
        panel(skin('fill'),box(0,0,w*part,h))
        break
      }
      case 'TextureRect':case 'Sprite2D':case 'AnimatedSprite2D':{
        const tex:Texture=n.$spriteTexture?n.$spriteTexture():n.texture
        if(!tex)break
        let src:Rect2|undefined=n.region_enabled?n.region_rect:undefined
        let tw=src?.size.x??tex.get_width(),th=src?.size.y??tex.get_height()
        let dest=full
        if(n.$kind!=='TextureRect'){
          src=frameRegion(n,tex)
          tw=src.size.x;th=src.size.y
          dest=box(n.offset.x-(n.centered?tw/2:0),n.offset.y-(n.centered?th/2:0),tw,th)
        }else if(n.stretch_mode>=2){
          if(n.stretch_mode===6){
            const fit=Math.max(w/tw,h/th)
            src=box((tw-w/fit)/2,(th-h/fit)/2,w/fit,h/fit)
          }else{
            const fit=n.stretch_mode>=4?Math.min(w/tw,h/th):1
            const dx=tw*fit,dy=th*fit,center=n.stretch_mode%2===1
            dest=box(center?(w-dx)/2:0,center?(h-dy)/2:0,dx,dy)
          }
        }
        rect(dest,tex,white,src,!!n.flip_h,!!n.flip_v,n.region_enabled&&n.region_filter_clip_enabled)
        break
      }
      case 'Polygon2D':
        if(n.polygon?.length>=3)draw(this.shape(n.polygon,()=>polygon(n.polygon,n.uv)),n.texture,n.color)
        break
      case 'MultiMeshInstance2D':
        if(n.multimesh)mesh(n.multimesh.mesh,n.texture,white,undefined,n.multimesh)
        break
      case 'SubViewportContainer':
        for(const child of childrenOf(n))if(child instanceof SpatialWindow&&child.$target)rect(full,child.get_texture())
        break
    }
    let batches=this.batches.get(n),run=0
    for(let i=0;i<n.$ops.length;){
      const op=n.$ops[i]
      if(shader===basic&&!scissor){
        let end=i,budget=16384
        while(end<n.$ops.length){
          const size=batchSize(n.$ops[end])
          if(!(size>0&&size<=budget))break
          budget-=size
          end++
        }
        if(end>i){
          if(!batches)this.batches.set(n,batches=[])
          const batch=batches[run++]??=new CanvasBatch()
          if(batch.begin(op,end-i)){
            for(let j=i;j<end;j++){
              const {surface,ink}=this.geometry(n.$ops[j])
              batch.append(surface,ink??white)
            }
          }
          if(batch.count)this.device.draw(frame,{surface:batch,shader,model:matrix2(transform),tint:color,filter})
          i=end
          continue
        }
      }
      i++
      const [a,b,c,d,,f]=op.args
      switch(op.name){
        case 'draw_set_transform':transform=compose(matrix,local(a,b??0,c??one));break
        case 'draw_set_transform_matrix':transform=compose(matrix,a.affine);break
        case 'draw_texture_rect':rect(b,a,d);break
        case 'draw_texture_rect_region':rect(b,a,d??white,c,false,false,f??true);break
        case 'draw_mesh':mesh(a,b,d??white,c?compose(transform,c.affine):undefined);break
        case 'draw_style_box':panel(a,b);break
        case 'draw_rect':rect(a,null,b);break
        case 'draw_colored_polygon':draw(this.shape(op,()=>polygon(a,c)),d,b);break
        default:{
          const {surface,ink}=this.geometry(op)
          draw(surface,null,ink)
        }
      }
    }
    if(batches)batches.length=run
  }
}

import type {PaintContext} from './graphics-port.js'
// CPU rasterization is restricted to offscreen text and rounded style boxes.
// Composite these like every other CanvasItem so shader effects still apply.
import {Color,Vector2} from '../value.js'
import {CanvasNode} from './canvas.js'
import type {Geometry3D} from './nodes.js'
import {Style,Texture} from './resources.js'
import {white} from './gpu.js'
import type {World} from './contracts.js'

function css(c:Color){
  return `rgba(${Math.round(c.r*255)},${Math.round(c.g*255)},${Math.round(c.b*255)},${c.a})`
}
export function themeOf(node:CanvasNode){
  for(let n:CanvasNode|null=node;n;n=n.get_parent_control())if(n.theme)return n.theme
  return null
}
function colorOf(node:CanvasNode,key:string,fallback:Color){
  return node.$colors[key]??themeOf(node)?.$colors[node.$kind+'/'+key]??fallback
}
function make(world:World,w:number,h:number,paint:(ctx:PaintContext)=>void){
  const image=world.host.surface?.(Math.max(1,Math.ceil(w)),Math.max(1,Math.ceil(h)))
  if(!image)return null
  paint(image.getContext('2d'))
  const tex=new Texture(world,'ImageTexture')
  tex.width=image.width;tex.height=image.height;tex.$image=image
  return tex
}
const black=new Color(0,0,0)
const sides=['left','top','right','bottom']
export class Paint {
  private words=new WeakMap<CanvasNode|Geometry3D,{key:string,tex:Texture|null}>()
  private panels=new WeakMap<Style,{key:string,tex:Texture|null}>()
  text(n:CanvasNode|Geometry3D){
    const world=n.$world,ui=n instanceof CanvasNode
    const s=ui?n.size:new Vector2()
    const font=ui?(n.$constants.font_size??themeOf(n)?.default_font_size??16):n.font_size
    const outline=ui?(n.$constants.outline_size??0):n.outline_size
    const ink=ui?colorOf(n,n.disabled?'font_disabled_color':n.$pressed?'font_pressed_color':'font_color',
      colorOf(n,'font_color',white)):white
    const border=ui?colorOf(n,'font_outline_color',black):n.outline_modulate??black
    const align=ui?n.horizontal_alignment:1
    const vAlign=ui?n.vertical_alignment:1
    const text=n.$displayText(n.text)
    const key=[text,font,outline,css(ink),css(border),s.x,s.y,align,vAlign,world.host.fontFamily].join('|')
    const old=this.words.get(n)
    if(old?.key===key)return old.tex
    const measure=(str:string,size:number)=>world.host.measure?.(str,size)??str.length*size
    let fs=font
    const lines=text.split('\n')
    const widest=Math.max(...lines.map((v:string)=>measure(v,fs)),1)
    if(ui&&n.resize_font_to_fit)
      fs=Math.floor(Math.max(n.minimum_font_size??8,Math.min(fs,s.x*fs/widest,s.y/1.18/lines.length)))
    const pad=outline+3,height=fs*1.18
    const w=(s.x||widest)+pad*2,h=(s.y||height*lines.length)+pad*2
    const tex=make(world,w,h,ctx=>{
      ctx.font=`${fs}px ${world.host.fontFamily??'sans-serif'}`
      ctx.textAlign=align===1?'center':align===2?'right':'left'
      ctx.textBaseline='middle'
      ctx.fillStyle=css(ink);ctx.strokeStyle=css(border)
      ctx.lineJoin='round';ctx.lineWidth=outline
      const x=align===1?w/2:align===2?w-pad:pad
      const y=pad+(.5*height)+(h-2*pad-lines.length*height)*(vAlign===1?.5:vAlign===2?1:0)
      for(let i=0;i<lines.length;i++){
        if(outline)ctx.strokeText(lines[i],x,y+i*height)
        ctx.fillText(lines[i],x,y+i*height)
      }
    })
    if(tex)tex.$padding=pad
    this.words.set(n,{key,tex})
    return tex
  }
  style(box:Style,width:number,height:number){
    const radii=['top_left','top_right','bottom_right','bottom_left'].map(k=>
      Math.min(width*.5,height*.5,box['corner_radius_'+k]))
    const borders=sides.map(k=>box['border_width_'+k])
    const pad=box.shadow_size?box.shadow_size*2+Math.max(Math.abs(box.shadow_offset.x),Math.abs(box.shadow_offset.y)):0
    const key=[width,height,...radii,...borders,css(box.bg_color),css(box.border_color),pad,
      css(box.shadow_color),box.shadow_offset.x,box.shadow_offset.y,box.draw_center].join('|')
    const old=this.panels.get(box)
    if(old?.key===key)return old.tex
    const tex=make(box.$world,width+2*pad,height+2*pad,ctx=>{
      const [a,b,c,d]=radii,[l,t,r,bottom]=borders
      const shape=(x:number,y:number,w:number,h:number)=>{
        ctx.beginPath()
        ctx.moveTo(x+a,y)
        ctx.lineTo(x+w-b,y);ctx.quadraticCurveTo(x+w,y,x+w,y+b)
        ctx.lineTo(x+w,y+h-c);ctx.quadraticCurveTo(x+w,y+h,x+w-c,y+h)
        ctx.lineTo(x+d,y+h);ctx.quadraticCurveTo(x,y+h,x,y+h-d)
        ctx.lineTo(x,y+a);ctx.quadraticCurveTo(x,y,x+a,y)
        ctx.closePath()
      }
      if(pad){
        ctx.shadowColor=css(box.shadow_color)
        ctx.shadowBlur=box.shadow_size
        ctx.shadowOffsetX=box.shadow_offset.x;ctx.shadowOffsetY=box.shadow_offset.y
      }
      shape(pad,pad,width,height)
      if(borders.some(Boolean)){
        ctx.fillStyle=css(box.border_color);ctx.fill()
        ctx.shadowColor='transparent'
        shape(pad+l,pad+t,Math.max(0,width-l-r),Math.max(0,height-t-bottom))
      }
      if(box.draw_center){ctx.fillStyle=css(box.bg_color);ctx.fill()}
    })
    if(tex)tex.$padding=pad
    this.panels.set(box,{key,tex})
    return tex
  }
}

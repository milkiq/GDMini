import {Color,Rect2,Vector2} from './value.js'
import {compose} from './affine.js'
import type {DrawCommand,Texture} from './ports.js'
import {cropSprite} from './sprite-region.js'
import {arc,circle,stroke} from './custom-geometry.js'
import {recording,type DrawBuffer,type DrawTarget} from './custom-replay.js'
import {triangulate} from './triangulate.js'

const white=/* @__PURE__ */new Color(1,1,1)
export function textureSize(texture:Texture){return new Vector2(texture.width,texture.height)}

// A basic Game or Panel import must not link the glyph shaper. The font
// resource owns the text pipeline and supplies it when the script uses one.
export const paintText=Symbol('paintText')
interface DrawingFont {
  [paintText](out:DrawBuffer,pos:Vector2,text:string,align:number,width:number,size:number,
              stroke:number,tint:Color,direction:number,orientation:number,oversampling:number,
              paragraph?:{maxLines:number;breaks:number}):void
}
function character(out:DrawBuffer,font:DrawingFont,pos:Vector2,ch:string,size:number,stroke:number,tint:Color,oversampling:number){
  if(!ch||String.fromCodePoint(ch.codePointAt(0)!)!==ch)
    throw RangeError('Canvas character requires exactly one Unicode code point')
  // FreeType draws the original glyph for the default (-1) and zero outline.
  font[paintText](out,pos,ch,0,-1,size,stroke===-1?0:stroke,tint,0,0,oversampling)
}
export const textMethods={
  draw_char(this:DrawTarget,font:DrawingFont,pos:Vector2,ch:string,size=16,tint=white,oversampling=0){
    character(this[recording](),font,pos,ch,size,0,tint,oversampling)
  },
  draw_char_outline(this:DrawTarget,font:DrawingFont,pos:Vector2,ch:string,size=16,stroke=-1,tint=white,oversampling=0){
    character(this[recording](),font,pos,ch,size,stroke,tint,oversampling)
  },
  draw_string(this:DrawTarget,font:DrawingFont,pos:Vector2,text:string,align=0,width=-1,size=16,tint=white,
              flags=3,direction=0,orientation=0,oversampling=0){
    const out=this[recording]()
    font[paintText](out,pos,text,align,width,size,0,tint,direction,orientation,oversampling)
  },
  draw_string_outline(this:DrawTarget,font:DrawingFont,pos:Vector2,text:string,align=0,width=-1,size=16,
                      stroke=1,tint=white,flags=3,direction=0,orientation=0,oversampling=0){
    const out=this[recording]()
    if(stroke)font[paintText](out,pos,text,align,width,size,stroke,tint,direction,orientation,oversampling)
  }
}
export const paragraphMethods={
  draw_multiline_string(this:DrawTarget,font:DrawingFont,pos:Vector2,text:string,align=0,width=-1,size=16,
                        maxLines=-1,tint=white,breaks=3,flags=3,direction=0,orientation=0,oversampling=0){
    const out=this[recording]()
    font[paintText](out,pos,text,align,width,size,0,tint,direction,orientation,oversampling,{maxLines,breaks})
  },
  draw_multiline_string_outline(this:DrawTarget,font:DrawingFont,pos:Vector2,text:string,align=0,width=-1,size=16,
                                maxLines=-1,stroke=1,tint=white,breaks=3,flags=3,direction=0,orientation=0,oversampling=0){
    const out=this[recording]()
    if(stroke)font[paintText](out,pos,text,align,width,size,stroke,tint,direction,orientation,oversampling,{maxLines,breaks})
  }
}

function image(out:DrawBuffer,texture:Texture,rect:Rect2,modulate:Color,transpose:boolean,
               tile=false,source?:Rect2,clip=true){
  const width=Math.abs(rect.size.x),height=Math.abs(rect.size.y)
  if(!width||!height||!texture.width||!texture.height)return
  const flipH=(rect.size.x<0)!==((source?.size.x??0)<0),flipV=(rect.size.y<0)!==((source?.size.y??0)<0)
  if(source){
    const w=Math.abs(source.size.x),h=Math.abs(source.size.y)
    if(!w||!h)return
    texture=cropSprite(texture,source.position.x,source.position.y,w,h,clip)
  }
  const {x,y}=rect.position
  const transform=transpose?compose(out.transform,[0,1,1,0,x,y]):out.transform
  const stepX=tile?texture.width:width,stepY=tile?texture.height:height
  if(stepX<=0||stepY<=0||Math.ceil(width/stepX)*Math.ceil(height/stepY)>65536)
    throw RangeError('Invalid tiled texture extent')
  for(let dy=0;dy<height;dy+=stepY)for(let dx=0;dx<width;dx+=stepX){
    const w=Math.min(stepX,width-dx),h=Math.min(stepY,height-dy)
    const left=flipH?width-dx-w:dx,top=flipV?height-dy-h:dy
    const cut=w!==stepX||h!==stepY?cropSprite(texture,0,0,w,h,true):texture
    const offset=transpose?new Vector2(left,top):new Vector2(x+left,y+top)
    out.commands.push({kind:'image',texture:cut,size:new Vector2(w,h),offset,transform,tint:modulate,flipH,flipV})
  }
}

type Polygon=Extract<DrawCommand,{kind:'polygon'}>
const triangle=[0,1,2]
function polygon(out:DrawBuffer,points:readonly Vector2[],color:Color,uv:readonly Vector2[]|undefined,
                 texture:Texture|null,colors?:readonly Color[]){
  const n=points.length
  if(n<3)return
  if((uv?.length&&uv.length!==n)||(colors?.length&&colors.length!==n))
    throw RangeError('Polygon attributes must match its vertex count')
  const {commands,transform}=out
  if(!texture&&!uv?.length&&!colors?.length){
    commands.push({kind:'polygon',points:points.slice(),color,transform})
    return
  }
  const indices=n===3?triangle:triangulate(points).indices
  if(!indices.length)return
  const previous=commands[commands.length-1]
  // Adjacent triangle submissions with the same material form a single draw.
  // Preserve submission order and take a snapshot of the supplied arrays.
  if(n===3&&texture&&uv?.length&&!colors&&previous?.kind==='polygon'&&previous.transform===transform&&
     previous.mesh?.texture===texture&&previous.mesh.uv&&!previous.mesh.colors&&previous.color.equals(color)){
    const k=previous.points.length
    previous.points.push(points[0],points[1],points[2])
    previous.mesh.uv.push(uv[0],uv[1],uv[2])
    previous.mesh.indices.push(k,k+1,k+2)
    return
  }
  const command:Polygon={kind:'polygon',transform,points:points.slice(),color,
    mesh:{indices:indices.slice(),uv:uv?.length?uv.slice():undefined,texture:texture??undefined,colors:colors?.slice()}}
  commands.push(command)
}

// Installed only in the custom painting profile. Every entry checks the draw
// scope before doing any work, including no-op shapes and empty strings.
export const paintMethods={
  draw_texture(this:DrawTarget,texture:Texture,position:Vector2,modulate=white){
    const {commands,transform}=this[recording]()
    commands.push({kind:'image',texture,offset:position,tint:modulate,transform})
  },
  draw_texture_rect(this:DrawTarget,texture:Texture,rect:Rect2,tile:boolean,modulate=white,transpose=false){
    image(this[recording](),texture,rect,modulate,transpose,tile)
  },
  draw_texture_rect_region(this:DrawTarget,texture:Texture,rect:Rect2,src:Rect2,modulate=white,transpose=false,clipUV=true){
    image(this[recording](),texture,rect,modulate,transpose,false,src,clipUV)
  },
  draw_line(this:DrawTarget,from:Vector2,to:Vector2,color:Color,width=-1,antialiased=false){
    stroke(this[recording](),[from,to],color,width,antialiased)
  },
  draw_polyline(this:DrawTarget,points:readonly Vector2[],color:Color,width=-1,antialiased=false){
    stroke(this[recording](),points,color,width,antialiased)
  },
  draw_circle(this:DrawTarget,pos:Vector2,radius:number,color:Color,filled=true,width=-1,antialiased=false){
    circle(this[recording](),pos,radius,color,filled,width,antialiased)
  },
  draw_arc(this:DrawTarget,center:Vector2,radius:number,from:number,to:number,count:number,color:Color,width=-1,antialiased=false){
    arc(this[recording](),center,radius,from,to,count,color,width,antialiased)
  },
  draw_polygon(this:DrawTarget,points:readonly Vector2[],colors:readonly Color[],uv?:readonly Vector2[],texture:Texture|null=null){
    polygon(this[recording](),points,colors.length===1?colors[0]:white,uv,texture,colors.length>1?colors:undefined)
  },
  draw_colored_polygon(this:DrawTarget,points:readonly Vector2[],color:Color,uv?:readonly Vector2[],texture:Texture|null=null){
    polygon(this[recording](),points,color,uv,texture)
  }
}

import type {Affine,DrawCommand} from './ports.js'

/** With MSAA off Godot covers a solid pixel when its centre is inside the
 * half-open polygon. For axis-aligned rectangles that rule is exact, even
 * when translating by half a physical pixel. Do not round scene transforms,
 * input coordinates or sloped edges. */
export function rectangularFill(item:DrawCommand,view?:Affine){
  if(item.kind!=='polygon'||item.points.length!==4||item.snap)return false
  const [xx,xy,yx,yy]=item.transform
  if((xy||yx)&&(xx||yy))return false
  const [a,b,c,d]=item.points
  if(view){
    // Canvas can keep its normal affine drawing path when both opposing
    // corners are already on device pixels. Include the viewport offset.
    const [sx,,,sy,tx,ty]=view
    const [, , , , x, y]=item.transform
    const aligned=(p:typeof a)=>Number.isInteger((xx*p.x+yx*p.y+x)*sx+tx)
                                &&Number.isInteger((xy*p.x+yy*p.y+y)*sy+ty)
    if(aligned(a)&&aligned(c))return false
  }
  return (a.x===b.x&&b.y===c.y&&c.x===d.x&&d.y===a.y)||
         (a.y===b.y&&b.x===c.x&&c.y===d.y&&d.x===a.x)
}
export function pixelBoundary(v:number){return Math.ceil(v-.5)}

/** A unit nearest-neighbor texel covers precisely one framebuffer pixel.
 * For this case subpixel coverage is just a translation: Canvas2D must not
 * partially blend the outside edges and a GPU's subpixel grid must not move
 * an edge across the pixel centre. Leave scaled and filtered sampling alone. */
export function pixelAlignedSprite(item:DrawCommand,view:Affine){
  if(item.kind!=='image'||item.snap||item.sampling!=='nearest')return false
  const [a,b,c,d,x,y]=item.transform
  if((a||d)&&(b||c))return false
  const [sx,,,sy,tx,ty]=view,{offset:p,texture:t,size}=item
  if(Number.isInteger((p.x*a+p.y*c+x)*sx+tx)&&Number.isInteger((p.x*b+p.y*d+y)*sy+ty))return false
  const source=t.source
  if(source&&!source.every(Number.isInteger))return false
  return (Math.abs(a*sx)+Math.abs(b*sy))*(size?.x??t.width)===(source?.[2]??t.width)&&
         (Math.abs(c*sx)+Math.abs(d*sy))*(size?.y??t.height)===(source?.[3]??t.height)
}

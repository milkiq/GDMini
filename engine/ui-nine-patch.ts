import {Color,Vector2} from './value.js'
import {cropSprite} from './sprite-region.js'
import type {Affine,DrawCommand,Texture} from './ports.js'

type Quad=readonly [number,number,number,number]
export type NinePatch={
  slice:Quad
  region?:Quad
  tint?:Quad
  center?:boolean
  horizontal?:number
  vertical?:number
}
type Part={offset:number;size:number;src:number;length:number;middle:boolean;flip?:boolean}
const limit=65536

// The compatibility shader tests the leading margin first. On a very small
// rectangle it clips that margin and consumes only the visible suffix of the
// opposite edge. Tile-fit chooses the nearest whole number of tiles.
function parts(origin:number,length:number,before:number,after:number,total:number,mode:number){
  before=Math.max(0,Math.min(length,before))
  after=Math.max(0,Math.min(length,after))
  const start=Math.min(total,before),end=Math.max(start,total-after),source=length-before-after
  const spans:Part[]=[]
  if(start>0)spans.push({offset:0,size:start,src:origin,length:start,middle:false})
  if(end>start&&source>0){
    const ratio=(end-start)/source
    const count=mode===1?Math.ceil(ratio):mode===2?Math.max(1,Math.round(ratio)):1
    if(count>limit)throw RangeError('Invalid nine-patch tile count')
    const stride=mode===1?source:(end-start)/count
    for(let i=0;i<count;i++){
      const offset=start+i*stride
      const size=(i===count-1?end:start+(i+1)*stride)-offset
      if(size>0)spans.push({offset,size,src:origin+before,length:mode===1?Math.min(size,source):source,middle:true})
    }
  }else if(end>start&&source<0&&mode===0){
    // Overlapping source margins make the shader's stretch slope negative.
    spans.push({offset:start,size:end-start,src:origin+length-after,length:-source,middle:true,flip:true})
  }else if(end>start&&source===0&&mode===0){
    // A zero-width stretch band samples the texel at the split point.
    spans.push({offset:start,size:end-start,src:origin+Math.min(before,Math.max(0,length-1)),
      length:Math.min(length,1),middle:true})
  }
  if(end<total)spans.push({offset:end,size:total-end,src:origin+length-(total-end),length:total-end,middle:false})
  return spans
}

export function drawNinePatch(out:DrawCommand[],m:Affine,size:Vector2,texture:Texture,box:NinePatch,expand?:Quad){
  const {width,height}=texture
  if(!(width>0&&height>0&&size.x>0&&size.y>0&&Number.isFinite(size.x+size.y)))return
  const region=box.region
  const [u,v,w,h]=region&&region[2]>0&&region[3]>0?region:[0,0,width,height]
  const [l,t,r,b]=box.slice
  // Work in logical texture coordinates until the final crop, including for
  // nested atlas regions. Never expose adjacent atlas cells on an overshoot.
  const left=Math.max(u,0),top=Math.max(v,0),right=Math.min(width,u+w),bottom=Math.min(height,v+h)
  if(!(right>left&&bottom>top))return
  // StyleBoxTexture applies the four extensions after get_rect_region().
  const [el,et,er,eb]=expand??[0,0,0,0]
  const dx=(left-u)*size.x/w-el,dy=(top-v)*size.y/h-et
  const wide=size.x*((right-left)/w)+el+er,high=size.y*((bottom-top)/h)+et+eb
  if(!(wide>0&&high>0&&Number.isFinite(wide+high)))return
  const xs=parts(left,right-left,l,r,wide,box.horizontal??0)
  const ys=parts(top,bottom-top,t,b,high,box.vertical??0)
  const tint=box.tint?new Color(...box.tint):undefined
  const middle=box.center===false?xs.filter(x=>!x.middle):xs
  const count=ys.reduce((n,y)=>n+(y.middle?middle:xs).length,0)
  if(count>limit)throw RangeError('Invalid nine-patch tile count')
  for(const y of ys)for(const x of y.middle?middle:xs){
    out.push({kind:'image',texture:cropSprite(texture,x.src,y.src,x.length,y.length,true),
      transform:m,offset:new Vector2(dx+x.offset,dy+y.offset),size:new Vector2(x.size,y.size),tint,
      flipH:x.flip,flipV:y.flip})
  }
}

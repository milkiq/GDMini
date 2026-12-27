import {Color, Vector2} from './value.js'
import {compose} from './affine.js'
import type {Affine, DrawCommand} from './ports.js'

export type Glyph = readonly [id:number, x:number, y:number, clusterEnd?:number, advance?:number]
type Cell = readonly [page:number, u:number, v:number, width:number, height:number, offsetX:number, offsetY:number]
export type FontRun = readonly [width:number, advance:number, glyphs:readonly Glyph[]]
// TextServer can shape several code points into one glyph. Interpolate only
// within such a cluster. Host glyphs already carry code-point end indices.
export function textColumns(run:FontRun,count:number){
  const result=[0],glyphs=run[2]
  let begin=0
  for(let i=0;i<glyphs.length&&begin<count;i++){
    const end=Math.min(count,glyphs[i][3]??i+1)
    if(end<=begin)continue
    const edge=glyphs[i+1]?.[1]??run[1]
    const width=(edge-result[begin])/(end-begin)
    for(let j=begin+1;j<=end;j++)result.push(result[begin]+width*(j-begin))
    begin=end
  }
  while(result.length<=count)result.push(run[1])
  return result
}

export type FontData = {
  readonly units:1|2|4
  readonly size:number
  readonly height:number
  readonly ascent:number
  readonly dynamic?:boolean
  readonly outlineSize?:number
  readonly pages:readonly string[]
  readonly glyphs:Readonly<Record<number,readonly (Cell|readonly [])[]>>
  readonly outline?:Readonly<Record<number,readonly (Cell|readonly [])[]>>
  readonly runs:Readonly<Record<string, FontRun>>
}
export type RGBA = readonly [number,number,number,number]
// Direct module users can instantiate a control without a project. Compiled
// constructors always supply their own baked / strict font instead.
export const hostFont:FontData={units:1,size:16,ascent:18,height:23,runs:{},glyphs:{},pages:[],dynamic:true}
export type TextStyle = {
  font?:FontData
  font_size?:number
  font_color?:RGBA
  font_outline_color?:RGBA
  outline_size?:number
  font_shadow_color?:RGBA
  shadow_offset_x?:number
  shadow_offset_y?:number
  shadow_outline_size?:number
  text_highlight_h_padding?:number
  text_highlight_v_padding?:number
}
export type TextMeasurer = (ch:string, size:number) => number
// Host registrations can outlive one another in either order. Keep the last
// live host active and restore the caller's default when all hosts are gone.
let defaultMeasurer:TextMeasurer|undefined
const hostMeasurers:TextMeasurer[]=[]
export function setTextMeasurer(fn:TextMeasurer|undefined, scoped=false){
  if(!scoped||!fn){defaultMeasurer=fn;return}
  hostMeasurers.push(fn)
  return ()=>{
    const i=hostMeasurers.indexOf(fn)
    if(i>=0)hostMeasurers.splice(i,1)
  }
}

function estimateAdvance(ch:string,size:number){
  const cp=ch.codePointAt(0)??32
  if(cp===32||cp===160)return size*0.32
  if(cp<0x80){
    if('iIl1.,;:\'|!'.includes(ch))return size*0.32
    if('WM@#%'.includes(ch))return size*0.78
    return size*0.56
  }
  if(cp>=0x1100&&((cp>=0x2e80&&cp<=0xa4cf)||(cp>=0xac00&&cp<=0xd7a3)||(cp>=0xf900&&cp<=0xfaff)||(cp>=0xfe10&&cp<=0xfe6f)||(cp>=0xff00&&cp<=0xff60)||(cp>=0x20000&&cp<=0x3fffd)))
    return size
  return size*0.65
}
function measureChar(ch:string,size:number){
  const measurer=hostMeasurers[hostMeasurers.length-1]??defaultMeasurer
  if(measurer){
    const w=measurer(ch,size)
    if(Number.isFinite(w)&&w>0)return w
  }
  return estimateAdvance(ch,size)
}
export function fontLineHeight(font:FontData|undefined,sizeOverride?:number){
  if(sizeOverride&&font&&sizeOverride!==font.size)return Math.max(1,Math.round(font.height*sizeOverride/font.size))
  if(font)return font.height
  return Math.round((sizeOverride??16)*1.4375)
}

const choices=/* @__PURE__ */new WeakMap<FontData,Map<string,string[]>>()
function index(font:FontData){
  const cached=choices.get(font)
  if(cached)return cached
  const map=new Map<string,string[]>()
  for(const key of Object.keys(font.runs)){
    if(key.length<2)continue
    const bucket=map.get(key[1])??[]
    bucket.push(key.slice(1))
    map.set(key[1],bucket)
  }
  for(const bucket of map.values())bucket.sort((a,b)=>b.length-a.length)
  choices.set(font,map)
  return map
}

function shapeDynamic(text:string,size:number):FontRun{
  const glyphs:Glyph[]=[]
  let cursor=0,idx=0
  for(const ch of text){
    const adv=measureChar(ch,size)
    const cp=ch.codePointAt(0)??32
    glyphs.push([-(cp+1),cursor,0,idx+1,adv])
    cursor+=adv
    idx++
  }
  return [Math.ceil(cursor),cursor,glyphs]
}

// TextServer already shaped each complete input string. Numbers and HUD text
// can also be assembled from whole baked tokens. Use the host only for misses
// in a non-strict export or for a runtime size without a matching atlas.
export function shape(font:FontData|undefined, text:string, sizeOverride?:number):FontRun {
  if(!text)return [0,0,[]]
  if(!font)throw Error('Text requires a baked project font')
  const effSize=sizeOverride??font.size
  if(font.dynamic&&effSize!==font.size)return shapeDynamic(text,effSize)
  if(effSize!==font.size){
    // A strict export cannot ask the host to rasterize another size. Keep
    // its original glyphs and scale advances and atlas quads together.
    const original=shape(font,text),scale=effSize/font.size,advance=original[1]*scale
    return [Math.ceil(advance),advance,original[2].map(([id,x,y,end,step])=>
      [id,x*scale,y*scale,end,step===undefined?undefined:step*scale])]
  }
  const hit=font.runs['|'+text]
  if(hit)return hit
  const tokens=index(font),parts=new Array<string>(text.length)
  for(let i=text.length-1;i>=0;i--){
    for(const word of tokens.get(text[i])??[]){
      if((i+word.length===text.length||parts[i+word.length])&&text.startsWith(word,i)){
        parts[i]=word
        break
      }
    }
  }
  if(!parts[0]){
    if(font.dynamic)return shapeDynamic(text,effSize)
    throw RangeError('Unbaked UI text '+text.slice(0,24)+' (declare gdmini/ui_text)')
  }
  const glyphs:Glyph[]=[]
  let cursor=0,characters=0
  for(let i=0;i<text.length;i+=parts[i].length){
    const part=font.runs['|'+parts[i]]
    for(const [id,x,y,end] of part[2])
      glyphs.push(end===undefined?[id,cursor+x,y]:[id,cursor+x,y,characters+end])
    characters+=Array.from(parts[i]).length
    cursor+=part[1]
  }
  return [Math.ceil(cursor),cursor,glyphs]
}

export type CharFxResult={visible:boolean;color:RGBA;offsetX:number;offsetY:number;matrix?:Affine}
export type CharFxCallback=(index:number,cx:number,cy:number,color:RGBA)=>CharFxResult

export function paintRun(commands:DrawCommand[], transform:Affine, font:FontData|undefined, run:FontRun,
                         left:number, top:number, color:RGBA, outline=false, characters=Infinity,
                         sizeOverride?:number, outlineSize?:number, charFx?:CharFxCallback) {
  if(!run[2].length)return
  if(!font)throw Error('Missing font')
  const effSize=sizeOverride??font.size
  const scale=font.dynamic?1:effSize/font.size
  const baseTint=new Color(...color)
  let glyphIndex=0
  for(const [id,x,y,end,adv] of run[2]){
    const idx=glyphIndex++
    if(end!==undefined&&end>characters)continue
    let texture:{asset:string;width:number;height:number;source?:readonly [number,number,number,number]}
    let ox:number,oy:number,gw:number,gh:number
    if(id<0){
      const cp=-id-1
      const ch=String.fromCodePoint(cp)
      if(ch===' '||ch==='\u00a0'||ch==='\t')continue
      const stroke=outline?Math.max(1,outlineSize??font.outlineSize??0):0
      const width=adv??measureChar(ch,effSize)
      const pad=Math.ceil(stroke+2)
      gw=Math.max(1,Math.ceil(width)+pad*2)
      gh=Math.max(1,Math.ceil(effSize*1.4)+pad*2)
      const baseline=Math.round(effSize*1.05)
      const asset='\0g:'+effSize+':'+stroke+':'+gw+':'+gh+':'+pad+':'+baseline+':'+ch
      texture={asset,width:gw,height:gh}
      ox=Math.floor(left+x)-pad
      oy=Math.floor(top+y)-pad
    }else{
      const phases=font.units
      const actual=left+x+(phases>1?0.5/phases:0)
      const origin=Math.floor(actual)
      const table=outline?font.outline:font.glyphs
      if(!table)continue
      const cell=table[id][Math.floor(actual*phases)-phases*origin]
      if(!cell.length)continue // whitespace
      const [page,u,v,width,height,dx,dy]=cell
      gw=width*scale;gh=height*scale
      texture={asset:font.pages[page],width,height,source:[u,v,width,height] as const}
      ox=origin+dx*scale
      oy=Math.floor(top+font.ascent*scale+y)+dy*scale
    }
    if(charFx){
      const cx=ox+gw*0.5,cy=oy+gh*0.5
      const fx=charFx(idx,cx,cy,color)
      if(!fx.visible)continue
      const tint=new Color(...fx.color)
      let cmdTransform=transform
      let offset=new Vector2(ox+fx.offsetX,oy+fx.offsetY)
      if(fx.matrix){
        const localM=compose([1,0,0,1,cx+fx.offsetX,cy+fx.offsetY],compose(fx.matrix,[1,0,0,1,-cx,-cy]))
        cmdTransform=compose(transform,localM)
        offset=new Vector2(ox,oy)
      }
      commands.push({kind:'image',texture,transform:cmdTransform,offset,tint,size:scale!==1?new Vector2(gw,gh):undefined})
    }else{
      commands.push({kind:'image',texture,transform,offset:new Vector2(ox,oy),tint:baseTint,size:scale!==1?new Vector2(gw,gh):undefined})
    }
  }
}

export function alignment(mode:number){
  if(mode!==0&&mode!==1&&mode!==2)throw RangeError('Unsupported text alignment')
  return mode
}

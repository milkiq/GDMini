import {Color, Vector2} from './value.js'
import type {Affine, DrawCommand} from './ports.js'

type Glyph = readonly [id:number, x:number, y:number, clusterEnd?:number]
type Cell = readonly [page:number, u:number, v:number, width:number, height:number, offsetX:number, offsetY:number]
export type FontRun = readonly [width:number, advance:number, glyphs:readonly Glyph[]]
export type FontData = {
  readonly units:1|2|4
  readonly size:number
  readonly height:number
  readonly ascent:number
  readonly pages:readonly string[]
  readonly glyphs:Readonly<Record<number,readonly (Cell|readonly [])[]>>
  readonly outline?:Readonly<Record<number,readonly (Cell|readonly [])[]>>
  readonly runs:Readonly<Record<string, FontRun>>
}
export type RGBA = readonly [number,number,number,number]
export type TextStyle = {font?:FontData; font_color?:RGBA}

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

// TextServer already shaped each complete input string. Numbers and HUD text
// can also be assembled from whole baked tokens. Never fall back to host fonts.
export function shape(font:FontData|undefined, text:string):FontRun {
  if(!text)return [0,0,[]]
  if(!font)throw Error('Text requires a baked project font')
  const hit=font.runs['|'+text]
  if(hit)return hit
  // A locally longest match may leave a suffix with no baked run. Choose
  // the longest run that also permits the remaining characters to render.
  const tokens=index(font),parts=new Array<string>(text.length)
  for(let i=text.length-1;i>=0;i--){
    for(const word of tokens.get(text[i])??[]){
      if((i+word.length===text.length||parts[i+word.length])&&text.startsWith(word,i)){
        parts[i]=word
        break
      }
    }
  }
  if(!parts[0])throw RangeError('Unbaked UI text '+text.slice(0,24)+' (declare gdmini/ui_text)')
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

export function paintRun(commands:DrawCommand[], transform:Affine, font:FontData|undefined, run:FontRun,
                         left:number, top:number, color:RGBA, outline=false,characters=Infinity) {
  if(!run[2].length)return
  if(!font)throw Error('Missing font')
  const tint=new Color(...color)
  for(const [id,x,y,end] of run[2]){
    if(end!==undefined&&end>characters)continue
    // These are real rasterizations of each horizontal subpixel variant.
    const phases=font.units
    const actual=left+x+(phases>1?0.5/phases:0)
    const origin=Math.floor(actual)
    const cell=(outline?font.outline!:font.glyphs)[id][Math.floor(actual*phases)-phases*origin]
    if(!cell.length)continue // whitespace
    const [page,u,v,width,height,dx,dy]=cell
    const texture={asset:font.pages[page],width,height,source:[u,v,width,height] as const}
    const offset=new Vector2(origin+dx,Math.floor(top+font.ascent+y)+dy)
    commands.push({kind:'image',texture,transform,offset,tint})
  }
}

export function alignment(mode:number){
  if(mode!==0&&mode!==1&&mode!==2)throw RangeError('Unsupported text alignment')
  return mode
}

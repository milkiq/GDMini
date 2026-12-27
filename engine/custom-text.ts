import {Color,Vector2} from './value.js'
import {Resource} from './resource.js'
import {alignment,fontLineHeight,paintRun,shape,type FontData} from './font.js'
import {paintText} from './custom-draw.js'
import type {DrawBuffer} from './custom-geometry.js'

const dynamic:FontData={units:1,size:16,height:23,ascent:17,pages:[],glyphs:{},runs:{},dynamic:true}

export class Font extends Resource {
  constructor(path='',readonly tables:readonly FontData[]=[],readonly strict=false){super(path)}
  get_string_size(text:string,align=0,width=-1,size=16,flags=3,direction=0,orientation=0){
    return fontStringSize(this,text,align,width,size,flags,direction,orientation)
  }
  [paintText](out:DrawBuffer,pos:Vector2,text:string,align:number,width:number,size:number,
              stroke:number,tint:Color,direction:number,orientation:number,oversampling:number){
    if(oversampling!==0)throw RangeError('Canvas text requires default oversampling')
    const {table,run}=line(this,text,align,size,direction,orientation,stroke)
    // draw_string positions the baseline, while paintRun accepts a line top.
    // Dynamic glyphs use the host baseline encoded in the glyph cache key.
    const left=pos.x+(width<0?0:(width-run[0])*align*.5)
    const top=pos.y-(run[2][0]?.[0]<0?Math.round(size*1.05):table.ascent)
    paintRun(out.commands,out.transform,table,run,left,top,[tint.r,tint.g,tint.b,tint.a],
      stroke>0,Infinity,size,stroke)
  }
}
export class FontFile extends Font {}

function line(font:Font,text:string,align:number,size:number,direction:number,orientation:number,stroke=0){
  alignment(align)
  if(!Number.isSafeInteger(size)||size<1||size>4096||!Number.isSafeInteger(stroke)||stroke<0||stroke>4096)
    throw RangeError('Invalid canvas font size or outline')
  if((direction!==0&&direction!==1)||orientation!==0)
    throw RangeError('Canvas text requires horizontal left-to-right layout')
  const match=font.tables.find(t=>t.size===size&&(!stroke||t.outlineSize===stroke&&t.outline))
  if(!match&&font.strict)throw RangeError('Unbaked canvas font size or outline')
  const table=match??dynamic
  const run=shape(table,text,size)
  return {table,run}
}

export function fontStringSize(font:Font,text:string,align=0,width=-1,size=16,flags=3,direction=0,orientation=0){
  const {table,run}=line(font,text,align,size,direction,orientation)
  return new Vector2(run[0],fontLineHeight(table,size))
}


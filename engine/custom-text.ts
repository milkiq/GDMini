import {Color,Vector2} from './value.js'
import {Resource} from './resource.js'
import {alignment,fontLineHeight,paintRun,shape,type FontData,type FontRun} from './font.js'
import {layoutLabel,trimLabel} from './ui-label-flow.js'
import {paintText} from './custom-draw.js'
import type {DrawBuffer} from './custom-replay.js'

const dynamic:FontData={units:1,size:16,height:23,ascent:17,pages:[],glyphs:{},runs:{},dynamic:true}
declare const GDMINI_CUSTOM_PARAGRAPHS:boolean

export class Font extends Resource {
  constructor(path='',readonly tables:readonly FontData[]=[],readonly strict=false){super(path)}
  get_string_size(text:string,align=0,width=-1,size=16,flags=3,direction=0,orientation=0){
    return fontStringSize(this,text,align,width,size,flags,direction,orientation)
  }
  [paintText](out:DrawBuffer,pos:Vector2,text:string,align:number,width:number,size:number,
              stroke:number,tint:Color,direction:number,orientation:number,oversampling:number,
              paragraph?:{maxLines:number;breaks:number}){
    if(oversampling!==0)throw RangeError('Canvas text requires default oversampling')
    const table=fontTable(this,align,size,direction,orientation,stroke)
    // The API positions the first baseline. paintRun takes the top of the
    // line, including for fallback glyphs with a host-defined ascent.
    const paint=(run:FontRun,x:number,baseline:number)=>{
      const top=baseline-(run[2][0]?.[0]<0?Math.round(size*1.05):table.ascent)
      paintRun(out.commands,out.transform,table,run,x,top,[tint.r,tint.g,tint.b,tint.a],
        stroke>0,Infinity,size,stroke)
    }
    if((typeof GDMINI_CUSTOM_PARAGRAPHS==='undefined'||GDMINI_CUSTOM_PARAGRAPHS)&&paragraph){
      const {maxLines,breaks}=paragraph
      if(!Number.isSafeInteger(maxLines)||!Number.isFinite(width)||!Number.isSafeInteger(breaks)||
         breaks<0||breaks>255||(breaks&32))throw RangeError('Unsupported canvas paragraph layout')
      const mode=(breaks&2)?(breaks&8?3:2):breaks&4?1:0
      const trim=breaks&16?192:breaks
      const source=text.replace(/\r\n?/g,'\n')
      const style={font:table,font_size:size}
      const rows=layoutLabel(breaks&1?source:source.replace(/\n/g,' '),style,width,mode,trim)
      const count=maxLines<0?rows.length:Math.min(rows.length,maxLines)
      const available=width>0?width:rows.slice(0,count).reduce((w,row)=>Math.max(w,row.run[0]),0)
      const height=fontLineHeight(table,size)
      for(let i=0;i<count;i++){
        const row=rows[i]
        const run=width>0&&row.run[1]>width?trimLabel(row,style,width,1,'',false):row.run
        const space=available-run[0]
        const left=align===1?Math.floor(Math.max(0,space)/2):align===2?space:0
        paint(run,pos.x+left,pos.y+i*height)
      }
    }else{
      const run=shape(table,text,size)
      paint(run,pos.x+(width<0?0:(width-run[0])*align*.5),pos.y)
    }
  }
}
export class FontFile extends Font {}

function fontTable(font:Font,align:number,size:number,direction:number,orientation:number,stroke=0){
  alignment(align)
  if(!Number.isSafeInteger(size)||size<1||size>4096||!Number.isSafeInteger(stroke)||stroke<0||stroke>4096)
    throw RangeError('Invalid canvas font size or outline')
  if((direction!==0&&direction!==1)||orientation!==0)
    throw RangeError('Canvas text requires horizontal left-to-right layout')
  const match=font.tables.find(t=>t.size===size&&(!stroke||t.outlineSize===stroke&&t.outline))
  if(!match&&font.strict)throw RangeError('Unbaked canvas font size or outline')
  return match??dynamic
}

export function fontStringSize(font:Font,text:string,align=0,width=-1,size=16,flags=3,direction=0,orientation=0){
  const table=fontTable(font,align,size,direction,orientation),run=shape(table,text,size)
  return new Vector2(run[0],fontLineHeight(table,size))
}

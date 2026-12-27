import {shape,textColumns,type Glyph,type FontRun,type TextStyle} from './font.js'

export type LabelRow={run:FontRun;chars:string[];start:number;paragraph:number}
const whitespace=(s:string)=>s===' '||s==='\t'||s==='\u3000'
const boundary=(s:string)=>whitespace(s)||s==='-'||s==='\u200b'||/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7a3]/u.test(s)

// Keep TextServer's kerning and glyph IDs when cutting an authored string.
// A glyph may cover several code points. Never split it at an arbitrary break.
function crop(run:FontRun,x:number,to:number,start:number,end:number,indices:number[]):FontRun{
  const glyphs:Glyph[]=[]
  for(let i=indices[start];i<indices[end];i++){
    const [id,dx,y,final,advance]=run[2][i]
    glyphs.push([id,dx-x,y,(final??i+1)-start,advance])
  }
  const width=Math.max(0,to-x)
  return [Math.ceil(width),width,glyphs]
}
function glyphIndices(run:FontRun,count:number){
  const indices=[0]
  let i=0
  for(let j=1;j<=count;j++){
    while(i<run[2].length&&(run[2][i][3]??i+1)<=j)i++
    indices.push(i)
  }
  return indices
}

export function layoutLabel(text:string,style:TextStyle,width:number,mode:number,trim:number):LabelRow[]{
  const rows:LabelRow[]=[]
  let start=0,paragraph=0
  for(const line of text.split('\n')){
    const chars=Array.from(line),run=shape(style.font,line,style.font_size)
    const n=chars.length
    if(!mode||width<=0||run[1]<=width||n<2){
      rows.push({run,chars,start,paragraph})
    }else{
      const edges=textColumns(run,n),indices=glyphIndices(run,n)
      let begin=0
      while(begin<n){
        let end=begin,atWord=begin
        while(end<n&&edges[end+1]-edges[begin]<=width){
          if(boundary(chars[end]))atWord=end+1
          end++
        }
        if(end<n&&mode>1){
          if(whitespace(chars[end]))end++
          else if(atWord>begin)end=atWord
          else if(mode===2){
            while(end<n&&!boundary(chars[end]))end++
            if(end<n&&whitespace(chars[end]))end++
          }
        }
        end=Math.max(end,begin+1)
        while(end<n&&indices[end]===indices[end-1])end++
        let last=end
        if(end<n&&trim&128)while(last>begin&&whitespace(chars[last-1]))last--
        rows.push({run:crop(run,edges[begin],edges[last],begin,last,indices),chars:chars.slice(begin,last),
          start:start+begin,paragraph})
        begin=end
        if(trim&64)while(begin<n&&whitespace(chars[begin]))begin++
      }
    }
    start+=n+1
    paragraph++
  }
  return rows
}

export function trimLabel(row:LabelRow,style:TextStyle,width:number,mode:number,ellipsis:string,hidden:boolean):FontRun{
  const {run,chars}=row
  if(!mode||(!hidden&&run[1]<=width))return run
  const tail=mode>=3||hidden?shape(style.font,ellipsis||'…',style.font_size):undefined
  const edges=textColumns(run,chars.length),indices=glyphIndices(run,chars.length)
  const room=width-(tail?.[1]??0)
  let end=chars.length
  while(end>0&&edges[end]>room)end--
  if(mode===2||mode===4||mode===6){
    while(end>0&&end<chars.length&&!boundary(chars[end-1])&&!whitespace(chars[end]))end--
  }
  while(end>0&&(whitespace(chars[end-1])||indices[end]===indices[end-1]))end--
  const head=crop(run,0,edges[end],0,end,indices)
  if(!tail||room<0&&mode<5&&!hidden)return head
  const advance=head[1]+tail[1]
  const glyphs:Glyph[]=tail[2].map(([id,x,y,final,adv])=>[id,head[1]+x,y,end+(final??1),adv])
  return [Math.ceil(advance),advance,[...head[2],...glyphs]]
}

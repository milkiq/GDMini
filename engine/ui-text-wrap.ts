import {hostFont,shape,textColumns,type FontRun,type TextStyle} from './font.js'

export type Row={
  line:number;start:number;end:number;text:string;run:FontRun
  columns:number[];source:number[]
}
export type TextRows={first:number[];rows:Row[];width:number}

function row(style:TextStyle,line:number,start:number,chars:string[],tab:number):Row{
  const source=[0],indices=[0],expanded:string[]=[]
  for(let i=0;i<chars.length;i++){
    if(chars[i]==='\t'){
      const width=tab-expanded.length%tab
      for(let j=0;j<width;j++){expanded.push(' ');source.push(i+1)}
    }else{
      expanded.push(chars[i])
      source.push(i+1)
    }
    indices.push(expanded.length)
  }
  const run=shape(style.font??hostFont,expanded.join(''),style.font_size)
  const columns=textColumns(run,expanded.length)
  return {line,start,end:start+chars.length,text:chars.join(''),run,source,
    columns:indices.length===source.length?columns:indices.map(i=>columns[i])}
}

// Retain the source column for every visual row. Wrapping never inserts line
// breaks into the editable buffer, undo entries or the native text session.
export function textRows(lines:string[][],style:TextStyle,tab:number,mode:number,available:number):TextRows{
  let width=0
  const rows:Row[]=[],first:number[]=[]
  const add=(r:Row)=>{rows.push(r);width=Math.max(width,r.run[0])}
  for(let i=0;i<lines.length;i++){
    first.push(rows.length)
    const chars=lines[i],full=row(style,i,0,chars,tab)
    if(!mode||full.run[1]<=available||chars.length<2){add(full);continue}
    let col=0
    while(col<chars.length){
      let end=col,space=col
      const edge=full.columns[col]+Math.max(1,available)
      while(end<chars.length&&full.columns[end+1]<=edge){
        if(/\s/.test(chars[end]))space=end+1
        end++
      }
      if(end<chars.length&&mode>1){
        if(space>col)end=space
        else if(mode===2){
          while(end<chars.length&&!/\s/.test(chars[end]))end++
          if(end<chars.length)end++
        }
      }
      end=Math.max(col+1,end)
      add(row(style,i,col,chars.slice(col,end),tab))
      col=end
    }
  }
  first.push(rows.length)
  return {rows,first,width}
}
export function rowAt(block:TextRows,line:number,column:number){
  let y=block.first[line]
  while(y+1<block.first[line+1]&&block.rows[y].end<=column)y++
  return y
}
export function columnAt(row:Row,x:number){
  let column=0
  while(column+1<row.columns.length&&x>=(row.columns[column]+row.columns[column+1])/2)column++
  return row.start+column
}

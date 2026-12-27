import {Vector2i} from './value.js'

type Cursor={caret:number;origin:number;selected:boolean}
type State=Cursor&{text:string;version:number}
export type LineEditRange=readonly [from:number,to:number]
type Change={before:State;after:State;edits:LineEditRange[]}
type Notify=(edits:LineEditRange[],set:boolean,moved:boolean)=>void
const clamp=(n:number,max:number)=>Math.max(0,Math.min(max,Math.trunc(n)))
const clean=(s:string)=>s.replace(/\r/g,'')
const lineCount=(s:string)=>s.split('\n').length-1
const word=(c:string|undefined)=>!!c&&/[\p{L}\p{M}\p{N}_]/u.test(c)

// Buffer indices, line starts and undo snapshots are all in Unicode code
// points. A line break occupies a single position in the flattened document.
export class TextBuffer {
  text=''
  lines:string[][]=[[]]
  starts=[0]
  length=0
  caret=0
  origin=0
  selected=false
  version=0
  saved=0
  #counter=0
  #undo:Change[]=[]
  #redo:Change[]=[]
  #depth=0
  #batch?:Change
  constructor(readonly notify:Notify){}
  get last(){return this.lines.length-1}
  get start(){return this.selected?Math.min(this.origin,this.caret):this.caret}
  get end(){return this.selected?Math.max(this.origin,this.caret):this.caret}
  get pos(){return this.point(this.caret)}
  get hasUndo(){return !!this.#undo.length}
  get hasRedo(){return !!this.#redo.length}
  #state():State{
    const {text,caret,origin,selected,version}=this
    return {text,caret,origin,selected,version}
  }
  #load(text:string){
    this.text=text
    this.lines=text.split('\n').map(line=>Array.from(line))
    let start=0
    this.starts=this.lines.map(chars=>{
      const old=start
      start+=chars.length+1
      return old
    })
    this.length=start-1
  }
  offset(line:number,column:number){
    const y=clamp(line,this.last)
    return this.starts[y]+clamp(column,this.lines[y].length)
  }
  point(offset:number){
    offset=clamp(offset,this.length)
    let lo=0,hi=this.lines.length
    while(lo+1<hi){
      const i=(lo+hi)>>1
      if(this.starts[i]<=offset)lo=i
      else hi=i
    }
    return new Vector2i(offset-this.starts[lo],lo)
  }
  slice(a:number,b:number){return Array.from(this.text).slice(a,b).join('')}
  move(at:number,anchor?:number){
    const old=this.caret
    this.caret=clamp(at,this.length)
    if(anchor!==undefined)this.origin=clamp(anchor,this.length)
    this.selected=anchor!==undefined&&this.origin!==this.caret
    this.notify([],false,old!==this.caret)
  }
  beginGroup(){this.#depth++}
  endGroup(){if(this.#depth&&!--this.#depth)this.#batch=undefined}
  forget(){
    this.#undo=[]
    this.#redo=[]
    this.#batch=undefined
    this.saved=0
  }
  #record(before:State,edits:LineEditRange[]){
    this.#redo=[]
    this.#counter+=edits.length
    this.version=this.#counter
    const after=this.#state()
    if(this.#batch){
      this.#batch.after=after
      this.#batch.edits.push(...edits)
    }else{
      const entry={before,after,edits:edits.slice()}
      if(this.#depth)this.#batch=entry
      this.#undo.push(entry)
      // Bound local memory even when the host keeps a large paste history.
      if(this.#undo.length>64)this.#undo.shift()
    }
  }
  restore(redo:boolean){
    const entry=(redo?this.#redo:this.#undo).pop()
    if(!entry)return
    this.#batch=undefined
    ;(redo?this.#undo:this.#redo).push(entry)
    const state=redo?entry.after:entry.before,old=this.pos
    this.#load(state.text)
    this.caret=state.caret
    this.origin=state.origin
    this.selected=state.selected
    this.version=state.version
    const edits=redo?entry.edits:entry.edits.slice().reverse().map(([a,b])=>[b,a] as const)
    this.notify(edits,false,!old.equals(this.pos))
  }
  set(text:string,editable:boolean){
    const before=this.#state(),last=this.last
    this.#load(clean(text))
    this.caret=this.origin=0
    this.selected=false
    const edits:LineEditRange[]=[[last,0]]
    if(editable)edits.push([0,this.last])
    if(editable)this.#record(before,edits)
    else this.forget()
    this.notify(edits,true,!!this.length||!!before.caret)
  }
  #replace(a:number,b:number,text:string,target?:Cursor,force=false,beforeStart=true,beforeEnd=false){
    const before=this.#state(),old=this.pos,start=this.point(a).y,stop=this.point(b).y
    text=clean(text)
    const length=Array.from(text).length
    const edits:LineEditRange[]=[]
    if(a!==b||force)edits.push([stop,start])
    if(length||force)edits.push([start,start+lineCount(text)])
    if(!edits.length)return
    const map=(p:number)=>{
      if(p<a)return p
      if(p>b)return p+length-(b-a)
      if(p===a&&this.selected&&!(p===this.start?beforeStart:beforeEnd))return p
      return a+length
    }
    const caret=target?.caret??map(this.caret),origin=target?.origin??map(this.origin)
    const chars=Array.from(this.text)
    this.#load(chars.slice(0,a).join('')+text+chars.slice(b).join(''))
    this.caret=clamp(caret,this.length)
    this.origin=clamp(origin,this.length)
    this.selected=(target?.selected??this.selected)&&this.caret!==this.origin
    this.#record(before,edits)
    this.notify(edits,false,!old.equals(this.pos))
  }
  input(text:string,start?:number,end?:number,backward=false){
    text=clean(text)
    const prev=Array.from(this.text),next=Array.from(text)
    const a=clamp(start??next.length,next.length),b=clamp(end??a,next.length)
    const caret=backward?a:b,origin=backward?b:a
    if(text===this.text){this.move(caret,origin);return}
    let prefix=0,suffix=0
    while(prefix<prev.length&&prev[prefix]===next[prefix])prefix++
    while(suffix<Math.min(prev.length,next.length)-prefix&&
        prev[prev.length-1-suffix]===next[next.length-1-suffix])suffix++
    this.#replace(prefix,prev.length-suffix,next.slice(prefix,next.length-suffix).join(''),
      {caret,origin,selected:caret!==origin})
  }
  insert(text:string){
    const caret=this.start+Array.from(clean(text)).length
    this.#replace(this.start,this.end,text,{caret,origin:caret,selected:false})
  }
  insertAt(line:number,column:number,text:string,beforeStart=true,beforeEnd=false){
    if(!this.lines[line]||column<0||column>this.lines[line].length)return
    const p=this.offset(line,column)
    this.#replace(p,p,text,undefined,false,beforeStart,beforeEnd)
  }
  remove(a:number,b:number){if(a<b)this.#replace(a,b,'')}
  backspace(){
    if(this.selected)this.insert('')
    else if(this.caret)this.remove(this.caret-1,this.caret)
  }
  setLine(line:number,text:string){
    if(!this.lines[line])return
    const from=this.starts[line],end=from+this.lines[line].length
    const adjust=(p:number)=>p<from?p:p>end?p+Array.from(text).length-(end-from):Math.min(p,from+Array.from(text).length)
    this.#replace(from,end,text,{caret:adjust(this.caret),origin:adjust(this.origin),selected:this.selected},true)
  }
  removeLine(line:number,down:boolean){
    const chars=this.lines[line]
    if(!chars)return
    if(!this.last){this.setLine(0,'');return}
    const start=this.starts[line],next=line<this.last
    const a=next?start:start-1,b=next?this.starts[line+1]:this.length
    const adjust=(p:number)=>{
      const {x,y}=this.point(p)
      if(y!==line)return p<start?p:p-(b-a)
      const row=next&&(down||!line)?line+1:line-1
      return this.offset(row,x)-(row===line+1?b-a:0)
    }
    this.#replace(a,b,'',{caret:adjust(this.caret),origin:adjust(this.origin),selected:this.selected})
  }
  swap(a:number,b:number){
    if(a===b||!this.lines[a]||!this.lines[b])return
    const before=this.#state(),old=this.pos,anchor=this.point(this.origin)
    const rows=this.lines.map(line=>line.join(''))
    ;[rows[a],rows[b]]=[rows[b],rows[a]]
    this.#load(rows.join('\n'))
    const dst=(p:Vector2i)=>this.offset(p.y===a?b:p.y===b?a:p.y,p.x)
    this.caret=dst(old)
    this.origin=dst(anchor)
    const edits:LineEditRange[]=[[b,b],[b,b],[a,a],[a,a]]
    this.#record(before,edits)
    this.notify(edits,false,!old.equals(this.pos))
  }
  wordRange(offset:number){
    const {x,y}=this.point(offset),line=this.lines[y]
    let left=x,right=x
    while(left>0&&word(line[left-1]))left--
    while(right<line.length&&word(line[right]))right++
    return {start:this.starts[y]+left,end:this.starts[y]+right,text:line.slice(left,right).join('')}
  }
  search(text:string,flags:number,line:number,column:number){
    const from=this.offset(line,column),sensitive=!!(flags&1),whole=!!(flags&2),reverse=!!(flags&4)
    const normalize=(c:string)=>sensitive?c:c.toLowerCase()
    const needle=Array.from(text,normalize)
    if(!needle.length||needle.includes('\n'))return new Vector2i(-1,-1)
    let first=-1,last=-1,previous=-1
    for(let row=0;row<this.lines.length;row++){
      const chars=this.lines[row]
      for(let x=0;x+needle.length<=chars.length;x++){
        if(whole&&(word(chars[x-1])||word(chars[x+needle.length])))continue
        if(!needle.every((c,i)=>c===normalize(chars[x+i])))continue
        const p=this.starts[row]+x
        if(!reverse&&p>=from)return new Vector2i(x,row)
        if(first<0)first=p
        if(p<=from)previous=p
        last=p
      }
    }
    const match=reverse?(previous>=0?previous:last):first
    return match<0?new Vector2i(-1,-1):this.point(match)
  }
}

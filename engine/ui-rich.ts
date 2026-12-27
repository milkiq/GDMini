import {Color} from './value.js'
import {color_from_string} from './color-static.js'
import type {RGBA} from './font.js'

export type RichEffect<T>=
  |{kind:'wave';env:Map<unknown,unknown>;startChar:number}
  |{kind:'custom';effect:T;env:Map<unknown,unknown>;startChar:number}
export type RichRole='normal'|'mono'|'bold'|'italics'|'bold_italics'
type Decoration=true|RGBA
type Format={
  color?:RGBA;bgcolor?:RGBA;underline?:Decoration;strike?:Decoration;role?:RichRole;size?:number;align?:number
}
export type RichSpan<T>=Format&{text:string;paragraph?:boolean;color:RGBA;effects:readonly RichEffect<T>[]}
export type RichCommand=Format|{text:string;markup:boolean}|'pop'|'pop_all'|'push_context'|'pop_context'

export function rgba(c:Color):RGBA{return [c.r,c.g,c.b,c.a]}
export function decoration(c?:Color):Decoration{return c&&c.a?rgba(c):true}
export function checkSize(size:number){
  if(!Number.isInteger(size)||size<1||size>128)throw RangeError('Rich font size must be in 1..128')
  return size
}
function readColor(raw:string,fallback:RGBA){
  return rgba(color_from_string(raw.replace(/^"|"$/g,''),new Color(...fallback)))
}
function environment(rest:string):Map<unknown,unknown>{
  const env=new Map<unknown,unknown>()
  for(const m of rest.matchAll(/([A-Za-z_][A-Za-z0-9_]*)=([^\s]*)/g)){
    const key=m[1],raw=m[2]
    if(raw===''||raw==='true'){env.set(key,true);continue}
    if(raw==='false'){env.set(key,false);continue}
    const num=Number(raw)
    env.set(key,Number.isFinite(num)?num:raw.replace(/^["']|["']$/g,''))
  }
  return env
}

// The authored property and run-time stack are distinct in RichTextLabel.
// Rebuild from immutable operations after a translation, theme or font change.
export function richSpans<T extends {bbcode:string}>(source:string,enabled:boolean,color:RGBA,
    custom:readonly T[],commands:readonly RichCommand[]){
  const effects=new Map<string,T>()
  for(const effect of custom)if(effect?.bbcode)effects.set(effect.bbcode,effect)
  const out:RichSpan<T>[]=[]
  const stack:{tag:string;span:RichSpan<T>}[]=[]
  const initial:RichSpan<T>={text:'',color,effects:[]}
  let current=initial,characters=0
  function add(text:string){
    if(!text)return
    out.push({...current,text})
    characters+=Array.from(text).length
  }
  function push(tag:string,style:Format,fx?:RichEffect<T>){
    stack.push({tag,span:current})
    current={...current,...style}
    if(fx)current.effects=[...current.effects,fx]
    // A paragraph opens a new visual line without adding a code point to
    // get_parsed_text(). Hard breaks and explicit newlines are different.
    if(style.align!==undefined)out.push({...current,paragraph:true})
  }
  function pop(){
    const top=stack.pop()
    if(top)current=top.span
    return top?.tag
  }
  function parse(text:string){
    let start=0
    for(const m of text.matchAll(/\[([^\[\]]+)\]/g)){
      add(text.slice(start,m.index))
      const token=m[1].trim()
      start=m.index!+m[0].length
      if(token.startsWith('/')){
        if(stack.length&&stack[stack.length-1].tag===token.slice(1))pop()
        else add(m[0])
        continue
      }
      const name=token.split(/[ =]/,1)[0]
      const paragraph=/^p(?: align=(left|center|right|fill))?$/.exec(token)
      const size=/^(?:font_size=|font size=)(\d{1,4})$/.exec(token)
      const line=/^([us])(?: color=(.+))?$/.exec(token)
      if(token==='lb'||token==='rb')add(token==='lb'?'[':']')
      else if(token==='br')add('\r')
      else if(token==='b')push('b',{role:current.role?.includes('italics')?'bold_italics':'bold'})
      else if(token==='i')push('i',{role:current.role?.includes('bold')?'bold_italics':'italics'})
      else if(token==='code')push('code',{role:'mono'})
      else if(size)push(name,{size:checkSize(Number(size[1]))})
      else if(paragraph||/^(?:left|right|center|fill)$/.test(token)){
        const kind=paragraph?(paragraph[1]??'left'):token
        push(name,{align:['left','center','right','fill'].indexOf(kind)})
      }else if(token.startsWith('color='))push(name,{color:readColor(token.slice(6),color)})
      else if(token.startsWith('bgcolor='))push(name,{bgcolor:readColor(token.slice(8),[0,0,0,0])})
      else if(line){
        const c=line[2]?readColor(line[2],[0,0,0,0]):undefined
        const mark=c?.[3]?c:true
        push(name,name==='u'?{underline:mark}:{strike:mark})
      }else if(name==='wave')push(name,{},{kind:'wave',startChar:characters,env:environment(token.slice(4))})
      else{
        const effect=effects.get(name)
        if(!effect)throw Error('Unsupported BBCode '+token)
        push(name,{},{kind:'custom',effect,startChar:characters,env:environment(token.slice(name.length))})
      }
    }
    add(text.slice(start))
  }
  if(enabled)parse(source)
  else add(source)
  for(const cmd of commands){
    if(cmd==='pop')pop()
    else if(cmd==='pop_all'){stack.length=0;current=initial}
    else if(cmd==='push_context')push('#context',{})
    else if(cmd==='pop_context'){while(stack.length&&pop()!=='#context'){}}
    else if('text' in cmd){if(cmd.markup)parse(cmd.text);else add(cmd.text)}
    else if(cmd.role==='bold'&&current.role==='italics'||cmd.role==='italics'&&current.role==='bold')
      push('',{role:'bold_italics'})
    else push('',cmd)
  }
  return out
}

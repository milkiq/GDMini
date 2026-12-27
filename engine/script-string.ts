// Godot string offsets count Unicode code points. Never use UTF-16 offsets
// in a return value, a maxsplit budget or a slice range.
import {safeInteger,markPacked} from './value.js'

export function stringSubstr(s:string,start:number,count=-1){
  safeInteger(start)
  safeInteger(count)
  if(start<0||count< -1)return ''
  return Array.from(s).slice(start,count===-1?undefined:start+count).join('')
}
export {stringFind} from './value.js'
export function stringCount(s:string,what:string,from=0,to=0){
  if(!what.length)return 0
  safeInteger(from);safeInteger(to)
  const letters=Array.from(s)
  const end=to>0?Math.min(to,letters.length):letters.length
  const sub=letters.slice(Math.max(0,from),end).join('')
  return sub.split(what).length-1
}
export function stringContains(s:string,what:string){return what.length>0&&s.includes(what)}
export function stringTrimPrefix(s:string,prefix:string){return prefix&&s.startsWith(prefix)?s.slice(prefix.length):s}
export function stringTrimSuffix(s:string,suffix:string){return suffix&&s.endsWith(suffix)?s.slice(0,-suffix.length):s}
export function stringLeft(s:string,count:number){
  return Array.from(s).slice(0,safeInteger(count)).join('')
}
export function stringRight(s:string,count:number){
  return count===0?'':Array.from(s).slice(-safeInteger(count)).join('')
}
export function stringInsert(s:string,position:number,value:string){
  const letters=Array.from(s)
  if(safeInteger(position)<0)return s
  letters.splice(position,0,value)
  return letters.join('')
}
export function stringExtension(s:string){
  const dot=s.lastIndexOf('.')
  return dot<0||dot<Math.max(s.lastIndexOf('/'),s.lastIndexOf('\\'))?'':s.slice(dot+1)
}
export function stringFile(s:string){
  return s.slice(Math.max(s.lastIndexOf('/'),s.lastIndexOf('\\'))+1)
}
export function stringPathJoin(base:string,file:string){
  return !base||base.endsWith('/')||file.startsWith('/')?base+file:base+'/'+file
}
export function stringSplit(s:string,separator='',allowEmpty=true,maxSplit=0){
  return markPacked(splitParts(s,separator,allowEmpty,maxSplit),34)
}
function splitParts(s:string,separator:string,allowEmpty:boolean,maxSplit:number){
  const out:string[]=[]
  safeInteger(maxSplit)
  if(!s.length)return allowEmpty?['']:[]
  if(!separator.length){
    const letters=Array.from(s)
    if(maxSplit>0&&maxSplit<letters.length)letters.splice(maxSplit,letters.length-maxSplit,letters.slice(maxSplit).join(''))
    return letters
  }
  let start=0
  while(start<=s.length){
    let end=s.indexOf(separator,start)
    if(end===-1)end=s.length
    if(allowEmpty||end>start){
      if(maxSplit>0&&out.length===maxSplit){out.push(s.slice(start));break}
      out.push(s.slice(start,end))
    }
    start=end+separator.length
  }
  return out
}
export function stringJoin(separator:string,parts:unknown){
  if(!Array.isArray(parts)||!parts.every(v=>typeof v==='string'))throw TypeError('Expected string elements')
  return parts.join(separator)
}
export function packedStringAppend(parts:string[],text:string){
  if(typeof text!=='string')throw TypeError('Expected String')
  parts.push(text)
  return true
}
export function stringUpper(s:string){
  return Array.from(s,letter=>{
    const upper=letter.toUpperCase()
    return Array.from(upper).length===1?upper:letter
  }).join('')
}
export function stringSnake(s:string){
  const letters=Array.from(s)
  const upper=(c:string)=>c!==c.toLowerCase(),lower=(c:string)=>c!==c.toUpperCase()
  const digit=(c:string)=>c>='0'&&c<='9'
  let result=''
  for(let i=0;i<letters.length;i++){
    const current=letters[i],prev=letters[i-1]??'',next=letters[i+1]??''
    if((lower(prev)&&upper(current))||
       ((upper(prev)||digit(prev))&&upper(current)&&lower(next))||
       (digit(prev)&&lower(current)&&lower(next))||((upper(prev)||lower(prev))&&digit(current)))result+='_'
    result+=/[\s_-]/.test(current)?'_':current.toLowerCase()
  }
  return result
}
// String::to_int scans every digit up to the first period. Each minus
// before the first non-zero digit toggles the sign (including in text).
export function stringToInt(s:string){
  if(typeof s!=='string')throw TypeError('String.to_int expects a String')
  let value=0,negative=false
  for(const ch of s){
    if(ch==='.')break
    if(ch>='0'&&ch<='9'){
      value=value*10+Number(ch)
      if(!Number.isSafeInteger(value))throw RangeError('String.to_int exceeds the safe integer range')
    }else if(ch==='-'&&value===0)negative=!negative
  }
  return negative&&value!==0?-value:value
}
export function stringPadDecimals(s:string,digits:number){
  safeInteger(digits)
  const dot=s.indexOf('.')
  const head=dot<0?s:s.slice(0,dot)
  if(digits<=0)return head
  const tail=dot<0?[]:Array.from(s.slice(dot+1))
  return head+'.'+tail.slice(0,digits).join('')+'0'.repeat(Math.max(0,digits-tail.length))
}

function scalar(v:unknown){
  if(v===null)return '<null>'
  if(typeof v==='string'||typeof v==='boolean'||Number.isSafeInteger(v))return String(v)
  throw TypeError('Unsupported String.format value')
}
export function stringFormat(s:string,values:unknown,template='{_}'){
  const list=Array.isArray(values)
  if(!list&&!(values instanceof Map))throw TypeError('Expected Array or Dictionary for format')
  for(const [key,value] of values.entries()){
    const placeholder=template.split('_').join(scalar(key))
    const text=scalar(value)
    if(placeholder.length===0)continue
    if(list&&!template.includes('_')){
      const at=s.indexOf(placeholder)
      if(at!==-1)s=s.slice(0,at)+text+s.slice(at+placeholder.length)
    }else s=s.split(placeholder).join(text)
  }
  return s
}

// Match 4.8 built_in_strtod: ASCII whitespace, at most 18 mantissa digits,
// an optional base-10 exponent, and the first numeric prefix only.
export function stringToFloat(s:string){
  const match=/^[ \t\n]*([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d*))?/.exec(s)!
  const digits=(match[2]+(match[3]??'')).slice(0,18)
  const m=Math.max(0,digits.length-9)
  let value=Number(digits.slice(0,m))*1e9+Number(digits.slice(m))
  if(!digits.length)return 0
  if(match[4]===undefined||/\d/.test(match[4])){
    const exponent=match[2].length-digits.length+Number(match[4]??0)
    let power=1,n=Math.min(511,Math.abs(exponent))
    for(const factor of [10,100,1e4,1e8,1e16,1e32,1e64,1e128,1e256]){
      if(n&1)power*=factor
      n>>=1
    }
    value=exponent<0?value/power:value*power
  }
  if(!Number.isFinite(value))throw RangeError('Non-finite result in String.to_float')
  return match[1]==='-'?-value:value
}

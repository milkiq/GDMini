import {safeInteger,markPacked} from './value.js'
import {stringChr} from './string-search.js'
import {stringPadDecimals,stringSplit,stringToFloat} from './script-string.js'

export function stringBasename(s:string){
  const at=s.lastIndexOf('.')
  return at<0||at<Math.max(s.lastIndexOf('/'),s.lastIndexOf('\\'))?s:s.slice(0,at)
}
export function stringAbsolute(s:string){return /^(?:[\\/])|:[\\/]/.test(s)}
export function stringRelative(s:string){return !stringAbsolute(s)}
export function stringSimplify(s:string){
  const prefix=/^(?:[a-z0-9]+:\/\/|\/\/|\\\\|[\\/]|[^/\\:]+:[\\/])/i.exec(s)?.[0]??''
  const dirs:string[]=[]
  // Engine resource paths retain leading ".." for import-time references.
  // Actual storage access performs its own strict, independent path checks.
  const absolute=stringAbsolute(s)&&prefix!=='res://'
  for(const part of s.slice(prefix.length).split(/[\\/]+/)){
    if(!part||part==='.')continue
    if(part==='..'){
      if(dirs.length&&dirs[dirs.length-1]!=='..'){dirs.pop();continue}
      if(absolute)continue
    }
    dirs.push(part)
  }
  return prefix.replace(/\\/g,'/')+dirs.join('/')
}
export function stringValidateNode(s:string){return s.replace(/[.:@/%"]/g,'_')}
export function stringValidateFile(s:string){
  return s.replace(/^[\x00-\x20]+|[\x00-\x20]+$/g,'').replace(/[:/\\?*"|%<>]/g,'_')
}
export function stringValidFile(s:string){return !!s&&s===stringValidateFile(s)}
export function stringValidAscii(s:string){return /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(s)}
export function stringValidUnicode(s:string){
  // Engines without Unicode property escapes still handle ASCII identifiers.
  try{return new RegExp('^[_\\p{XID_Start}][_\\p{XID_Continue}]*$','u').test(s)}
  catch{return stringValidAscii(s)}
}
export function stringValidInt(s:string){return /^[+-]?\d+$/.test(s)}
export function stringValidFloat(s:string){
  return /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d*)?$/.test(s)
}
export function stringValidHex(s:string,prefix=false){
  return prefix?/^[+-]?0x[0-9a-fA-F]+$/.test(s):/^[+-]?[0-9a-fA-F]+$/.test(s)
}
export function stringValidIP(s:string){
  const ipv4=(txt:string)=>{
    const fields=txt.split('.')
    return fields.length===4&&fields.every(v=>/^\d{1,3}$/.test(v)&&+v<=255)
  }
  if(!s.includes(':'))return ipv4(s)
  if(s.includes('.')){
    const last=s.lastIndexOf(':')
    if(!ipv4(s.slice(last+1)))return false
    s=s.slice(0,last+1)+'0:0'
  }
  const groups=s.split('::')
  if(groups.length>2)return false
  const fields=groups.flatMap(p=>p?p.split(':'):[])
  return (groups.length===2?fields.length<8:fields.length===8)&&fields.every(v=>/^[0-9a-fA-F]{1,4}$/.test(v))
}

const escapes:Record<string,string>={'\\':'\\', '\x07':'a','\b':'b','\f':'f','\n':'n','\r':'r','\t':'t','\v':'v',"'":"'",'"':'"'}
export function stringCEscape(s:string){return s.replace(/[\\\x07\b\f\n\r\t\v'"]/g,c=>'\\'+escapes[c])}
export function stringJSONEscape(s:string){return s.replace(/[\\\b\f\n\r\t\v"]/g,c=>'\\'+escapes[c])}
export function stringCUnescape(s:string){
  return s.replace(/\\([\\abfnrtv'"])/g,(_,c)=>Object.keys(escapes).find(k=>escapes[k]===c)!)
}
export function stringXMLEscape(s:string,quotes=false){
  s=s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
  return quotes?s.replace(/"/g,'&quot;').replace(/'/g,'&apos;'):s
}
export function stringXMLUnescape(s:string){
  const entities:Record<string,string>={amp:'&',gt:'>',lt:'<',apos:"'",quot:'"'}
  return s.replace(/&(amp|gt|lt|apos|quot|#\d+|#x[0-9a-fA-F]+);/g,(token,key:string)=>{
    if(key[0]!=='#')return entities[key]
    const point=key[1]==='x'?parseInt(key.slice(2),16):Number(key.slice(1))
    return stringChr(point)||token
  })
}

function parseInteger(s:string,base:number){
  const negative=s[0]==='-'
  if(negative||s[0]==='+')s=s.slice(1)
  if(s.slice(0,2).toLowerCase()===(base===16?'0x':'0b'))s=s.slice(2)
  if(!(base===16?/^[a-fA-F0-9]+$/:/^[01]+$/).test(s))return 0
  return safeInteger((negative?-1:1)*parseInt(s,base))||0
}
export function stringHexInt(s:string){return parseInteger(s,16)}
export function stringBinInt(s:string){return parseInteger(s,2)}
export function stringSplitFloats(s:string,separator:string,allowEmpty=true){
  const parts=stringSplit(s,separator,allowEmpty)
  return markPacked(parts.map(stringToFloat),33)
}
export function stringNum(x:number,decimals=-1){
  if(!Number.isFinite(x))return Number.isNaN(x)?'nan':x<0?'-inf':'inf'
  const abs=Math.abs(x),sign=x<0||Object.is(x,-0)?'-':''
  if(decimals<0)decimals=Math.max(0,14-(abs>10?Math.floor(Math.log10(abs)):0))
  let raw=abs.toFixed(Math.min(32,decimals))
  if(raw.includes('.'))raw=raw.replace(/0+$/,'').replace(/\.$/,'.0')
  return sign+raw
}
export function stringScientific(x:number){
  if(!Number.isFinite(x))return stringNum(x)
  if(Object.is(x,-0))return '-0'
  const abs=Math.abs(x)
  if(!abs||abs>=1e-4&&abs<1e15)return String(x)
  return x.toExponential().replace(/e([+-])(\d)$/,'e$10$2')
}
export function stringNumInt(x:number,base=10,upper=false){
  if(!Number.isInteger(base)||base<2||base>36)throw RangeError('Invalid number base')
  const txt=safeInteger(x).toString(base)
  return upper?txt.toUpperCase():txt
}
export function stringNumUInt(x:number,base=10,upper=false){
  if(x>=0)return stringNumInt(x,base,upper)
  // Negative int arguments convert to unsigned 64-bit. Divide 16-bit
  // limbs, keeping the two's-complement value exact on ES2015 hosts.
  safeInteger(x)
  if(!Number.isInteger(base)||base<2||base>36)throw RangeError('Invalid number base')
  const hi=Math.floor(x/4294967296),limbs=[hi>>>16,hi&65535,x>>>16,x&65535]
  let out=''
  while(limbs.some(n=>n!==0)){
    let r=0
    for(let i=0;i<4;i++){
      const n=65536*r+limbs[i]
      limbs[i]=Math.floor(n/base)
      r=n%base
    }
    out=r.toString(base)+out
  }
  return upper?out.toUpperCase():out
}
export function stringSize(byteCount:number){
  if(byteCount<0)throw RangeError('Negative file size')
  const units=['B','KiB','MiB','GiB','TiB','PiB','EiB']
  let index=0,n=safeInteger(byteCount)
  while(n>1024&&index<units.length-1){index++;n/=1024}
  return (index?stringPadDecimals(stringNum(n),n<100?2:n<1024?1:0):String(n))+' '+units[index]
}

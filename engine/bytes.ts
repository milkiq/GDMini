import {markPacked,safeInteger} from './value.js'

// Keep the script representation consistent with other packed arrays. Typed
// views are confined to binary I/O, so Variant indexing/copies still work on
// hosts without TextEncoder, TextDecoder, Buffer, atob or btoa.
export function packedBytes(value:ArrayLike<number>=[]){
  if(!Array.isArray(value)&&!(value instanceof Uint8Array))throw TypeError('Expected byte data')
  return markPacked(Array.from(value,v=>safeInteger(v)&255),29)
}
export function packedByteWrite(a:number[],index:number,value:number){
  if(index<0)index+=a.length
  if(!Number.isInteger(index)||index<0||index>=a.length)throw RangeError('Invalid byte index')
  a[index]=safeInteger(value)&255
}
export function byteAppend(a:number[],v:number){a.push(safeInteger(v)&255);return true}
export function byteAppendAll(a:number[],tail:number[]){
  for(let i=0,n=tail.length;i<n;i++)a.push(safeInteger(tail[i])&255)
}
export function byteInsert(a:number[],i:number,v:number){
  if(!Number.isInteger(i)||i<0||i>a.length)return 31
  a.splice(i,0,safeInteger(v)&255);return 0
}
export function byteFill(a:number[],v:number){a.fill(safeInteger(v)&255)}
export function byteResize(a:number[],size:number){
  if(!Number.isSafeInteger(size)||size<0||size>0x7fffffff)return 31
  const n=a.length
  a.length=size
  if(size>n)a.fill(0,n)
  return 0
}
export function byteHas(a:number[],v:number){return a.includes(safeInteger(v)&255)}
export function byteSlice(a:number[],begin:number,end=2147483647){return markPacked(a.slice(begin,end),29)}
export function byteReverse(a:number[]){a.reverse()}
export function byteSort(a:number[]){a.sort((x,y)=>x-y)}
export function byteFind(a:number[],v:number,from=0){return a.indexOf(safeInteger(v)&255,from)}
export function byteRfind(a:number[],v:number,from=-1){return a.lastIndexOf(safeInteger(v)&255,from)}
export function byteCount(a:number[],v:number){
  v=safeInteger(v)&255
  let n=0
  for(const x of a)if(x===v)n++
  return n
}
export function byteErase(a:number[],v:number){
  const pos=byteFind(a,v)
  if(pos<0)return false
  a.splice(pos,1);return true
}
export function byteBsearch(a:number[],v:number,before=true){
  let lo=0,hi=a.length
  v=safeInteger(v)&255
  while(lo<hi){
    const mid=(lo+hi)>>>1
    if(a[mid]<v||(!before&&a[mid]===v))lo=mid+1
    else hi=mid
  }
  return lo
}

export function utf8Bytes(text:string){
  const out:number[]=[]
  for(const ch of text){
    let p=ch.codePointAt(0)!
    if(p>=0xd800&&p<=0xdfff)p=0xfffd
    if(p<128)out.push(p)
    else if(p<2048)out.push(192|p>>6,128|p&63)
    else if(p<65536)out.push(224|p>>12,128|p>>6&63,128|p&63)
    else out.push(240|p>>18,128|p>>12&63,128|p>>6&63,128|p&63)
  }
  return markPacked(out,29)
}
export function utf8String(a:ArrayLike<number>,strict=false){
  let out='',i=a[0]===239&&a[1]===187&&a[2]===191?3:0
  while(i<a.length){
    const lead=a[i++]
    if(lead===0&&!strict)break
    if(lead<128){out+=String.fromCharCode(lead);continue}
    const n=lead<194||lead>244?0:lead<224?1:lead<240?2:3
    let cp=lead&(63>>n),ok=n!==0
    for(let j=0;j<n;j++){
      const b=a[i]
      if(i>=a.length||(b&192)!==128){ok=false;break}
      cp=(cp<<6)|(b&63);i++
    }
    if(!ok||n===2&&cp<2048||n===3&&cp<65536||cp>0x10ffff||cp>=0xd800&&cp<=0xdfff){
      if(strict)throw TypeError('Invalid UTF-8')
      cp=0xfffd
    }
    out+=String.fromCodePoint(cp)
  }
  return out
}
export function asciiBytes(s:string){
  return markPacked(Array.from(s,c=>c.charCodeAt(0)<128?c.charCodeAt(0):32),29)
}
export function asciiString(a:number[]){
  let s=''
  for(const n of a){if(!n)break;s+=String.fromCharCode(n)}
  return s
}
export function utf16Bytes(text:string){
  const out:number[]=[]
  for(let i=0;i<text.length;i++){
    const n=text.charCodeAt(i);out.push(n&255,n>>>8)
  }
  return markPacked(out,29)
}
export function utf16String(a:number[]){
  const be=a[0]===254&&a[1]===255
  let s=''
  for(let i=be||a[0]===255&&a[1]===254?2:0;i+1<a.length;i+=2){
    const n=be?a[i]<<8|a[i+1]:a[i]|a[i+1]<<8
    if(!n)break
    s+=String.fromCharCode(n)
  }
  return s
}
export function utf32Bytes(text:string){
  const out:number[]=[]
  for(const ch of text){
    const n=ch.codePointAt(0)!
    out.push(n&255,n>>8&255,n>>16,0)
  }
  return markPacked(out,29)
}
export function utf32String(a:number[]){
  let s=''
  for(let i=0;i+3<a.length;i+=4){
    const n=(a[i]|a[i+1]<<8|a[i+2]<<16|a[i+3]<<24)>>>0
    if(!n)break
    s+=String.fromCodePoint(n>0x10ffff||n>=0xd800&&n<=0xdfff?0xfffd:n)
  }
  return s
}
export function hexEncode(a:ArrayLike<number>){
  let out=''
  for(let i=0;i<a.length;i++)out+=a[i].toString(16).padStart(2,'0')
  return out
}
export function hexDecode(s:string){
  const out:number[]=[]
  if(s.length%2===0&&/^[0-9a-f]+$/i.test(s))
    for(let i=0;i<s.length;i+=2)out.push(parseInt(s.slice(i,i+2),16))
  return markPacked(out,29)
}
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
export function base64Encode(a:ArrayLike<number>){
  let out=''
  for(let i=0;i<a.length;i+=3){
    const n=(a[i]<<16)|(a[i+1]<<8)|a[i+2]
    out+=alphabet[n>>>18]+alphabet[n>>>12&63]+(i+1<a.length?alphabet[n>>>6&63]:'=')+
      (i+2<a.length?alphabet[n&63]:'=')
  }
  return out
}
// Native consumers (mesh channel decoding) can read this view directly
// without allocating an intermediate JavaScript number array per byte.
export function base64Bytes(s:string){
  s=s.replace(/[\r\n]/g,'')
  if(s.length%4!==0||!/^[A-Za-z0-9+/]*={0,2}$/.test(s))return new Uint8Array()
  const padding=s.endsWith('==')?2:s.endsWith('=')?1:0
  const out=new Uint8Array(s.length/4*3-padding)
  let bits=0,n=0,j=0
  for(let i=0;i<s.length-padding;i++){
    n=n<<6|alphabet.indexOf(s[i]);bits+=6
    if(bits>=8){bits-=8;out[j++]=n>>>bits}
  }
  return out
}
export function base64Decode(s:string){
  return markPacked(Array.from(base64Bytes(s)),29)
}
export function uriEncode(s:string){
  return encodeURIComponent(s).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase())
}
export function uriFileDecode(s:string){
  try{return decodeURIComponent(s)}catch{
    const bytes=utf8Bytes(s),out:number[]=[]
    for(let i=0;i<bytes.length;i++){
      const pair=String.fromCharCode(bytes[i+1],bytes[i+2])
      if(bytes[i]===37&&/^[0-9a-f]{2}$/i.test(pair)){out.push(parseInt(pair,16));i+=2}
      else out.push(bytes[i])
    }
    return utf8String(out)
  }
}
export function uriDecode(s:string){return uriFileDecode(s.replace(/\+/g,' '))}

// PackedByteArray always uses little-endian data. FileAccess can choose
// either byte order. Never truncate an integer outside the shared JS range.
export type BinaryFormat='u8'|'s8'|'u16'|'s16'|'u32'|'s32'|'u64'|'s64'|'half'|'float'|'double'
export const byteWidths={u8:1,s8:1,u16:2,s16:2,u32:4,s32:4,u64:8,s64:8,half:2,float:4,double:8}
export function toHalf(value:number,d=new DataView(new ArrayBuffer(4))){
  // Godot truncates the single-precision significand and flushes subnormals.
  d.setFloat32(0,value)
  const x=d.getUint32(0),e=(x>>>23)&255,sign=x>>>16&0x8000
  if(e<113)return sign
  if(e>142)return sign|0x7c00|(e===255&&(x&0x7fffff)?0x200:0)
  return sign|((e-112)<<10)|((x>>>13)&1023)
}
export function fromHalf(n:number){
  const e=n>>>10&31,m=n&1023
  return (n&0x8000?-1:1)*(e===31?m?NaN:Infinity:e?(1+m/1024)*2**(e-15):m*2**-24)
}
export function readBinary(a:ArrayLike<number>,i:number,kind:BinaryFormat,little=true){
  const size=byteWidths[kind]
  if(!Number.isSafeInteger(i)||i<0||i+size>a.length)return 0
  const data=new Uint8Array(size),view=new DataView(data.buffer)
  for(let j=0;j<size;j++)data[j]=a[i+j]
  switch(kind){
    case 's8':return view.getInt8(0)
    case 'u8':return view.getUint8(0)
    case 's16':return view.getInt16(0,little)
    case 'u16':return view.getUint16(0,little)
    case 's32':return view.getInt32(0,little)
    case 'u32':return view.getUint32(0,little)
    case 's64':case 'u64':{
      // Godot exposes both 64-bit reads as a signed Variant int.
      return safeInteger(view.getInt32(little?4:0,little)*4294967296+view.getUint32(little?0:4,little))
    }
    case 'half':return fromHalf(view.getUint16(0,little))
    case 'float':return view.getFloat32(0,little)
    case 'double':return view.getFloat64(0,little)
  }
}
export function writeBinary(a:number[]|Uint8Array,i:number,v:number,kind:BinaryFormat,little=true){
  const size=byteWidths[kind]
  if(!Number.isSafeInteger(i)||i<0||i+size>a.length)return
  const data=new Uint8Array(size),view=new DataView(data.buffer)
  switch(kind){
    case 's8':case 'u8':view.setUint8(0,safeInteger(v));break
    case 's16':case 'u16':view.setUint16(0,safeInteger(v),little);break
    case 's32':case 'u32':view.setUint32(0,safeInteger(v),little);break
    case 's64':case 'u64':{
      view.setInt32(little?4:0,Math.floor(safeInteger(v)/4294967296),little)
      view.setUint32(little?0:4,v,little)
      break
    }
    case 'half':view.setUint16(0,toHalf(v),little);break
    case 'float':view.setFloat32(0,v,little);break
    case 'double':view.setFloat64(0,v,little);break
  }
  for(let j=0;j<size;j++)a[i+j]=data[j]
}
function swap(a:number[],size:number,offset=0,count=-1){
  const max=Math.floor((a.length-offset)/size)
  if(offset<0||count>max)return
  if(count<0)count=max
  for(let i=offset;i<offset+size*count;i+=size)
    for(let j=0;j<size/2;j++){
      const k=i+size-j-1,v=a[k]
      a[k]=a[i+j];a[i+j]=v
    }
}
export function byteSwap16(a:number[],offset?:number,count?:number){swap(a,2,offset,count)}
export function byteSwap32(a:number[],offset?:number,count?:number){swap(a,4,offset,count)}
export function byteSwap64(a:number[],offset?:number,count?:number){swap(a,8,offset,count)}
function toNumbers(a:number[],kind:BinaryFormat,tag:30|31|32|33){
  const size=byteWidths[kind],out:number[]=[]
  if(a.length%size===0)for(let i=0;i<a.length;i+=size)out.push(readBinary(a,i,kind))
  return markPacked(out,tag)
}
function fromNumbers(a:number[],kind:BinaryFormat){
  const out=new Array<number>(a.length*byteWidths[kind])
  for(let i=0;i<a.length;i++)writeBinary(out,i*byteWidths[kind],a[i],kind)
  return markPacked(out,29)
}
export function bytesToInts(a:number[]){return toNumbers(a,'s32',30)}
export function bytesToLongs(a:number[]){return toNumbers(a,'s64',31)}
export function bytesToFloats(a:number[]){return toNumbers(a,'float',32)}
export function bytesToDoubles(a:number[]){return toNumbers(a,'double',33)}
export function intsToBytes(a:number[]){return fromNumbers(a,'s32')}
export function longsToBytes(a:number[]){return fromNumbers(a,'s64')}
export function floatsToBytes(a:number[]){return fromNumbers(a,'float')}
export function doublesToBytes(a:number[]){return fromNumbers(a,'double')}
export function decode_u8(a:number[],offset:number){return readBinary(a,offset,'u8')}
export function encode_u8(a:number[],offset:number,value:number){writeBinary(a,offset,value,'u8')}
export function decode_s8(a:number[],offset:number){return readBinary(a,offset,'s8')}
export function encode_s8(a:number[],offset:number,value:number){writeBinary(a,offset,value,'s8')}
export function decode_u16(a:number[],offset:number){return readBinary(a,offset,'u16')}
export function encode_u16(a:number[],offset:number,value:number){writeBinary(a,offset,value,'u16')}
export function decode_s16(a:number[],offset:number){return readBinary(a,offset,'s16')}
export function encode_s16(a:number[],offset:number,value:number){writeBinary(a,offset,value,'s16')}
export function decode_u32(a:number[],offset:number){return readBinary(a,offset,'u32')}
export function encode_u32(a:number[],offset:number,value:number){writeBinary(a,offset,value,'u32')}
export function decode_s32(a:number[],offset:number){return readBinary(a,offset,'s32')}
export function encode_s32(a:number[],offset:number,value:number){writeBinary(a,offset,value,'s32')}
export function decode_u64(a:number[],offset:number){return readBinary(a,offset,'u64')}
export function encode_u64(a:number[],offset:number,value:number){writeBinary(a,offset,value,'u64')}
export function decode_s64(a:number[],offset:number){return readBinary(a,offset,'s64')}
export function encode_s64(a:number[],offset:number,value:number){writeBinary(a,offset,value,'s64')}
export function decode_half(a:number[],offset:number){return readBinary(a,offset,'half')}
export function encode_half(a:number[],offset:number,value:number){writeBinary(a,offset,value,'half')}
export function decode_float(a:number[],offset:number){return readBinary(a,offset,'float')}
export function encode_float(a:number[],offset:number,value:number){writeBinary(a,offset,value,'float')}
export function decode_double(a:number[],offset:number){return readBinary(a,offset,'double')}
export function encode_double(a:number[],offset:number,value:number){writeBinary(a,offset,value,'double')}

import {utf8Bytes,utf8String} from './bytes.js'
import {inflateStream,maxEncodedBytes,maxPlainBytes} from './compression.js'
import {validSaveName} from './files.js'

export const maxZipEntries=1024,maxZipExpanded=16*1024*1024
const localHeader=0x04034b50,centralHeader=0x02014b50,endHeader=0x06054b50
export type ZipEntry={
  name:string,flags:number,method:number,crc:number,size:number,bytes:Uint8Array,
  modified:number,attributes:number
}

let crcTable:Uint32Array|undefined
export function zipCRC(data:Uint8Array){
  if(!crcTable){
    crcTable=new Uint32Array(256)
    for(let i=0;i<256;i++){
      let c=i
      for(let j=0;j<8;j++)c=(c>>>1)^(c&1?0xedb88320:0)
      crcTable[i]=c
    }
  }
  let crc=-1
  for(const byte of data)crc=crcTable[(crc^byte)&255]^(crc>>>8)
  return (~crc)>>>0
}
export function zipName(path:string){
  if(typeof path!=='string'||path.length>512||path[0]==='\ufeff')return false
  // Avoid aliasing invalid UTF-16 names to another entry when writing UTF-8.
  for(const ch of path){
    const cp=ch.codePointAt(0)!
    if(cp>=0xd800&&cp<=0xdfff)return false
  }
  return validSaveName(path.endsWith('/')?path.slice(0,-1):path)
}

// Accept ordinary ZIP32 entries and data descriptors. Validate the local
// and central records against one another before returning any file names.
// Keep views into the input so open() never expands the entire archive.
export function parseZip(data:Uint8Array){
  if(data.length<22||data.length>maxEncodedBytes)return null
  const view=new DataView(data.buffer,data.byteOffset,data.length)
  const u16=(i:number)=>view.getUint16(i,true),u32=(i:number)=>view.getUint32(i,true)
  function extra(start:number,end:number){
    while(start<end){
      if(start+4>end)return false
      const id=u16(start)
      // ZIP64, alternate Unicode path and AES fields require extra semantics.
      if(id===1||id===0x7075||id===0x9901)return false
      start+=4+u16(start+2)
    }
    return start===end
  }
  let end=data.length-22
  const first=Math.max(0,end-65535)
  while(end>=first&&(u32(end)!==endHeader||end+22+u16(end+20)!==data.length))end--
  if(end<first||u32(end+4)!==0)return null
  const count=u16(end+10),central=u32(end+16)
  if(count!==u16(end+8)||count>maxZipEntries||central+u32(end+12)!==end)return null
  const entries=new Map<string,ZipEntry>(),ranges:[number,number][]=[]
  let cursor=central,total=0
  for(let i=0;i<count;i++){
    if(cursor+46>end||u32(cursor)!==centralHeader||u16(cursor+34)!==0)return null
    const flags=u16(cursor+8),method=u16(cursor+10),crc=u32(cursor+16)
    const compressed=u32(cursor+20),size=u32(cursor+24),nameSize=u16(cursor+28)
    const nameStart=cursor+46,nameEnd=nameStart+nameSize,fieldsEnd=nameEnd+u16(cursor+30)
    const next=fieldsEnd+u16(cursor+32),local=u32(cursor+42)
    total+=size
    if(next>end||nameSize>1536||!nameSize||!extra(nameEnd,fieldsEnd)||
       flags&~0x80e||method!==0&&method!==8||method===0&&(size!==compressed||flags&6)||
       size>maxPlainBytes||total>maxZipExpanded||compressed>maxEncodedBytes)return null
    if(data[nameStart]===239&&data[nameStart+1]===187&&data[nameStart+2]===191)return null
    let name:string
    try{name=utf8String(data.subarray(nameStart,nameEnd),true)}catch{return null}
    if(!zipName(name)||entries.has(name))return null
    const attributes=u32(cursor+38),kind=attributes>>>28,dir=name.endsWith('/')
    // Appending re-emits Unix attributes. Also reject special file types
    // if the input has a different or misleading "version made by" host.
    if(dir&&size||!dir&&(attributes&16)||kind!==0&&kind!==(dir?4:8))return null

    if(local+30>central||u32(local)!==localHeader||u16(local+4)!==u16(cursor+6)||u16(local+6)!==flags||
       u16(local+8)!==method||u16(local+26)!==nameSize)return null
    const localName=local+30,start=localName+nameSize+u16(local+28)
    let finish=start+compressed
    if(finish>central||!extra(localName+nameSize,start))return null
    for(let j=0;j<nameSize;j++)if(data[localName+j]!==data[nameStart+j])return null
    const matches=(offset:number)=>u32(offset)===crc&&u32(offset+4)===compressed&&u32(offset+8)===size
    if(flags&8){
      if(!matches(local+14)&&(u32(local+14)||u32(local+18)||u32(local+22)))return null
      if(finish+12>central)return null
      if(!matches(finish)){
        if(finish+16>central||u32(finish)!==0x08074b50||!matches(finish+4))return null
        finish+=4
      }
      finish+=12
    }else if(!matches(local+14))return null
    ranges.push([local,finish])
    entries.set(name,{name,flags,method,crc,size,bytes:data.subarray(start,start+compressed),
      modified:u32(cursor+12),attributes})
    cursor=next
  }
  if(cursor!==end)return null
  // No executable prefix, hidden records, gaps, or overlapping entries.
  let offset=0
  for(const [start,finish] of ranges.sort((a,b)=>a[0]-b[0])){
    if(start!==offset)return null
    offset=finish
  }
  return offset===central?entries:null
}

export function readEntry(entry:ZipEntry){
  const data=entry.method===0?entry.bytes:inflateStream(entry.bytes,-15,entry.size)
  if(!data||data.length!==entry.size||zipCRC(data)!==entry.crc)return null
  return data
}

export function writeZip(entries:Map<string,ZipEntry>){
  const rows=[...entries.values()].map(file=>({file,name:utf8Bytes(file.name)}))
  let central=0,dirSize=0
  for(const {file,name} of rows){
    central+=30+name.length+file.bytes.length
    dirSize+=46+name.length
  }
  const end=central+dirSize
  if(end+22>maxEncodedBytes)return null
  const out=new Uint8Array(end+22),view=new DataView(out.buffer)
  const u16=(i:number,v:number)=>view.setUint16(i,v,true),u32=(i:number,v:number)=>view.setUint32(i,v,true)
  let local=0,cursor=central
  for(const {file,name} of rows){
    u32(local,localHeader)
    u32(cursor,centralHeader)
    u16(cursor+4,0x314)
    for(const base of [local+4,cursor+6]){
      u16(base,20)
      u16(base+2,(file.flags&6)|0x800)
      u16(base+4,file.method)
      u32(base+6,file.modified)
      u32(base+10,file.crc)
      u32(base+14,file.bytes.length)
      u32(base+18,file.size)
      u16(base+22,name.length)
    }
    u32(cursor+38,file.attributes)
    u32(cursor+42,local)
    out.set(name,local+30)
    out.set(file.bytes,local+30+name.length)
    out.set(name,cursor+46)
    local+=30+name.length+file.bytes.length
    cursor+=46+name.length
  }
  u32(end,endHeader)
  u16(end+8,rows.length)
  u16(end+10,rows.length)
  u32(end+12,dirSize)
  u32(end+16,central)
  return out
}

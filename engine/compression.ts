import {ZStream,zlibInflateInit2,zlibInflate,zlibInflateEnd,
        zlibDeflateInit2,zlibDeflate,zlibDeflateEnd} from 'pako'
import {fastCompress,fastDecompress} from './fastlz.js'
import {markPacked} from './value.js'

// Script arrays use one JS number per byte. The limit is independent of
// sizes advertised by gzip, ZIP, the file header or the calling script.
export const maxPlainBytes=8*1024*1024
export const maxEncodedBytes=9*1024*1024
export function byteView(data:number[],limit:number){
  if(!Array.isArray(data)||data.length>limit)return null
  const bytes=new Uint8Array(data.length)
  for(let i=0;i<bytes.length;i++){
    const value=data[i]
    if(!Number.isInteger(value)||value<0||value>255)return null
    bytes[i]=value
  }
  return bytes
}
export function scriptBytes(data:Uint8Array|null){
  const out=new Array<number>(data?.length??0)
  if(data)for(let i=0;i<data.length;i++)out[i]=data[i]
  return markPacked(out,29)
}

// Explicit window bits force the requested wrapper. ZIP entries use raw
// DEFLATE (-15), Godot DEFLATE uses zlib (15), GZIP uses RFC 1952 (31).
type WindowBits=-15|15|31
export function deflateStream(src:Uint8Array,bits:WindowBits,level=-1){
  if(src.length>maxPlainBytes)return null
  const stream=new ZStream()
  if(zlibDeflateInit2(stream,level,8,bits,8,0,true)!==0)return null
  try{
    stream.input=src
    stream.avail_in=src.length
    // Bound for a 32 KiB window and memLevel 8, including the gzip wrapper.
    const n=src.length
    stream.output=new Uint8Array(n+(n>>>12)+(n>>>14)+(n>>>25)+32)
    stream.avail_out=stream.output.length
    if(zlibDeflate(stream,4)!==1||stream.avail_in)return null
    return stream.output.subarray(0,stream.next_out)
  }finally{zlibDeflateEnd(stream)}
}
export function inflateStream(src:Uint8Array,bits:WindowBits,limit:number){
  if(!src.length||src.length>maxEncodedBytes||!Number.isSafeInteger(limit)||limit<0||limit>maxPlainBytes)return null
  const stream=new ZStream()
  if(zlibInflateInit2(stream,bits)!==0)return null
  try{
    stream.input=src
    stream.avail_in=src.length
    stream.output=new Uint8Array(Math.min(16384,limit))
    for(;;){
      stream.avail_out=stream.output.length-stream.next_out
      const status=zlibInflate(stream,0)
      // Check the complete stream, including Adler-32 or gzip CRC and size.
      // No implicit second member, trailing data or partial successful result.
      if(status===1)return stream.avail_in===0?stream.output.subarray(0,stream.next_out):null
      if(status!==0||stream.avail_out!==0||stream.next_out>=limit)return null
      const larger=new Uint8Array(Math.min(limit,stream.output.length*2))
      larger.set(stream.output)
      stream.output=larger
    }
  }finally{zlibInflateEnd(stream)}
}

export function compressBlock(data:Uint8Array,mode:number){
  if(mode===0)return fastCompress(data)
  return mode===1||mode===3?deflateStream(data,mode===1?15:31):null
}
export function decompressBlock(data:Uint8Array,size:number,mode:number){
  if(mode===0)return fastDecompress(data,size)
  return mode===1||mode===3?inflateStream(data,mode===1?15:31,size):null
}
export function byteCompress(data:number[],mode=0){
  const src=byteView(data,maxPlainBytes)
  return scriptBytes(src?.length?compressBlock(src,mode):null)
}
export function byteDecompress(data:number[],size:number,mode=0){
  if(!Number.isSafeInteger(size)||size<=0||size>maxPlainBytes)return scriptBytes(null)
  const src=byteView(data,maxEncodedBytes)
  return scriptBytes(src?.length?decompressBlock(src,size,mode):null)
}
export function byteDecompressDynamic(data:number[],maximum:number,mode=0){
  if(!Number.isSafeInteger(maximum)||maximum===0||mode!==1&&mode!==3)return scriptBytes(null)
  const limit=maximum<0?maxPlainBytes:Math.min(maximum,maxPlainBytes)
  const src=byteView(data,maxEncodedBytes)
  return scriptBytes(src?inflateStream(src,mode===1?15:31,limit):null)
}

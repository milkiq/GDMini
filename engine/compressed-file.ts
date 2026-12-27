import {compressBlock,decompressBlock,maxEncodedBytes,maxPlainBytes} from './compression.js'

// FileAccessCompressed uses a little-endian GCPF block table and a final
// block even when the size is an exact multiple of the block size.
const magic=0x46504347,blockSize=4096
export function saveCompressed(data:Uint8Array,mode:number){
  if(data.length>maxPlainBytes)return null
  const count=Math.floor(data.length/blockSize)+1
  const blocks:Uint8Array[]=[]
  let size=20+4*count
  for(let i=0;i<count;i++){
    const block=compressBlock(data.subarray(i*blockSize,(i+1)*blockSize),mode)
    if(!block||size+block.length>maxEncodedBytes)return null
    blocks.push(block)
    size+=block.length
  }
  const out=new Uint8Array(size),table=new DataView(out.buffer)
  table.setUint32(0,magic,true)
  table.setUint32(4,mode,true)
  table.setUint32(8,blockSize,true)
  table.setUint32(12,data.length,true)
  let cursor=16+4*count
  for(let i=0;i<count;i++){
    table.setUint32(16+i*4,blocks[i].length,true)
    out.set(blocks[i],cursor)
    cursor+=blocks[i].length
  }
  table.setUint32(cursor,magic,true)
  return out
}

export function loadCompressed(src:Uint8Array){
  const table=new DataView(src.buffer,src.byteOffset,src.length)
  if(src.length<4||table.getUint32(0,true)!==magic)return 15 // ERR_FILE_UNRECOGNIZED
  if(src.length<24||src.length>maxEncodedBytes||table.getUint32(src.length-4,true)!==magic)return 16
  const mode=table.getUint32(4,true),block=table.getUint32(8,true),size=table.getUint32(12,true)
  if(mode!==0&&mode!==1&&mode!==3)return 2 // ERR_UNAVAILABLE
  if(block!==blockSize||size>maxPlainBytes)return 16
  const count=Math.floor(size/block)+1
  let cursor=16+4*count
  if(cursor>src.length-4)return 16
  const out=new Uint8Array(size)
  for(let i=0;i<count;i++){
    const end=cursor+table.getUint32(16+i*4,true)
    if(end<=cursor||end>src.length-4)return 16
    const expected=Math.min(block,size-i*block)
    // Godot zero-pads short FastLZ blocks. Here the exact size is in
    // the header, so nonzero bytes beyond that size signal corruption.
    const stored=mode===0?Math.max(16,expected):expected
    const decoded=decompressBlock(src.subarray(cursor,end),stored,mode)
    if(!decoded||decoded.length!==stored)return 16
    for(let j=expected;j<stored;j++)if(decoded[j]!==0)return 16
    out.set(decoded.subarray(0,expected),i*block)
    cursor=end
  }
  return cursor===src.length-4?out:16 // ERR_FILE_CORRUPT
}

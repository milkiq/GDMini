// FastLZ wire format, levels 1 and 2. Godot pads small blocks to 16 bytes
// before compression. See build/FastLZ-MIT.txt for the reference codec.
export function fastCompress(input:Uint8Array){
  const src=input.length<16?new Uint8Array(16):input
  if(src!==input)src.set(input)
  const n=src.length,long=n>=65536
  const out=new Uint8Array(n+Math.ceil(n/32)+1),last=new Uint32Array(8192)
  let pos=0,written=0,start=0
  function literals(){
    while(start<pos){
      const end=Math.min(start+32,pos)
      out[written++]=end-start-1
      out.set(src.subarray(start,end),written)
      written+=end-start
      start=end
    }
  }
  // Greedy matches with a single recent candidate per three-byte prefix.
  // Leave a literal tail, including after a level 2 extended distance.
  while(pos+6<=n){
    const key=src[pos]|src[pos+1]<<8|src[pos+2]<<16
    const slot=Math.imul(key,0x9e3779b1)>>>19
    const ref=last[slot]-1,distance=pos-ref
    last[slot]=pos+1
    if(ref<0||distance>(long?73725:8191)){pos++;continue}
    const far=distance>=8192
    const max=long?n-pos-3:Math.min(264,n-pos-3)
    let size=0
    while(size<max&&src[ref+size]===src[pos+size])size++
    if(size<(far?5:3)){pos++;continue}
    literals()
    const offset=far?8191:distance-1
    out[written++]=Math.min(7,size-2)<<5|offset>>8
    if(size>=9){
      let extra=size-9
      if(long)while(extra>=255){out[written++]=255;extra-=255}
      out[written++]=extra
    }
    out[written++]=offset
    if(far){
      out[written++]=(distance-8192)>>8
      out[written++]=distance-8192
    }
    pos+=size
    start=pos
  }
  pos=n
  literals()
  if(long)out[0]|=32
  return out.subarray(0,written)
}

export function fastDecompress(src:Uint8Array,limit:number){
  if(!src.length||src[0]>=64)return null
  const long=src[0]>=32,capacity=Math.max(16,limit)
  let out=new Uint8Array(Math.min(capacity,16384))
  let pos=0,written=0
  function reserve(n:number){
    if(written+n>capacity)return false
    if(written+n>out.length){
      const larger=new Uint8Array(Math.min(capacity,Math.max(written+n,out.length*2)))
      larger.set(out)
      out=larger
    }
    return true
  }
  while(pos<src.length){
    const token=pos===0?src[pos++]&31:src[pos++]
    if(token<32){
      const count=token+1
      if(pos+count>src.length||!reserve(count))return null
      out.set(src.subarray(pos,pos+count),written)
      written+=count
      pos+=count
      continue
    }
    let count=(token>>5)+2
    if(count===9){
      let extra:number
      do{
        if(pos===src.length)return null
        extra=src[pos++]
        count+=extra
        if(count>capacity-written)return null
      }while(long&&extra===255)
    }
    if(pos===src.length)return null
    let distance=((token&31)<<8|src[pos++])+1
    if(long&&distance===8192){
      if(pos+2>src.length)return null
      distance+=(src[pos++]<<8)|src[pos++]
    }
    if(distance>written||!reserve(count))return null
    // Matches may overlap and must see bytes just written.
    for(let i=0;i<count;i++,written++)out[written]=out[written-distance]
  }
  if(written<16)return null
  return out.subarray(0,Math.min(written,limit))
}

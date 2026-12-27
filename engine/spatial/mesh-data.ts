import {base64Bytes} from '../bytes.js'

// Compact mesh channels are prefixed with their scalar type. Read explicitly
// as little-endian so the transfer format is independent of the build machine.
export function meshChannel(encoded:string,path:string){
  const kind=encoded[0],bytes=base64Bytes(encoded.slice(1)),width=kind==='H'?2:4
  if(!bytes.length||bytes.length%width||!['H','I','f'].includes(kind))
    throw TypeError('Invalid mesh channel '+path)
  const data=new DataView(bytes.buffer),values:number[]=Array(bytes.length/width)
  for(let i=0;i<values.length;i++){
    const n=kind==='H'?data.getUint16(2*i,true):
      kind==='I'?data.getUint32(4*i,true):data.getFloat32(4*i,true)
    if(!Number.isFinite(n))throw TypeError('Invalid mesh channel '+path)
    values[i]=n
  }
  return values
}

export function unpackSurface(surface:Record<string,unknown>,path:string){
  for(const key of ['0','1','2','3','4','5','10','11','12','morph0','morph1','morph2']){
    const value=surface[key]
    if(typeof value==='string')surface[key]=meshChannel(value,path)
  }
}

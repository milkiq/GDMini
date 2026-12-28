import {byteWidths,packedBytes,readBinary,writeBinary} from './bytes.js'
import {GDObject} from './object.js'
import {packedType} from './value.js'
import {checkDataElements,vectorInfo} from './variant-text.js'
import {readPacket,var_to_bytes,type DictionaryFactory} from './variant-binary.js'
import {typeNames} from './collection-tags.js'

// SceneMultiplayer compresses only top-level booleans and signed integers.
// Other arguments use ordinary, individually aligned Godot binary Variants.
const widths=['s8','s16','s32','s64'] as const
export const maxCommand=1024*1024
export function put32(a:number[],n:number){a.push(n&255,n>>>8&255,n>>>16&255,n>>>24)}
export function get32(a:Uint8Array,i:number){return (a[i]|a[i+1]<<8|a[i+2]<<16|a[i+3]<<24)>>>0}
export function appendBytes(target:number[],src:ArrayLike<number>){
  for(let i=0;i<src.length;i++)target.push(src[i])
  return target
}
function invalid():never{throw TypeError('Unsupported multiplayer value')}
function dataOnly(values:unknown[]){
  let budget=maxCommand
  const parents=new Set<object>()
  function visit(v:unknown,depth:number){
    if(depth>64||(budget-=depth?4:1)<0)invalid()
    if(v===null||typeof v==='boolean')return
    if(typeof v==='number'){if(!Number.isFinite(v))invalid();return}
    if(typeof v==='string'){if((budget-=v.length)<0)invalid();return}
    if(!v||typeof v!=='object'||v instanceof GDObject||parents.has(v))invalid()
    const vector=vectorInfo(v)
    if(vector){
      if((budget-=(vector[1].length-1)*4)<0||!vector[1].every(Number.isFinite))invalid()
      return
    }
    parents.add(v)
    if(Array.isArray(v)){
      if(v.length>budget)invalid()
      if(packedType(v)===29){
        budget-=v.length
        for(const x of v)if(!Number.isInteger(x)||x<0||x>255)invalid()
      }else for(const x of v)visit(x,depth+1)
    }else{
      const map=v instanceof Map?v:(v as {entries?:unknown}).entries
      if(!(map instanceof Map)||map.size>budget/2)invalid()
      for(const [k,x] of map){visit(k,depth+1);visit(x,depth+1)}
    }
    parents.delete(v)
  }
  for(const v of values)visit(v,0)
}
function validate(values:unknown[],types:readonly string[]){
  dataOnly(values)
  for(let i=0;i<values.length;i++){
    const type=types[i],elements=typeNames(type)
    checkDataElements([values[i]],[type.split('[')[0]])
    if(elements.length)checkDataElements(values[i],elements)
  }
}
export function encodeValues(values:unknown[],types:readonly string[],rpc=false){
  try{
    validate(values,types)
    if(rpc&&!values.length)return {raw:true,bytes:[] as number[]}
    const first=values[0]
    // Empty byte arrays need a full Variant to distinguish them from zero arguments.
    if(rpc&&values.length===1&&Array.isArray(first)&&packedType(first)===29&&first.length)
      return {raw:true,bytes:first.slice() as number[]}
    const out:number[]=rpc?[values.length]:[]
    for(let i=0;i<values.length;i++){
      const v=values[i]
      if(typeof v==='boolean')out.push(v?129:1)
      else if(typeof v==='number'&&types[i]!=='float'&&Number.isInteger(v)){
        const width=v>=-128&&v<128?0:v>=-32768&&v<32768?1:v>=-2147483648&&v<2147483648?2:3
        out.push(2|(width<<6))
        const offset=out.length
        out.length+=1<<width
        writeBinary(out,offset,v,widths[width])
      }else appendBytes(out,var_to_bytes(v,types[i]))
      if(out.length>maxCommand)return
    }
    return {raw:false,bytes:out}
  }catch{return}
}

// Never invoke a handler on a truncated, untyped, object-bearing or trailing
// payload. In particular a malformed Variant must not become a legitimate null.
export function decodeValues(bytes:Uint8Array,types:readonly string[],wrap?:DictionaryFactory,
                             rpc?:{raw:boolean,minimum:number}){
  try{
    if(bytes.length>maxCommand)return
    const count=rpc?(rpc.raw?Number(bytes.length>0):bytes[0]):types.length
    if(count===undefined||count<(rpc?.minimum??types.length)||count>types.length)return
    const values:unknown[]=[]
    if(rpc?.raw){
      if(count)values.push(packedBytes(bytes))
    }else{
      let pos=rpc?1:0
      for(let i=0;i<count;i++){
        if(pos>=bytes.length)return
        const header=bytes[pos]
        if(header===1||header===129){values.push(header===129);pos++}
        else if((header&63)===2){
          const kind=widths[header>>>6]
          if(++pos+byteWidths[kind]>bytes.length)return
          values.push(readBinary(bytes,pos,kind))
          pos+=byteWidths[kind]
        }else{
          const item=readPacket(bytes,pos,wrap)
          if(!item)return
          values.push(item.value)
          pos+=item.size
        }
      }
      if(pos!==bytes.length)return
    }
    validate(values,types)
    return values
  }catch{return}
}

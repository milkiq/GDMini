import {byteWidths,readBinary,writeBinary,utf8Bytes,utf8String,type BinaryFormat} from './bytes.js'
import {collectionTag,typeNames,variantNames} from './collection-tags.js'
import {markPacked,packedType,safeInteger} from './value.js'
import {dataValue,vectorInfo} from './variant-text.js'
import {entries,fieldType,maxSaveBytes,maxNodes,maxValues,requireSave,
        type Definition,type Graph,type Schema,type Stored,type Wrap} from './resource-graph.js'

// Godot 4.8 ResourceFormatBinary v6. RSRC has its own Variant tags, string
// table and object indices. It is not the FileAccess.store_var wire format.
const magic=0x43525352
const tags=[1,2,3,4,5,10,45,11,46,12,47,18,50,51,13,14,15,16,17,52,20,44,22,0,24,0,0,26,30,
            31,32,48,33,49,34,37,35,36,53]
const widths=[0,0,0,0,0,2,2,4,4,3,3,6,4,4,4,4,6,9,12,16,4]
const packedFormats:BinaryFormat[]=['u8','s32','s64','float','double']
const packedVectors=[5,9,20,12]
function scalar(index:number){return variantNames[index].endsWith('i')?'s32':'float'}

export function writeResourceBinary(graph:Graph,schema:Schema){
  let data=new Uint8Array(512),pos=0
  function reserve(n:number){
    requireSave(n>=0&&pos+n<=maxSaveBytes)
    if(pos+n>data.length){
      const larger=new Uint8Array(Math.max(pos+n,Math.min(maxSaveBytes,data.length*2)))
      larger.set(data)
      data=larger
    }
    pos+=n
    return pos-n
  }
  function num(n:number,format:BinaryFormat='u32'){
    const start=reserve(byteWidths[format])
    writeBinary(data,start,n,format)
  }
  function text(value:string,inline=false){
    const bytes=utf8Bytes(value)
    num(bytes.length+1+(inline?0x80000000:0))
    const start=reserve(bytes.length+1)
    data.set(bytes,start)
  }
  const names=new Map<string,number>([['script',0]])
  const indices=new Map<Stored,number>()
  graph.nodes.forEach((node,i)=>{
    indices.set(node,i)
    for(const key of node.fields.keys())if(!names.has(key))names.set(key,names.size)
  })
  function vector(v:unknown,expected?:number){
    const info=vectorInfo(v)
    requireSave(info)
    const index=variantNames.indexOf(info[0])
    requireSave(widths[index]===info[1].length)
    if(expected===undefined)num(tags[index])
    else requireSave(index===expected)
    for(const n of info[1])num(n,scalar(index))
  }
  function write(v:unknown,type=''){
    if(v==null){num(1);return}
    if(type.startsWith('script:')){
      const index=indices.get(v as Stored)
      requireSave(index!==undefined)
      num(24);num(2);num(index)
      return
    }
    if(typeof v==='boolean'){num(2);num(Number(v));return}
    if(typeof v==='number'){
      if(type!=='float'&&Number.isInteger(v)){
        const large=v< -2147483648||v>2147483647
        num(large?40:3);num(safeInteger(v),large?'s64':'s32')
      }else{
        const precise=Math.fround(v)!==v
        num(precise?41:4);num(v,precise?'double':'float')
      }
      return
    }
    if(typeof v==='string'){
      if(type==='NodePath'){
        const [path,...sub]=v.split(':'),parts=path.split('/').filter(Boolean)
        requireSave(parts.length<65536&&sub.length<32768)
        num(22);num(parts.length,'u16');num(sub.length+(path.startsWith('/')?32768:0),'u16')
        for(const s of [...parts,...sub])text(s,true)
      }else{num(type==='StringName'?44:5);text(v)}
      return
    }
    requireSave(typeof v==='object')
    if(vectorInfo(v)){vector(v);return}
    const types=typeNames(collectionTag(v)??type)
    if(Array.isArray(v)){
      const index=packedType(v)
      num(tags[index]);num(v.length)
      if(index===28)for(const item of v)write(item,types[0])
      else if(index===29){
        const start=reserve(v.length+(4-v.length%4)%4)
        data.set(v,start)
      }else if(index===34)for(const item of v)text(item)
      else if(index<34)for(const item of v)num(item,packedFormats[index-29])
      else for(const item of v)vector(item,packedVectors[index-35])
    }else{
      const map=entries(v)
      num(26);num(map.size)
      for(const [k,item] of map){write(k,types[0]);write(item,types[1])}
    }
  }

  const name=schema.root.script.get_global_name()
  num(magic);num(0);num(0);num(4);num(8);num(6)
  text('Resource');num(0,'u64')
  num(name?11:3);num(-1,'s64')
  if(name)text(name)
  reserve(11*4)
  num(names.size)
  for(const key of names.keys())text(key)
  num(graph.scripts.length)
  for(const def of graph.scripts){text('Script');text(def.path);num(-1,'s64')}
  num(graph.nodes.length)
  const offsets=graph.nodes.map(node=>{text('local://'+node.id);return reserve(8)})
  graph.nodes.forEach((node,i)=>{
    writeBinary(data,offsets[i],pos,'u64')
    text('Resource');num(node.fields.size+1)
    num(0);num(24);num(3);num(graph.scripts.indexOf(node.type))
    for(const [key,v] of node.fields){num(names.get(key)!);write(v,fieldType(node.type,key))}
  })
  num(magic)
  return data.subarray(0,pos)
}

export function readResourceBinary(data:Uint8Array,schema:Schema,rootPath:(key:string)=>boolean,wrap:Wrap=m=>m):Graph{
  let pos=0,remaining=maxValues
  function take(n:number){
    requireSave(n>=0&&n<=data.length-pos)
    pos+=n
    return pos-n
  }
  function num(format:BinaryFormat='u32'){return readBinary(data,take(byteWidths[format]),format)}
  function count(stride:number,max=maxValues){
    const n=num()
    requireSave(n<=max&&n*stride<=data.length-pos)
    return n
  }
  function text(size=num()){
    const start=take(size)
    requireSave(size>0&&data[pos-1]===0)
    const result=utf8String(data.subarray(start,pos-1),true)
    requireSave(!result.includes('\0'))
    return result
  }
  requireSave(num()===magic&&num()===0&&num()===0&&num()===4&&num()===8&&num()===6&&
    text()==='Resource'&&num('u64')===0)
  const flags=num()
  requireSave(flags===3||flags===11)
  take(8) // UIDs are metadata. They never participate in script resolution.
  if(flags&8)requireSave(text()===schema.root.script.get_global_name())
  for(let i=0;i<11;i++)requireSave(num()===0)
  const names=Array.from({length:count(5)},()=>text())
  function name(){
    const id=num()
    if(id>=0x80000000)return text(id-0x80000000)
    requireSave(id<names.length)
    return names[id]
  }
  const scripts:Definition[]=[],nodes:Stored[]=[]
  const external=count(18,schema.types.size)
  for(let i=0;i<external;i++){
    requireSave(text()==='Script')
    const script=schema.types.get(text())
    requireSave(script&&!scripts.includes(script))
    scripts.push(script)
    take(8)
  }
  const ids=new Set<string>()
  const total=count(14,maxNodes)
  const table=Array.from({length:total},(_,i)=>{
    const path=text(),offset=num('u64')
    // A resaved root (also FLAG_CHANGE_PATH) can retain its original name.
    // Only accept a slot of this type and never follow that metadata as a link.
    if(i===total-1&&rootPath(path))return {id:'',offset}
    requireSave(/^local:\/\/[a-zA-Z0-9_]{1,96}$/.test(path)&&!ids.has(path))
    ids.add(path)
    return {id:path.slice(8),offset}
  })
  function vector(index:number){
    return dataValue(variantNames[index],Array.from({length:widths[index]},()=>num(scalar(index))))
  }
  function read(type='',depth=0):unknown{
    requireSave(depth<=64&&--remaining>=0)
    const tag=num(),index=tag===40?2:tag===41?3:tags.indexOf(tag)
    requireSave(tag&&index>=0)
    if(type.startsWith('script:')){
      if(tag===1)return null
      requireSave(tag===24&&num()===2)
      const ref=nodes[num()]
      requireSave(ref)
      return ref
    }
    if(type&&type!=='Variant')requireSave(variantNames[index]===type.split('[')[0])
    switch(tag){
      case 1:return null
      case 2:{const b=num();requireSave(b<=1);return !!b}
      case 3:return num('s32')
      case 40:return num('s64')
      case 4:return num('float')
      case 41:return num('double')
      case 5:case 44:return text()
      case 22:{
        const n=num('u16'),sub=num('u16')
        requireSave(n+(sub&32767)<=Math.floor((data.length-pos)/4))
        const path=Array.from({length:n},name).join('/')
        return (sub&32768?'/':'')+[path,...Array.from({length:sub&32767},name)].join(':')
      }
      case 26:case 30:{
        const types=typeNames(type)
        if(tag===30)return Array.from({length:count(4,remaining)},()=>read(types[0],depth+1))
        const size=count(8,Math.floor(remaining/2)),map=new Map()
        for(let i=0;i<size;i++){
          const key=read(types[0],depth+1)
          requireSave(!map.has(key))
          map.set(key,read(types[1],depth+1))
        }
        return wrap(map)
      }
      case 31:{
        const n=count(1,maxSaveBytes),start=take(n)
        for(let i=0;i<(4-n%4)%4;i++)requireSave(num('u8')===0)
        return markPacked(Array.from(data.subarray(start,start+n)),29)
      }
    }
    if(widths[index])return vector(index)
    requireSave(index>=30&&index<=38)
    const format=packedFormats[index-29],element=packedVectors[index-35]
    const stride=index===34?5:format?byteWidths[format]:4*widths[element]
    const size=count(stride,remaining)
    remaining-=size
    return markPacked(Array.from({length:size},()=>index===34?text():format?num(format):vector(element)),
                      index as Parameters<typeof markPacked>[1])
  }
  for(const {id,offset} of table){
    requireSave(pos===offset&&text()==='Resource')
    const fields=new Map<string,unknown>()
    let type:Definition|undefined
    const n=count(8,remaining)
    for(let i=0;i<n;i++){
      const key=name()
      requireSave(!fields.has(key))
      if(key==='script'){
        requireSave(!type&&num()===24&&num()===3)
        type=scripts[num()]
        requireSave(type)
      }else fields.set(key,read(fieldType(type,key)))
    }
    requireSave(type)
    nodes.push({id,type,fields})
  }
  requireSave(num()===magic&&pos===data.length)
  return {nodes,scripts}
}

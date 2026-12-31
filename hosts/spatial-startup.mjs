import {inflateStream} from '../dist/compression.js'
import {packageHost,packageChecksum,parsePackageJSON} from './packages.mjs'

// The bootstrap index is embedded in game.js. The regular package manifest
// is inside the verified payload and cannot be consulted during this step.
export async function readStartup(index,sdk){
  const transport=packageHost({},sdk,{loadVerified:async(_key,_item,bytes)=>bytes})
  const signal={onAbort(){}},mounted=new Set()
  const joined=new Uint8Array(index.plainBytes)
  let offset=0
  for(const item of index.parts){
    const {name,path}=item
    try{
      if(!mounted.has(name)){
        await transport.mount(name,signal)
        mounted.add(name)
      }
      let bytes=await transport.load(path,{...item,kind:'startup'},signal)
      if(item.encoding!==undefined){
        if((typeof GDMINI_STARTUP_ZLIB==='undefined'||GDMINI_STARTUP_ZLIB)&&item.encoding==='zlib')
          bytes=inflateStream(bytes,15,item.plainBytes)
        else throw Error('Invalid startup encoding')
      }
      if(!bytes||bytes.length!==item.plainBytes)throw Error('Invalid startup length')
      joined.set(bytes,offset)
      offset+=bytes.length
    }catch(error){
      const message=String(error?.message??error)
      throw Error(message.includes(path)?message:path+': '+message)
    }
  }
  const label=index.parts[0].path
  if(offset!==index.plainBytes||packageChecksum(joined)!==index.crc32)throw Error('Startup checksum mismatch '+label)
  const table=parsePackageJSON(joined,label)
  const record=value=>value&&typeof value==='object'&&!Array.isArray(value)
  if(!record(table)||!record(table.catalog)||!record(table.scenes)||!Object.keys(table.scenes).length||
     !record(table.dataFiles)||
     !Array.isArray(table.scriptLiterals)||table.scriptLiterals.length!==index.literals||
     (index.packaged&&!record(table.package_manifest)))throw Error('Invalid startup data '+label)
  return table
}

export async function bootStartup(data,sdk,start){
  for(;;){
    try{
      const loading=sdk.showLoading&&sdk.hideLoading
      if(loading)sdk.showLoading({title:'加载中',mask:true})
      let table
      try{table=await readStartup(data.startupIndex,sdk)}
      finally{if(loading)sdk.hideLoading()}
      // Publish only known fields, all at once, before binding any script.
      for(const key of ['catalog','dataFiles','scenes','scriptLiterals','package_manifest'])
        if(Object.prototype.hasOwnProperty.call(table,key))data[key]=table[key]
      break
    }catch(error){
      if(!sdk.showModal)throw error
      const retry=await new Promise(resolve=>sdk.showModal({
        title:'GDMini 3D',content:error.message,confirmText:'重试',
        success:reply=>resolve(reply?.confirm),fail:()=>resolve(false)
      }))
      if(!retry)return
    }
  }
  return start()
}

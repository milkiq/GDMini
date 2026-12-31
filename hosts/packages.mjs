// The mini-game SDK owns package storage; the game owns decoded resources.
// Browser loads the same physical files independently. Neither path inlines
// missing assets or evaluates anything received as resource data.
import {inflateStream} from '../dist/compression.js'

let table
function checksum(bytes){
  if(!table)table=Uint32Array.from({length:256},(_,i)=>{
    for(let n=0;n<8;n++)i=(i>>>1)^((i&1)?0xedb88320:0)
    return i
  })
  let value=-1
  for(let i=0;i<bytes.length;i++)value=(value>>>8)^table[(value^bytes[i])&255]
  return (~value)>>>0
}

function parse(bytes,path){
  try{
    if(typeof TextDecoder!=='undefined')return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
    // Some SDK JS engines do not implement TextDecoder. Keep ASCII (large
    // numeric maps in particular) compact and decode only non-ASCII runs.
    let src=''
    for(let i=0;i<bytes.length;){
      let j=i
      while(j<bytes.length&&bytes[j]<128&&j<i+4096)j++
      if(i<j)src+=String.fromCharCode(...bytes.subarray(i,j))
      else{
        let run=''
        while(j<bytes.length&&bytes[j]>=128)run+='%'+bytes[j++].toString(16)
        src+=decodeURIComponent(run)
      }
      i=j
    }
    return JSON.parse(src)
  }catch{throw Error('Invalid JSON payload '+path)}
}

function verify(asset,bytes){
  const {path}=asset
  if(bytes.byteLength!==asset.bytes)throw Error('Package size mismatch '+path)
  if(checksum(bytes)!==asset.crc32)throw Error('Package checksum mismatch '+path)
}

// Also exported for custom ESM transports. Verify both representations before
// publishing anything to the package manager.
export function decodePackageTable(asset,bytes){
  verify(asset,bytes)
  const {path}=asset
  if(asset.encoding===undefined)return parse(bytes,path)
  if((typeof GDMINI_TABLE_ZLIB==='undefined'||GDMINI_TABLE_ZLIB)&&asset.encoding==='zlib'){
    const plain=inflateStream(bytes,15,asset.plainBytes)
    if(!plain||plain.byteLength!==asset.plainBytes)throw Error('Invalid compressed table '+path)
    if(checksum(plain)!==asset.plainCrc32)throw Error('Table checksum mismatch '+path)
    return parse(plain,path)
  }
  throw Error('Unsupported table encoding '+path)
}

// A task may call its callbacks synchronously, after a timeout, or after its
// abort() method. Settle once and detach the cancellation listener every time.
function timed(signal,label,timeout,begin){
  return new Promise((resolve,reject)=>{
    let done=false,task,timer,off
    function finish(success,value){
      if(done)return
      done=true
      if(timer!==undefined)clearTimeout(timer)
      off?.()
      if(success)resolve(value)
      else reject(value instanceof Error?value:Error(label+' '+(value?.errMsg??value)))
    }
    function stop(message){
      if(done)return
      finish(false,Error(message+' '+label))
      try{task?.abort?.()}catch{/* Abort support varies across SDK implementations. */}
    }
    off=signal.onAbort(()=>stop('Package request cancelled'))
    if(done)return
    if(typeof setTimeout==='function')timer=setTimeout(()=>stop('Package timeout'),timeout)
    const ok=value=>finish(true,value),fail=error=>finish(false,error)
    try{
      task=begin(ok,fail)
      if(task?.then)task.then(ok,fail)
    }catch(error){fail(error)}
  })
}

export function packageHost(host,sdk,{timeout=30000,loadVerified}={}){
  if(!Number.isFinite(timeout)||timeout<=0)throw Error('Invalid package timeout')
  function read(path,signal){
    return timed(signal,path,timeout,(success,fail)=>{
      if(sdk){
        const fs=sdk.getFileSystemManager?.()
        if(!fs?.readFile)throw Error('Package requires FileSystemManager.readFile '+path)
        return fs.readFile({filePath:path,success:res=>success(res.data),fail})
      }
      const abort=typeof AbortController!=='undefined'?new AbortController():null
      fetch(path,abort?{signal:abort.signal}:undefined).then(response=>{
        if(!response.ok)throw Error('Package HTTP '+response.status+' '+path)
        return response.arrayBuffer()
      }).then(success,fail)
      return abort
    })
  }
  return {
    async mount(name,signal){
      if(!sdk)return
      if(typeof sdk.loadSubpackage!=='function')throw Error('Missing loadSubpackage API for '+name)
      await timed(signal,name,timeout,(success,fail)=>sdk.loadSubpackage({name,success,fail}))
    },
    async load(key,asset,signal){
      const {path,kind}=asset
      const raw=await read(path,signal)
      if(signal.aborted)throw Error('Package request cancelled: '+path)
      if(typeof raw?.byteLength!=='number')throw Error('Expected binary file '+path)
      const bytes=ArrayBuffer.isView(raw)?new Uint8Array(raw.buffer,raw.byteOffset,raw.byteLength):new Uint8Array(raw)
      if(kind==='data')return decodePackageTable(asset,bytes)
      verify(asset,bytes)
      // Spatial textures can have a separate alpha file. Keep transport,
      // timeout, integrity and cancellation common to all media consumers.
      if(loadVerified)return timed(signal,path,timeout,()=>loadVerified(key,asset,bytes,signal))
      if(kind==='font')throw Error('Font backend required for '+path)
      if(kind==='audio'){
        if(!host.audio?.load)throw Error('Audio backend required for '+path)
        const buffer=bytes.byteLength===bytes.buffer.byteLength?bytes.buffer:bytes.slice().buffer
        return timed(signal,path,timeout,()=>host.audio.load(key,path,buffer))
      }
      // SDK image.src accepts the package path, not a DOM Blob. The binary
      // read above validates the immutable packaged file before decode.
      const source=sdk?path:URL.createObjectURL(new Blob([bytes],{type:
        path.endsWith('.webp')?'image/webp':path.endsWith('.jpg')?'image/jpeg':'image/png'}))
      try{await timed(signal,path,timeout,()=>host.loadImage(key,source))}
      finally{if(!sdk)URL.revokeObjectURL(source)}
    },
    release(key,asset){
      if(asset.kind==='image')host.releaseImage?.(key)
      if(asset.kind==='audio')host.audio?.release?.(key)
    }
  }
}

export {checksum as packageChecksum,parse as parsePackageJSON}

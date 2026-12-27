import {RefCounted} from './object.js'
import {UserFiles,type FileAccess} from './files.js'
import {byteView,deflateStream,maxEncodedBytes,maxPlainBytes} from './compression.js'
import {parseZip,readEntry,writeZip,maxZipEntries,maxZipExpanded,zipCRC,zipName,type ZipEntry} from './zip-format.js'

type Pending={name:string,level:number,modified:number,attributes:number,bytes:Uint8Array,size:number}

function pending(name:string,dir:boolean,level:number,mode:number,time:number):Pending|null{
  if(!Number.isSafeInteger(mode)||mode<0||mode>0o7777||
     !Number.isSafeInteger(time)||time<0||time>4354819199)return null
  const date=time?new Date(time*1000):new Date()
  const year=Math.max(1980,Math.min(2107,date.getFullYear()))
  const modified=(year-1980)<<25|(date.getMonth()+1)<<21|date.getDate()<<16|
    date.getHours()<<11|date.getMinutes()<<5|date.getSeconds()>>1
  const permissions=mode||(dir?0o755:0o644)
  const attributes=((dir?0o40000:0o100000)|permissions)<<16|(dir?16:0)|(permissions&0o200?0:1)
  return {name,level,modified,attributes,bytes:new Uint8Array(),size:0}
}

export class ZIPPacker extends RefCounted {
  readonly $kind='ZIPPacker'
  static readonly APPEND_CREATE=0
  static readonly APPEND_CREATEAFTER=1
  static readonly APPEND_ADDINZIP=2
  static readonly COMPRESSION_DEFAULT=-1
  static readonly COMPRESSION_NONE=0
  static readonly COMPRESSION_FAST=1
  static readonly COMPRESSION_BEST=9
  readonly #files:UserFiles
  #target:FileAccess|null=null
  #entries=new Map<string,ZipEntry>()
  #current:Pending|null=null
  #level=-1
  #size=0
  #failed=false
  constructor(files=new UserFiles()){super();this.#files=files}
  get compression_level(){return this.#level}
  set compression_level(level:number){this.set_compression_level(level)}
  set_compression_level(level:number){if(Number.isInteger(level)&&level>=-1&&level<=9)this.#level=level}
  get_compression_level(){return this.#level}
  open(path:string,append=0){
    if(this.#target&&this.close()!==0)return 1
    if(append!==0&&append!==2)return 2
    try{
      // open() enforces the user namespace and existing parent directory.
      // The FileAccess commits only after the whole archive is available.
      const target=this.#files.open(path,2)
      if(!target)return 1
      let size=0
      if(append===2){
        const data=this.#files.readArchive(path,maxEncodedBytes)
        const entries=data&&parseZip(data)
        if(!entries)return 1
        for(const file of entries.values()){
          if(!readEntry(file))return 1
          size+=file.size
        }
        this.#entries=entries
      }
      this.#target=target
      this.#size=size
      this.#failed=false
      return 0
    }catch{return 1}
  }
  add_directory(path:string,permissions=0o755,modified_time=0){
    if(typeof path!=='string'||!this.#target||this.#failed)return 1
    const name=path.endsWith('/')?path:path+'/'
    if(!zipName(name))return 1
    if(this.#entries.has(name))return 20
    if(this.#current&&this.close_file())return 1
    if(this.#entries.size>=maxZipEntries)return 1
    this.#current=pending(name,true,this.#level,permissions,modified_time)
    return this.close_file()
  }
  start_file(path:string,permissions=0o644,modified_time=0){
    if(!this.#target||this.#failed||!zipName(path)||path.endsWith('/'))return 1
    if(this.#current&&this.close_file())return 1
    if(this.#entries.has(path))return 20
    const file=pending(path,false,this.#level,permissions,modified_time)
    if(!file)return 1
    const dir=path.slice(0,path.lastIndexOf('/')+1)
    const addParent=dir&&!this.#entries.has(dir)
    if(this.#entries.size+(addParent?2:1)>maxZipEntries)return 1
    if(addParent&&this.add_directory(dir,0o755,modified_time))return 1
    this.#current=file
    return 0
  }
  write_file(data:number[]){
    const file=this.#current
    if(!file||this.#failed)return 1
    const bytes=byteView(data,Math.min(maxPlainBytes-file.size,maxZipExpanded-this.#size))
    if(!bytes){this.#failed=true;return 1}
    const end=file.size+bytes.length
    if(end>file.bytes.length){
      const capacity=Math.max(end,Math.min(maxPlainBytes,Math.max(64,file.bytes.length*2)))
      const larger=new Uint8Array(capacity)
      larger.set(file.bytes.subarray(0,file.size))
      file.bytes=larger
    }
    file.bytes.set(bytes,file.size)
    file.size=end
    this.#size+=bytes.length
    return 0
  }
  close_file(){
    const file=this.#current
    if(!file||this.#failed)return 1
    const {name,level,modified,attributes,size}=file
    const data=file.bytes.subarray(0,size),bytes=deflateStream(data,-15,level)
    if(!bytes){this.#failed=true;return 1}
    const flags=level===1?6:level===2?4:level>=8?2:0
    this.#entries.set(name,{name,size,bytes,crc:zipCRC(data),flags,method:8,modified,attributes})
    this.#current=null
    return 0
  }
  close(){
    if(!this.#target)return 1
    try{
      if(this.#failed||this.#current&&this.close_file())return 1
      const data=writeZip(this.#entries)
      if(!data||!this.#target.store_buffer(data))return 1
      this.#target.close()
      return 0
    }catch{return 1}
    finally{
      this.#target=null
      this.#entries.clear()
      this.#current=null
    }
  }
}

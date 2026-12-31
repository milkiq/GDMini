import {dispose,RefCounted} from './object.js'
import {tempFiles,holdTemporary,releaseTemporary} from './temp-files.js'
import {markPacked} from './value.js'
import {var_to_bytes,bytes_to_var,type DictionaryFactory} from './variant-binary.js'
import {loadCompressed,saveCompressed} from './compressed-file.js'
import {maxEncodedBytes,maxPlainBytes} from './compression.js'
import type {SaveStorage} from './ports.js'
import {utf8Bytes,utf8String,base64Encode,base64Bytes,packedBytes,readBinary,writeBinary,byteWidths,
        type BinaryFormat} from './bytes.js'

declare const GDMINI_VARIANT_BINARY:boolean
declare const GDMINI_COMPRESSED_FILE:boolean
declare const GDMINI_ARCHIVE_FILES:boolean
declare const GDMINI_DIRECTORY_OPTIONS:boolean
declare const GDMINI_TEMP_FILES:boolean

// Only the compiler can supply this token for an exact, linked res://
// operand. A runtime String argument cannot promote a literal-only file.
export const linkedData=/* @__PURE__ */Symbol('linkedData')

type DataFile=Readonly<{text:string,bytes:number,declared?:boolean}|{base64:string,bytes:number,declared?:boolean}>
export type DataFiles=Readonly<Record<string,DataFile|string>>
const projectRoot='res://',userRoot='user://'
const binaryTag='\0gdmini:bytes:'
const removed='\0gdmini:removed'
function asBytes(content:DataFile|string|Uint8Array){
  if(content instanceof Uint8Array)return content.slice()
  if(typeof content==='string')return Uint8Array.from(utf8Bytes(content))
  if('base64' in content)return base64Bytes(content.base64)
  // The exporter strips the leading UTF-8 BOM for string reads but preserves
  // the original length. Restore the marker for byte reads and cursor offsets.
  const bytes=utf8Bytes(content.text)
  if(content.bytes===bytes.length+3)bytes.unshift(239,187,191)
  return Uint8Array.from(bytes)
}
function decodeRecord(value:string){
  return value.startsWith(binaryTag)?base64Bytes(value.slice(binaryTag.length)):asBytes(value)
}
function encodeRecord(data:Uint8Array){
  // Existing text saves stay readable under their original storage keys.
  if(!data.includes(0)&&!(data[0]===239&&data[1]===187&&data[2]===191)){
    try{return utf8String(data,true)}catch{/* binary */}
  }
  return binaryTag+base64Encode(data)
}

type FileOwnerType=typeof RefCounted & {
  create_temp(mode:number,prefix?:string,extension?:string,keep?:boolean,fs?:UserFiles):FileAccess|null
}
const FileBase=(typeof GDMINI_TEMP_FILES==='undefined'||GDMINI_TEMP_FILES?class extends RefCounted {
  override [dispose](this:FileAccess){
    this.close()
    releaseTemporary(this)
    super[dispose]()
  }
  static create_temp(mode:number,prefix='',extension='',keep=false,fs?:UserFiles):FileAccess|null{
    return (fs??new UserFiles()).temporary(mode,prefix,extension,keep,false)
  }
}:RefCounted) as FileOwnerType
export class FileAccess extends FileBase {
  static readonly READ=1
  static readonly WRITE=2
  static readonly READ_WRITE=3
  static readonly WRITE_READ=7
  static readonly COMPRESSION_FASTLZ=0
  static readonly COMPRESSION_DEFLATE=1
  static readonly COMPRESSION_ZSTD=2
  static readonly COMPRESSION_GZIP=3
  static readonly COMPRESSION_BROTLI=4
  readonly $kind='FileAccess'
  big_endian=false
  #data:Uint8Array
  #length:number
  #position=0
  #closed=false
  #error=0
  #dirty:boolean
  readonly #wrap?:DictionaryFactory
  #commit?: (value:string)=>unknown
  constructor(content:DataFile|string|Uint8Array='',commit?:(value:string)=>unknown,
              private readonly path='',private readonly mode=commit?2:1,wrap?:DictionaryFactory,
              private readonly compressed=-1){
    super()
    this.#wrap=wrap
    this.#data=asBytes(content)
    this.#commit=commit
    this.#length=this.#data.length
    this.#dirty=!!commit&&(mode===2||mode===7)
  }
  get_path(){return this.path}
  get_path_absolute(){return this.path}
  get_error(){return this.#error}
  is_open(){return !this.#closed}
  get_position(){return this.#closed?0:this.#position}
  get_length(){return this.#closed?0:this.#length}
  eof_reached(){return this.#error===18}
  is_big_endian(){return this.big_endian}
  set_big_endian(on:boolean){this.big_endian=on}
  seek(pos:number){
    if(this.compressed>=0&&pos>this.#length)return
    if(!this.#closed&&Number.isSafeInteger(pos)&&pos>=0){this.#position=pos;this.#error=0}
  }
  seek_end(offset=0){this.seek(this.#length+offset)}
  get_as_text(skip_cr=false){
    if(this.#closed||!(this.mode&1))return ''
    const text=utf8String(this.#data.subarray(0,this.#length))
    return skip_cr?text.replace(/\r/g,''):text
  }
  #read(size:number){
    if(this.#closed||!(this.mode&1)||size<0||!Number.isSafeInteger(size))return new Uint8Array()
    const start=this.#position
    const n=Math.min(size,Math.max(0,this.#length-start))
    this.#position+=n
    this.#error=n<size?18:0
    return this.#data.subarray(start,start+n)
  }
  get_buffer(size:number){return packedBytes(this.#read(size))}
  get_line(){
    if(this.#closed||!(this.mode&1))return ''
    const first=this.#position
    let i=first
    while(i<this.#length&&this.#data[i]!==0&&this.#data[i]!==10&&this.#data[i]!==13)i++
    this.#error=i>=this.#length?18:0
    this.#position=i
    if(i<this.#length)this.#position+=this.#data[i]===13&&this.#data[i+1]===10?2:1
    return utf8String(this.#data.subarray(first,i))
  }
  get_csv_line(delim=','){
    const fields=markPacked<string>([],34)
    if(this.#closed||!(this.mode&1)||Array.from(delim).length!==1||delim==='"')return fields
    let field='',quoted=false
    do{
      const line=Array.from(this.get_line())
      for(let i=0;i<line.length;i++){
        const c=line[i]
        if(c==='"'){
          if(quoted&&line[i+1]==='"'){field+='"';i++}
          else quoted=!quoted
        }else if(c===delim&&!quoted){fields.push(field);field=''}
        else field+=c
      }
      if(quoted&&!this.eof_reached())field+='\n'
    }while(quoted&&!this.eof_reached())
    fields.push(field)
    return fields
  }
  get_pascal_string(){return utf8String(this.#read(this.get_32()))}
  get_var(objects=false){
    if(typeof GDMINI_VARIANT_BINARY!=='undefined'&&!GDMINI_VARIANT_BINARY)return null
    if(objects)return null
    const size=this.get_32()
    if(size>this.#length-this.#position){this.#error=18;return null}
    return bytes_to_var(this.#read(size),this.#wrap)
  }
  #number(kind:BinaryFormat){return readBinary(this.#read(byteWidths[kind]),0,kind,!this.big_endian)}
  get_8(){return this.#number('u8')}
  get_16(){return this.#number('u16')}
  get_32(){return this.#number('u32')}
  get_64(){return this.#number('u64')}
  get_half(){return this.#number('half')}
  get_float(){return this.#number('float')}
  get_double(){return this.#number('double')}
  get_real(){return this.get_float()}
  #resize(length:number){
    if((typeof GDMINI_COMPRESSED_FILE==='undefined'||GDMINI_COMPRESSED_FILE)&&
       this.compressed>=0&&length>maxPlainBytes)return 6
    if(!Number.isSafeInteger(length)||length<0||length>0x7fffffff)return 31
    if(length>this.#data.length){
      let larger:Uint8Array
      try{larger=new Uint8Array(Math.max(length,Math.min(this.#data.length*2,0x7fffffff),64))}
      catch{return 6}
      larger.set(this.#data.subarray(0,this.#length))
      this.#data=larger
    }
    if(length>this.#length)this.#data.fill(0,this.#length,length)
    this.#length=length;this.#dirty=true
    return 0
  }
  resize(length:number){
    if(this.compressed>=0)return 2
    if(this.#closed||!this.#commit)return 13
    return this.#resize(length)
  }
  #write(data:ArrayLike<number>){
    if(this.#closed||!this.#commit)return false
    const end=this.#position+data.length
    if(end>this.#length&&this.#resize(end)!==0){
      // A failed compressed write must never replace a save with a prefix.
      if(this.compressed>=0)this.#commit=undefined
      this.#error=13
      return false
    }
    this.#data.set(data,this.#position)
    this.#position=end;this.#dirty=true;this.#error=0
    return true
  }
  store_string(text:string){return typeof text==='string'&&this.#write(utf8Bytes(text))}
  store_line(line:string){return this.store_string(line+'\n')}
  store_pascal_string(text:string){
    const data=utf8Bytes(text)
    return this.store_32(data.length)&&this.#write(data)
  }
  store_csv_line(values:string[],delim=','){
    if(Array.from(delim).length!==1||delim==='"')return false
    return this.store_line(values.map(s=>s.includes('"')||s.includes(delim)||s.includes('\n')?
      '"'+s.replace(/"/g,'""')+'"':s).join(delim))
  }
  store_buffer(bytes:number[]|Uint8Array){return this.#write(bytes)}
  store_var(value:unknown,objects=false,kind=''){
    if(typeof GDMINI_VARIANT_BINARY!=='undefined'&&!GDMINI_VARIANT_BINARY)return false
    if(objects)return false
    const data=var_to_bytes(value,kind)
    return this.store_32(data.length)&&this.#write(data)
  }
  #storeNumber(kind:BinaryFormat,n:number){
    const data=new Uint8Array(byteWidths[kind])
    writeBinary(data,0,n,kind,!this.big_endian)
    return this.#write(data)
  }
  store_8(n:number){return this.#storeNumber('u8',n)}
  store_16(n:number){return this.#storeNumber('u16',n)}
  store_32(n:number){return this.#storeNumber('u32',n)}
  store_64(n:number){return this.#storeNumber('u64',n)}
  store_half(n:number){return this.#storeNumber('half',n)}
  store_float(n:number){return this.#storeNumber('float',n)}
  store_double(n:number){return this.#storeNumber('double',n)}
  store_real(n:number){return this.store_float(n)}
  flush(){
    if(this.compressed>=0)return
    if(!this.#closed&&this.#commit&&this.#dirty){
      if(this.#commit(encodeRecord(this.#data.subarray(0,this.#length)))===false)this.#error=13
      this.#dirty=false
    }
  }
  close(){
    if(this.#closed)return
    if((typeof GDMINI_COMPRESSED_FILE==='undefined'||GDMINI_COMPRESSED_FILE)&&this.compressed>=0&&this.#commit){
      const data=saveCompressed(this.#data.subarray(0,this.#length),this.compressed)
      if(!data||this.#commit(encodeRecord(data))===false)this.#error=13
    }else this.flush()
    this.#closed=true
    this.#commit=undefined
    this.#data=new Uint8Array()
  }
  static file_exists(path:string,scope:{exists(path:string):boolean},files?:DataFiles){
    const file=FileAccess.#lookup(path,files)
    return (typeof file==='object'&&file.declared===true)||scope.exists(path)
  }
  static #lookup(path:string,files?:DataFiles){
    if(typeof path==='string'&&files&&Object.prototype.hasOwnProperty.call(files,path))return files[path]
  }
  static open(path:string,flags:number,files?:DataFiles,dynamic=false,wrap?:DictionaryFactory):FileAccess|null{
    if(flags!==FileAccess.READ)throw Error('Only FileAccess.READ is supported for project files')
    const file=FileAccess.#lookup(path,files)
    if(dynamic&&(typeof file!=='object'||file.declared!==true))throw TypeError('FileAccess path outside declared dataFiles')
    return file===undefined?null:new FileAccess(file,undefined,path,1,wrap)
  }
  static get_file_as_string(path:string,files?:DataFiles,dynamic=false){
    return FileAccess.open(path,FileAccess.READ,files,dynamic)?.get_as_text()??''
  }
  static get_file_as_bytes(path:string,files?:DataFiles,dynamic=false){
    const file=FileAccess.open(path,FileAccess.READ,files,dynamic)
    return file?file.get_buffer(file.get_length()):packedBytes()
  }
  static get_size(path:string,files?:DataFiles,dynamic=false){
    return FileAccess.open(path,FileAccess.READ,files,dynamic)?.get_length()??-1
  }
  static get_open_error(files?:UserFiles){return files?.get_open_error()??0}
  static open_compressed(path:string,flags:number,mode=0,files?:UserFiles,source?:symbol){
    if(typeof GDMINI_COMPRESSED_FILE==='undefined'||GDMINI_COMPRESSED_FILE)
      return (files??new UserFiles()).openCompressed(path,flags,mode,source)
    return null
  }
}

function parent(path:string){return path.slice(0,Math.max(path.indexOf('://')+3,path.lastIndexOf('/')))}
function join(dir:string,name:string){return dir+(dir.endsWith('/')?'':'/')+name}
function directory(path:string){
  if(path!==userRoot&&path!==projectRoot&&path.endsWith('/'))return path.slice(0,-1)
  return path
}
// Godot String compares Unicode scalar values, JS Array.sort compares UTF-16 units.
function nameOrder(a:string,b:string){
  for(let i=0;i<Math.min(a.length,b.length);i++){
    const delta=a.codePointAt(i)!-b.codePointAt(i)!
    if(delta)return delta
  }
  return a.length-b.length
}
export function saveKey(path:string,root=false){
  if(typeof path!=='string'||!path.startsWith(userRoot)||path.length>519)return null
  const name=path.slice(userRoot.length)
  if(root&&!name)return ''
  return validSaveName(name)?name:null
}
function userName(path:string,root=false){
  const name=saveKey(path,root)
  if(name===null)throw TypeError('Invalid user save name')
  return name
}
export function validSaveName(name:string){
  if(name.length>512)return false
  for(const part of name.split('/')){
    if(!part||part.length>96||part.startsWith('.')||part.endsWith('.')||part.includes('..')||
        /[\x00-\x1f\x7f\\:*?"<>|]/.test(part)||part.trim()!==part)return false
  }
  return true
}

// User data has no filesystem bridge. The only access to project bytes is a
// prelinked read-only table. Never concatenate a user path with a host path.
export class UserFiles {
  readonly #prefix:string
  readonly #storage:SaveStorage
  readonly #known=new Set<string>()
  #error=0
  dirError=0
  constructor(storage?:SaveStorage,namespace='default',private readonly files:DataFiles={},
              private readonly resources:readonly string[]=[],legacySpatial=false,private readonly wrap?:DictionaryFactory){
    this.#prefix=legacySpatial?(namespace.includes('/')?'gdmini:3d:'+encodeURIComponent(namespace)+':':'gdmini/'+namespace+'/'):
      'gdmini:user:'+encodeURIComponent(namespace)+':'
    const memory=new Map<string,string>()
    this.#storage=storage??{getItem:key=>memory.get(key)??null,setItem:(key,value)=>memory.set(key,value),
      removeItem:key=>memory.delete(key),keys:()=>Array.from(memory.keys())}
  }
  #read(key:string){
    if(typeof GDMINI_TEMP_FILES==='undefined'||GDMINI_TEMP_FILES){
      const records=tempFiles(this).records(key)
      if(records)return records.get(key)??null
    }
    const value=this.#storage.getItem(this.#prefix+key)
    if(typeof value!=='string'||value===removed)return null
    this.#known.add(key)
    return value
  }
  #write(key:string,value:string|null){
    if(typeof GDMINI_TEMP_FILES==='undefined'||GDMINI_TEMP_FILES){
      const records=tempFiles(this).records(key)
      if(records){
        if(value===null)records.delete(key)
        else records.set(key,value)
        return
      }
    }
    if(value===null){
      if(this.#storage.removeItem)this.#storage.removeItem(this.#prefix+key)
      else this.#storage.setItem(this.#prefix+key,removed)
      this.#known.delete(key)
    }else{
      this.#storage.setItem(this.#prefix+key,value)
      this.#known.add(key)
      return !this.#storage.isPending?.(this.#prefix+key)
    }
  }
  #writer(key:string){
    if(typeof GDMINI_TEMP_FILES==='undefined'||GDMINI_TEMP_FILES){
      const records=tempFiles(this).records(key)
      if(records)return (value:string)=>{records.set(key,value)}
    }
    return (value:string)=>this.#write(key,value)
  }
  temporary(mode:number,prefix:string,extension:string,keep:boolean,dir:false):FileAccess|null
  temporary(mode:number,prefix:string,extension:string,keep:boolean,dir:true):DirAccess|null
  temporary(mode:number,prefix:string,extension:string,keep:boolean,dir:boolean):FileAccess|DirAccess|null{
    if(typeof GDMINI_TEMP_FILES==='undefined'||GDMINI_TEMP_FILES){
      if(!dir&&![1,2,3,7].includes(mode)){this.#error=31;return null}
      const temp=tempFiles(this)
      const slot=temp.reserve(prefix,extension,keep,validSaveName,
        key=>this.#read(key)!==null||this.#read(key+'/')!==null)
      if(!slot){
        if(dir)this.dirError=10
        else this.#error=10
        return null
      }
      const path=userRoot+slot.name
      this.#write(slot.name+(dir?'/':''),dir?'dir':'')
      const owner=dir?DirAccess.open(path,this):this.open(path,mode)
      if(owner)return holdTemporary(owner,slot.release)
      slot.release()
    }
    return null
  }
  get_open_error(){return this.#error}
  checkedSavePath(path:string){userName(path);return path}
  file_exists(path:string){return this.#read(userName(path))!==null}
  hasFile(path:string){
    return path.startsWith(projectRoot)?Object.prototype.hasOwnProperty.call(this.files,path)||
      this.resources.includes(path):this.file_exists(path)
  }
  openProject(path:string,flags:number,dynamic=false){
    const file=FileAccess.open(path,flags,this.files,dynamic,this.wrap)
    this.#error=file?0:7
    return file
  }
  // Check size and scope before allocating a backing store. Archive APIs
  // never read resources, host paths, or files discovered by an exists probe.
  readArchive(path:string,limit:number,source?:symbol):Uint8Array|null{
    if(typeof GDMINI_ARCHIVE_FILES==='undefined'||GDMINI_ARCHIVE_FILES){
      this.#error=16
      if(typeof path!=='string')return null
      const max64=4*Math.ceil(limit/3)
      let data:Uint8Array
      if(path.startsWith(projectRoot)){
        const name=path.slice(projectRoot.length)
        if(/[\x00-\x1f\\:*?"<>|]/.test(name)||name.split('/').some(p=>!p||p==='.'||p==='..')){
          this.#error=10
          return null
        }
        const file=Object.prototype.hasOwnProperty.call(this.files,path)?this.files[path]:undefined
        if(file===undefined){this.#error=7;return null}
        if(source!==linkedData&&(typeof file!=='object'||file.declared!==true)){this.#error=10;return null}
        if(typeof file==='string'?file.length>limit:
            file.bytes>limit||('base64' in file?file.base64.length>max64:file.text.length>limit))return null
        data=asBytes(file)
        if(typeof file!=='string'&&data.length!==file.bytes)return null
      }else{
        const key=saveKey(path)
        if(key===null){this.#error=10;return null}
        const value=this.#read(key)
        if(value===null){this.#error=7;return null}
        if(value.length>(value.startsWith(binaryTag)?binaryTag.length+max64:limit))return null
        data=decodeRecord(value)
      }
      if(data.length>limit)return null
      this.#error=0
      return data
    }
    return null
  }
  openCompressed(path:string,flags:number,mode=0,source?:symbol):FileAccess|null{
    if(typeof GDMINI_COMPRESSED_FILE==='undefined'||GDMINI_COMPRESSED_FILE){
      if(flags===1){
        const encoded=this.readArchive(path,maxEncodedBytes,source)
        if(!encoded)return null
        // Native reads take the compression method from the file header.
        const data=loadCompressed(encoded)
        if(typeof data==='number'){this.#error=data;return null}
        return new FileAccess(data,undefined,path,1,this.wrap,0)
      }
      if(flags!==2&&flags!==7||mode!==0&&mode!==1&&mode!==3){this.#error=2;return null}
      const key=saveKey(path)
      if(key===null){this.#error=10;return null}
      if(!this.isDirectory(parent(path))||this.isDirectory(path)){this.#error=12;return null}
      this.#error=0
      return new FileAccess('',this.#writer(key),path,2,this.wrap,mode)
    }
    return null
  }
  open(path:string,flags:number):FileAccess|null{
    const key=userName(path)
    if(![1,2,3,7].includes(flags))throw TypeError('Invalid FileAccess mode')
    const old=flags===1||flags===3?this.#read(key):''
    if(old===null){this.#error=7;return null}
    if(!this.isDirectory(parent(path))||this.isDirectory(path)){this.#error=12;return null}
    this.#error=0
    return new FileAccess(decodeRecord(old),flags===1?undefined:this.#writer(key),path,flags,this.wrap)
  }
  readFile(path:string){return path.startsWith(projectRoot)?this.openProject(path,1):this.open(path,1)}
  get_file_as_string(path:string){return this.readFile(path)?.get_as_text()??''}
  get_file_as_bytes(path:string){
    const f=this.readFile(path)
    return f?f.get_buffer(f.get_length()):packedBytes()
  }
  get_size(path:string){return this.readFile(path)?.get_length()??-1}
  isDirectory(path:string){
    path=directory(path)
    if(path===userRoot||path===projectRoot)return true
    if(path.startsWith(projectRoot))return this.resources.some(k=>k.startsWith(path+'/'))||
      Object.keys(this.files).some(k=>k.startsWith(path+'/'))
    return this.#read(userName(path)+'/')!==null
  }
  list(path:string,dirs:boolean,hidden=false,navigational=false){
    path=directory(path)
    const names=new Set<string>()
    if(dirs&&navigational){names.add('.');names.add('..')}
    const collect=(key:string,prefix:string)=>{
      if(!key.startsWith(prefix)||key===prefix||key.includes('::'))return
      const rest=key.slice(prefix.length),slash=rest.indexOf('/')
      if(!hidden&&rest.startsWith('.'))return
      if(dirs&&slash>0)names.add(rest.slice(0,slash))
      if(!dirs&&slash<0)names.add(rest)
    }
    if(path.startsWith(projectRoot)){
      for(const key of this.resources)collect(key,join(path,''))
      for(const key of Object.keys(this.files))collect(key,join(path,''))
    }else{
      const prefix=userName(path,true)+(path===userRoot?'':'/')
      const keys=new Set(this.#known)
      if(typeof GDMINI_TEMP_FILES==='undefined'||GDMINI_TEMP_FILES)
        for(const key of tempFiles(this).keys())keys.add(key)
      for(const key of this.#storage.keys?.()??[])if(key.startsWith(this.#prefix))keys.add(key.slice(this.#prefix.length))
      for(const key of keys)if(key.startsWith(prefix)&&this.#read(key)!==null)collect(key,prefix)
    }
    return markPacked([...names].sort(nameOrder),34)
  }
  makeDirectory(path:string,recursive:boolean):number{
    path=directory(path)
    if(!path.startsWith(userRoot))return 10
    if(this.isDirectory(path))return recursive?0:32
    if(this.file_exists(path))return 32
    const up=parent(path)
    if(!this.isDirectory(up)){
      if(!recursive)return 20
      const status=this.makeDirectory(up,true)
      if(status)return status
    }
    this.#write(userName(path)+'/', 'dir')
    return 0
  }
  remove(path:string){
    path=directory(path)
    if(!path.startsWith(userRoot)||path===userRoot)return 10
    const key=userName(path)
    if(this.isDirectory(path)){
      if(this.list(path,true,true).length||this.list(path,false,true).length)return 1
      this.#write(key+'/',null)
    }else if(this.file_exists(path))this.#write(key,null)
    else return 7
    return 0
  }
  transfer(src:string,dst:string,move:boolean){
    if(!dst.startsWith(userRoot)||move&&!src.startsWith(userRoot))return 10
    const out=userName(dst)
    if(!this.isDirectory(parent(dst))||this.isDirectory(dst))return 12
    let value:string|null
    if(src.startsWith(projectRoot)){
      const file=this.openProject(src,1)
      if(!file)return 7
      value=encodeRecord(Uint8Array.from(file.get_buffer(file.get_length())))
    }else value=this.#read(userName(src))
    if(value===null)return 7
    if(src!==dst){
      this.#write(out,value)
      if(move)this.#write(userName(src),null)
    }
    return 0
  }
}

// Only identity queries simplify paths. Writes still require canonical save keys.
function identityPath(base:string,value:string){
  if(typeof value!=='string'||value.startsWith('/')||value.includes('\\'))return null
  const path=value.includes('://')?value:join(base,value)
  const root=path.startsWith(userRoot)?userRoot:path.startsWith(projectRoot)?projectRoot:null
  if(!root)return null
  const parts:string[]=[]
  for(const part of path.slice(root.length).split('/')){
    if(!part||part==='.')continue
    if(part==='..'){
      if(!parts.length)return null
      parts.pop()
    }else{
      if(/[\x00-\x1f\x7f:]/.test(part))return null
      parts.push(part)
    }
  }
  const name=parts.join('/')
  return root===userRoot&&name&&!validSaveName(name)?null:root+name
}
class DirectoryOptions extends RefCounted {
  include_hidden=false
  include_navigational=false
  set_include_hidden(on:boolean){this.include_hidden=on}
  get_include_hidden(){return this.include_hidden}
  set_include_navigational(on:boolean){this.include_navigational=on}
  get_include_navigational(){return this.include_navigational}
  is_case_sensitive(this:DirAccess,path:string){
    return identityPath(this.get_current_dir(),path)!==null
  }
  is_equivalent(this:DirAccess,a:string,b:string){
    const base=this.get_current_dir(),left=identityPath(base,a)
    if(left===null||left!==identityPath(base,b))return false
    return a===b||this.dir_exists(left)||this.file_exists(left)
  }
}
const options=typeof GDMINI_DIRECTORY_OPTIONS==='undefined'||GDMINI_DIRECTORY_OPTIONS
const DirectoryBase=(typeof GDMINI_DIRECTORY_OPTIONS==='undefined'||GDMINI_DIRECTORY_OPTIONS?
  DirectoryOptions:RefCounted) as typeof DirectoryOptions
type DirectoryOwnerType=typeof DirectoryOptions & {
  create_temp(prefix?:string,keep?:boolean,fs?:UserFiles):DirAccess|null
}
const DirectoryOwner=(typeof GDMINI_TEMP_FILES==='undefined'||GDMINI_TEMP_FILES?class extends DirectoryBase {
  override [dispose](this:DirAccess){
    this.list_dir_end()
    releaseTemporary(this)
    super[dispose]()
  }
  static create_temp(prefix='',keep=false,fs?:UserFiles):DirAccess|null{
    return (fs??new UserFiles()).temporary(0,prefix,'',keep,true)
  }
}:DirectoryBase) as DirectoryOwnerType
export class DirAccess extends DirectoryOwner {
  readonly $kind='DirAccess'
  #items:{name:string,dir:boolean}[]=[]
  #index=0
  #dir=false
  readonly #files:UserFiles
  constructor(fs=new UserFiles(),private path=userRoot){super();this.#files=fs}
  static open(path:string,fs=new UserFiles()){
    path=directory(path)
    fs.dirError=fs.isDirectory(path)?0:19
    return fs.dirError?null:new DirAccess(fs,path)
  }
  static get_open_error(fs=new UserFiles()){return fs.dirError}
  static dir_exists_absolute(path:string,fs=new UserFiles()){return fs.isDirectory(path)}
  static make_dir_absolute(path:string,fs=new UserFiles()){return fs.makeDirectory(path,false)}
  static make_dir_recursive_absolute(path:string,fs=new UserFiles()){return fs.makeDirectory(path,true)}
  static remove_absolute(path:string,fs=new UserFiles()){return fs.remove(path)}
  static copy_absolute(src:string,dst:string,_chmod=-1,fs=new UserFiles()){return fs.transfer(src,dst,false)}
  static rename_absolute(src:string,dst:string,fs=new UserFiles()){return fs.transfer(src,dst,true)}
  static get_files_at(path:string,fs=new UserFiles()){return fs.list(path,false)}
  static get_directories_at(path:string,fs=new UserFiles()){return fs.list(path,true)}
  #resolve(value:string){
    if(value==='.')return this.path
    if(value==='..')return parent(this.path)
    return value.includes('://')?value:join(this.path,value)
  }
  get_current_dir(_drive=true){return this.path}
  change_dir(value:string){
    const target=directory(this.#resolve(value))
    if(!this.#files.isDirectory(target))return 19
    this.path=target;this.list_dir_end();return 0
  }
  get_files(){
    this.list_dir_end()
    if(typeof GDMINI_DIRECTORY_OPTIONS==='undefined'||GDMINI_DIRECTORY_OPTIONS)
      return this.#files.list(this.path,false,this.include_hidden)
    return this.#files.list(this.path,false)
  }
  get_directories(){
    this.list_dir_end()
    if(typeof GDMINI_DIRECTORY_OPTIONS==='undefined'||GDMINI_DIRECTORY_OPTIONS)
      return this.#files.list(this.path,true,this.include_hidden,this.include_navigational)
    return this.#files.list(this.path,true)
  }
  file_exists(value:string){return this.#files.hasFile(this.#resolve(value))}
  dir_exists(value:string){return this.#files.isDirectory(this.#resolve(value))}
  make_dir(value:string){return this.#files.makeDirectory(this.#resolve(value),false)}
  make_dir_recursive(value:string){return this.#files.makeDirectory(this.#resolve(value),true)}
  remove(value:string){return this.#files.remove(this.#resolve(value))}
  copy(src:string,dst:string,_chmod=-1){return this.#files.transfer(this.#resolve(src),this.#resolve(dst),false)}
  rename(src:string,dst:string){return this.#files.transfer(this.#resolve(src),this.#resolve(dst),true)}
  list_dir_begin(){
    // The flags may change during iteration. Keep the raw snapshot until get_next.
    this.#items=[...this.#files.list(this.path,true,options,options).map(name=>({name,dir:true})),
      ...this.#files.list(this.path,false,options).map(name=>({name,dir:false}))]
    this.#index=0;this.#dir=false
    return 0
  }
  get_next(){
    while(this.#index<this.#items.length){
      const {name,dir}=this.#items[this.#index++]
      if((typeof GDMINI_DIRECTORY_OPTIONS==='undefined'||GDMINI_DIRECTORY_OPTIONS)&&name.startsWith('.')&&
          !(name==='.'||name==='..'?this.include_navigational:this.include_hidden))continue
      this.#dir=dir
      return name
    }
    this.#dir=false
    return ''
  }
  current_is_dir(){return this.#dir}
  list_dir_end(){this.#items=[];this.#index=0;this.#dir=false}
}

import {RefCounted} from './object.js'
import {markPacked} from './value.js'
import {UserFiles} from './files.js'
import {maxEncodedBytes,scriptBytes} from './compression.js'
import {parseZip,readEntry,zipName,type ZipEntry} from './zip-format.js'

export class ZIPReader extends RefCounted {
  readonly $kind='ZIPReader'
  readonly #files:UserFiles
  #entries:Map<string,ZipEntry>|null=null
  constructor(files=new UserFiles()){super();this.#files=files}
  open(path:string,source?:symbol){
    this.#entries=null
    try{
      const bytes=this.#files.readArchive(path,maxEncodedBytes,source)
      if(bytes)this.#entries=parseZip(bytes)
    }catch{return 1}
    return this.#entries?0:1
  }
  close(){
    if(!this.#entries)return 1
    this.#entries=null
    return 0
  }
  get_files(){return markPacked(this.#entries?[...this.#entries.keys()]:[],34)}
  #find(path:string,sensitive:boolean){
    if(!this.#entries||!zipName(path))return
    if(sensitive)return this.#entries.get(path)
    const lower=path.toLowerCase()
    for(const entry of this.#entries.values())if(entry.name.toLowerCase()===lower)return entry
  }
  file_exists(path:string,case_sensitive=true){return !!this.#find(path,case_sensitive)}
  read_file(path:string,case_sensitive=true){
    const file=this.#find(path,case_sensitive)
    return scriptBytes(file?readEntry(file):null)
  }
  get_compression_level(path:string,case_sensitive=true){
    const file=this.#find(path,case_sensitive)
    // minizip estimates the level from the two compression option bits.
    return file?[6,9,2,1][(file.flags>>1)&3]:-1
  }
}

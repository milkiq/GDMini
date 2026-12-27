import {RefCounted} from './object.js'
import {markPacked} from './value.js'
import {UserFiles} from './files.js'
import {var_to_str,VariantTextReader} from './variant-text.js'

type Wrap=(entries:Map<unknown,unknown>)=>unknown

export class ConfigFile extends RefCounted {
  readonly $kind='ConfigFile'
  readonly #sections=new Map<string,Map<string,unknown>>()
  readonly #files:UserFiles
  readonly #wrap?:Wrap
  constructor(files=new UserFiles(),wrap?:Wrap){super();this.#files=files;this.#wrap=wrap}
  clear(){this.#sections.clear()}
  set_value(section:string,key:string,value:unknown){
    if(value==null){this.erase_section_key(section,key);return}
    let entries=this.#sections.get(section)
    if(!entries){entries=new Map();this.#sections.set(section,entries)}
    entries.set(key,value)
  }
  get_value(section:string,key:string,fallback:unknown=null){return this.#sections.get(section)?.get(key)??fallback}
  has_section(section:string){return this.#sections.has(section)}
  has_section_key(section:string,key:string){return this.#sections.get(section)?.has(key)??false}
  get_sections(){
    const keys=Array.from(this.#sections.keys()).filter(k=>k!=='')
    if(this.#sections.has(''))keys.unshift('')
    return markPacked(keys,34)
  }
  get_section_keys(section:string){return markPacked(Array.from(this.#sections.get(section)?.keys()??[]),34)}
  erase_section(section:string){this.#sections.delete(section)}
  erase_section_key(section:string,key:string){
    const entries=this.#sections.get(section)
    if(entries?.delete(key)&&!entries.size)this.erase_section(section)
  }
  parse(text:string){
    try{
      new VariantTextReader(text,this.#wrap).config((section,key,value)=>this.set_value(section,key,value))
      return 0
    }catch{return 43}
  }
  load(path:string,declared=false){
    const file=declared?this.#files.openProject(path,1,true):this.#files.readFile(path)
    if(!file)return this.#files.get_open_error()
    const text=file.get_as_text()
    file.close()
    return this.parse(text)
  }
  #encode(escape:boolean){
    return this.get_sections().map(section=>{
      const name=escape?section.replace(/\]/g,'\\]'):section
      let out=section?'['+name+']\n\n':''
      for(const [key,value] of this.#sections.get(section)!){
        const field=/[^\x21-\x7e]|[=";\[\]]/.test(key)||!key?JSON.stringify(key):key
        out+=field+'='+var_to_str(value)+'\n'
      }
      return out
    }).join('\n')
  }
  encode_to_text(){return this.#encode(false)}
  save(path:string){
    if(!path.startsWith('user://'))return 10
    let text:string
    try{text=this.#encode(true)}catch{return 30}
    const file=this.#files.open(path,2)
    if(!file)return this.#files.get_open_error()
    const ok=file.store_string(text)
    file.close()
    return ok?0:13
  }
}

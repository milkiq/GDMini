import {UserFiles} from './files.js'
import {markPacked} from './value.js'
import {VariantTextReader,var_to_str,checkDataElements} from './variant-text.js'

// Every entry is linked from a ResourceSaver.save(typed_resource, literal)
// site. File contents cannot select a constructor, path or property setter.
type Script={resource_path:string,get_global_name():string,'new'():Instance}
type Instance=Record<string,unknown>&{get_script():unknown,resource_name:string,resource_path:string}
type Field=readonly [string,string]
export type ResourceSlot=readonly [string,string,readonly Field[]]
type Wrap=(map:Map<unknown,unknown>)=>unknown
type Schema={script:string,fields:ReadonlyMap<string,string>}

function parseTag(line:string,tag:string){
  if(!line.startsWith('['+tag+' ')||!line.endsWith(']'))throw Error('Expected '+tag)
  const fields=new Map<string,string>()
  let i=tag.length+2
  const pair=/([a-z_]+)=(?:"((?:[^"\\]|\\.)*)"|(\d+))\s*/gy
  while(i<line.length-1){
    pair.lastIndex=i
    const match=pair.exec(line)
    if(!match||fields.has(match[1]))throw Error('Invalid resource header')
    fields.set(match[1],match[2]===undefined?match[3]:JSON.parse('"'+match[2]+'"'))
    i=pair.lastIndex
  }
  return fields
}

function decode(text:string,schema:Schema,wrap?:Wrap){
  let start=0
  function line(){
    for(;;){
      const end=text.indexOf('\n',start)
      if(end<0)throw Error('Incomplete resource')
      const s=text.slice(start,end).trim()
      start=end+1
      if(s&&!s.startsWith(';'))return s
    }
  }
  const head=parseTag(line(),'gd_resource')
  if(head.get('type')!=='Resource'||head.get('format')!=='3')throw Error('Unsupported resource')
  const ref=parseTag(line(),'ext_resource')
  const id=ref.get('id')
  if(!id||ref.get('type')!=='Script'||ref.get('path')!==schema.script||line()!=='[resource]')throw Error('Unlinked resource')
  const fields=new Map<string,unknown>()
  const reader=new VariantTextReader(text.slice(start),wrap)
  reader.config((section,key,value)=>{
    if(section||fields.has(key))throw Error('Invalid resource field')
    if(key!=='script'){
      const type=key==='resource_name'?'String':schema.fields.get(key)
      if(!type)throw Error('Unlinked field')
      checkDataElements([value],[type])
    }
    fields.set(key,value)
  },id)
  if(fields.get('script')!==id)throw Error('Missing script')
  fields.delete('script')
  return fields
}

function encode(resource:Instance,schema:Schema,script:Script){
  if(resource.get_script()!==script)throw Error('Mismatched Resource script')
  const name=script.get_global_name()
  const scriptClass=name?' script_class='+JSON.stringify(name):''
  const lines=['[gd_resource type="Resource"'+scriptClass+' format=3]','',
    '[ext_resource type="Script" path='+JSON.stringify(schema.script)+' id="1_save"]','','[resource]']
  if(resource.resource_name)lines.push('resource_name = '+JSON.stringify(resource.resource_name))
  lines.push('script = ExtResource("1_save")')
  for(const [key,type] of schema.fields){
    const value=resource[key]
    checkDataElements([value],[type])
    lines.push(key+' = '+var_to_str(value,type))
  }
  return lines.join('\n')+'\n'
}

export class ResourceSaver {
  readonly #slots=new Map<string,Schema>()
  readonly #cache=new Map<string,Instance>()
  constructor(private readonly files=new UserFiles(),slots:readonly ResourceSlot[]=[],
              private readonly resolve:(key:string)=>unknown=()=>null,private readonly wrap?:Wrap){
    for(const [path,script,fields] of slots)this.#slots.set(path,{script,fields:new Map(fields)})
  }
  handles(path:string){return this.#slots.has(path)}
  has_cached(path:string){return this.#cache.has(path)}
  get_cached_ref(path:string){return this.#cache.get(path)??null}
  exists(path:string,hint=''){
    return (!hint||hint==='Resource')&&this.handles(path)&&(this.has_cached(path)||this.files.file_exists(path))
  }
  get_resource_type(path:string){return this.exists(path)?'Resource':''}
  get_dependencies(path:string){return markPacked(this.exists(path)?[this.#slots.get(path)!.script]:[],34)}
  save(resource:unknown,path:string,flags=0){
    const schema=this.#slots.get(path)
    if(!schema||(flags&~12)!==0)return 31
    let text:string
    try{text=encode(resource as Instance,schema,this.resolve(schema.script) as Script)}
    catch{return 30}
    // Complete validation and encoding before touching an existing save.
    try{
      const file=this.files.open(path,2)
      if(!file)return this.files.get_open_error()
      const ok=file.store_string(text)
      file.close()
      return ok?0:13
    }catch{return 13}
  }
  load(path:string,_hint='',mode=1){
    const schema=this.#slots.get(path)
    if(!schema||![0,1,3].includes(mode))return null
    if(mode===1&&this.#cache.has(path))return this.#cache.get(path)!
    try{
      const file=this.files.open(path,1)
      if(!file)return null
      const text=file.get_as_text()
      file.close()
      const fields=decode(text,schema,this.wrap)
      const script=this.resolve(schema.script) as Script
      const result=script.new()
      for(const [key,value] of fields)result[key]=value
      // IGNORE bypasses reuse, but Godot still sets the local resource path.
      result.resource_path=path
      if(mode===1)this.#cache.set(path,result)
      return result
    }catch{return null}
  }
}

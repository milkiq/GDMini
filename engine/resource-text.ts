import {typeNames} from './collection-tags.js'
import {base64Decode,base64Encode} from './bytes.js'
import {VariantTextReader,var_to_str} from './variant-text.js'
import {childType,entries,fieldType,maxNodes,maxValues,requireSave,
        type Definition,type Graph,type Schema,type Stored,type Wrap} from './resource-graph.js'

function tag(line:string,name:string,allowed:string[]){
  requireSave(line.startsWith('['+name+' ')&&line.endsWith(']'))
  const fields=new Map<string,string>()
  let i=name.length+2
  const pair=/([a-z_]+)=(?:"((?:[^"\\]|\\.)*)"|(\d+))\s*/gy
  while(i<line.length-1){
    pair.lastIndex=i
    const m=pair.exec(line)
    requireSave(m&&allowed.includes(m[1])&&!fields.has(m[1]))
    fields.set(m[1],m[2]===undefined?m[3]:JSON.parse('"'+m[2]+'"'))
    i=pair.lastIndex
  }
  return fields
}
function validId(id:string|undefined):id is string{return !!id&&/^[a-zA-Z0-9_]{1,96}$/.test(id)}

// Resource references have no meaning to str_to_var or ConfigFile. Consume
// them only here, and only where the linked field type calls for one.
class SaveText extends VariantTextReader {
  private readonly external=new Map<string,Definition>()
  private readonly local=new Map<string,Stored>()
  private remaining=maxValues
  override value(depth=0):unknown{
    requireSave(depth<=64&&--this.remaining>=0)
    this.space()
    if(this.match(/PackedByteArray\s*\(\s*(?=")/y)){
      const encoded=this.string(),bytes=base64Decode(encoded)
      requireSave(base64Encode(bytes)===encoded)
      this.need(')')
      return bytes
    }
    return super.value(depth)
  }
  private header(){this.space();return this.match(/\[[^\r\n]*\]/y).trim()}
  private reference(external:boolean){
    this.space()
    requireSave(this.match(external?/ExtResource/y:/SubResource/y))
    this.need('(')
    const id=this.string()
    this.need(')')
    return id
  }
  private link(){
    this.space()
    requireSave(--this.remaining>=0)
    if(this.match(/null/y))return null
    const node=this.local.get(this.reference(false))
    requireSave(node)
    return node
  }
  private field(type:string):unknown{
    const child=childType(type)
    if(!child)return this.value()
    const types=typeNames(type)
    if(!types.length)return this.link()
    const dict=types.length===2
    this.space()
    requireSave(this.match(dict?/Dictionary/y:/Array/y))
    this.need('[')
    if(dict){
      this.space()
      requireSave(this.match(/[\w]+/y)===types[0])
      this.need(',')
    }
    requireSave(this.external.get(this.reference(true))?.path===child)
    this.need(']');this.need('(');this.need(dict?'{':'[')
    const out=[],map=new Map()
    const end=dict?'}':']'
    while(!this.take(end)){
      if(dict){
        const key=this.value()
        requireSave(!map.has(key))
        this.need(':')
        map.set(key,this.link())
      }else out.push(this.link())
      if(!this.take(',')){this.need(end);break}
    }
    this.need(')')
    return dict?map:out
  }
  read(schema:Schema):Graph{
    const head=tag(this.header(),'gd_resource',['type','script_class','format','load_steps','uid'])
    requireSave(head.get('type')==='Resource'&&(head.get('format')==='3'||head.get('format')==='4')&&
      (!head.has('script_class')||head.get('script_class')===schema.root.script.get_global_name()))
    let next=this.header()
    const scripts=new Set<Definition>()
    while(next.startsWith('[ext_resource ')){
      const ref=tag(next,'ext_resource',['type','path','id','uid'])
      const id=ref.get('id'),type=schema.types.get(ref.get('path')??'')
      requireSave(ref.get('type')==='Script'&&validId(id)&&!this.external.has(id)&&type&&!scripts.has(type))
      this.external.set(id,type)
      scripts.add(type)
      next=this.header()
    }
    const nodes:Stored[]=[]
    for(;;){
      const root=next==='[resource]'
      let id=''
      if(!root){
        const sub=tag(next,'sub_resource',['type','id'])
        id=sub.get('id')??''
        requireSave(sub.get('type')==='Resource'&&validId(id)&&!this.local.has(id))
      }
      requireSave(nodes.length<maxNodes)
      let type:Definition|undefined
      const fields=new Map<string,unknown>()
      while(!this.done&&!(next=this.header())){
        const key=this.match(/[^=\r\n;\[\]]+/y).trim()
        requireSave(key&&!fields.has(key))
        this.need('=')
        if(key==='script'){
          requireSave(!type)
          type=this.external.get(this.reference(true))
          requireSave(type)
        }else fields.set(key,this.field(fieldType(type,key)))
      }
      requireSave(type)
      const node={id,type,fields}
      nodes.push(node)
      if(root){requireSave(!next&&this.done);break}
      this.local.set(id,node)
    }
    return {nodes,scripts:[...scripts]}
  }
}

export function readText(text:string,schema:Schema,wrap?:Wrap){
  requireSave(!text.includes('\0'))
  return new SaveText(text,wrap).read(schema)
}

export function writeText(graph:Graph,schema:Schema){
  const name=schema.root.script.get_global_name()
  const scriptClass=name?' script_class='+JSON.stringify(name):''
  let format=3
  const lines=['','']
  const ids=new Map<string,string>()
  for(const def of new Set([...graph.nodes.map(n=>n.type),...graph.scripts])){
    const id='"'+(ids.size+1)+'_save"'
    ids.set(def.path,'ExtResource('+id+')')
    lines.push('[ext_resource type="Script" path='+JSON.stringify(def.path)+' id='+id+']')
  }
  function link(v:unknown){return v===null?'null':'SubResource("'+(v as Stored).id+'")'}
  function field(value:unknown,type:string){
    if(type==='PackedByteArray'&&Array.isArray(value)&&value.length>64){
      format=4
      return 'PackedByteArray("'+base64Encode(value)+'")'
    }
    const child=childType(type)
    if(!child)return var_to_str(value,type)
    const types=typeNames(type)
    if(!types.length)return link(value)
    if(Array.isArray(value))return 'Array['+ids.get(child)+'](['+value.map(link).join(', ')+'])'
    const items=[...entries(value)].map(([k,v])=>var_to_str(k,types[0])+': '+link(v))
    return 'Dictionary['+types[0]+', '+ids.get(child)+']({'+items.join(', ')+'})'
  }
  for(const node of graph.nodes){
    lines.push('',node===graph.nodes[graph.nodes.length-1]?'[resource]':'[sub_resource type="Resource" id="'+node.id+'"]')
    if(node.fields.has('resource_name'))lines.push('resource_name = '+JSON.stringify(node.fields.get('resource_name')))
    lines.push('script = '+ids.get(node.type.path))
    for(const [key,value] of node.fields)if(key!=='resource_name')
      lines.push(key+' = '+field(value,fieldType(node.type,key)))
  }
  lines[0]='[gd_resource type="Resource"'+scriptClass+' format='+format+']'
  return lines.join('\n')+'\n'
}

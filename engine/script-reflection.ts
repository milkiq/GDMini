// Explicit script scope. A projected list is available only to a direct
// GDScript for-loop and contains the authorized members of this script.
// Constructor identity is established by the descriptor attached at link.
import {GDObject,alive} from './object.js'
import {dictionaryGet,dictionarySet} from './collections.js'

type Field={name:string,type:number}
type Descriptor={name:string,flags:number}
type Metadata=readonly [GDObject,readonly Field[],readonly Descriptor[],readonly string[]]

function copy(value:unknown):unknown{
  if(value===null||typeof value!=='object')return value
  if(Array.isArray(value))return value.map(copy)
  const map=new Map<string,unknown>()
  for(const [key,v] of Object.entries(value))map.set(key,copy(v))
  return map
}
function accepts(type:number,value:unknown){
  switch(type){
    case 0:return true
    case 1:return typeof value==='boolean'
    case 2:return Number.isSafeInteger(value)
    case 3:return typeof value==='number'
    case 4:case 21:case 22:return typeof value==='string'
    case 27:return value instanceof Map
    case 28:return Array.isArray(value)
    default:return false
  }
}

export class ScriptReflection{
  readonly #table=new Map<GDObject,Metadata>()
  constructor(rows:readonly Metadata[]){
    for(const row of rows)this.#table.set(row[0],row)
  }
  #script(receiver:unknown){
    if(!(receiver instanceof GDObject)||!receiver[alive])throw TypeError('Expected a live script object')
    const descriptor=receiver.get_script()
    const row=descriptor&&this.#table.get(descriptor)
    if(!row)throw TypeError('Receiver outside linked script metadata')
    return row
  }
  #field(receiver:unknown,key:unknown){
    const field=this.#script(receiver)[1].find(f=>f.name===key)
    if(!field)throw TypeError('Property outside declared scope')
    return field
  }
  readExpression(receiver:unknown,key:string):[boolean,unknown]{
    if(!(receiver instanceof GDObject)||!receiver[alive])return [false,null]
    const script=receiver.get_script()
    const metadata=script&&this.#table.get(script)
    if(!metadata||!metadata[1].some(field=>field.name===key))return [false,null]
    return [true,this.get(receiver,key)]
  }
  get(receiver:GDObject,key:unknown){
    if(receiver instanceof Map)return dictionaryGet(receiver,key)
    const field=this.#field(receiver,key)
    const value=Reflect.get(receiver,field.name)
    if(!accepts(field.type,value))throw TypeError('Incompatible property result')
    return value
  }
  set(receiver:GDObject,key:unknown,value:unknown){
    if(receiver instanceof Map)return dictionarySet(receiver,key,value)
    const field=this.#field(receiver,key)
    if(!accepts(field.type,value)||!Reflect.set(receiver,field.name,value))
      throw TypeError('Incompatible or read-only script property')
    return null
  }
  properties(receiver:GDObject){return this.#script(receiver)[1].map(copy)}
  methods(receiver:GDObject){return this.#script(receiver)[2].map(copy)}
  hasSignal(receiver:GDObject,key:unknown){
    if(typeof key!=='string')throw TypeError('Expected a signal name')
    return this.#script(receiver)[3].includes(key)
  }
}

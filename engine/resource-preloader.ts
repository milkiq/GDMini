import {Node} from './tree.js'
import {ResourceParent} from './resource.js'
import {markPacked} from './value.js'

type Asset=InstanceType<typeof ResourceParent>&{readonly resource_path:string}
function resource(value:unknown):value is Asset {
  return value instanceof ResourceParent&&'resource_path' in value
}
// The scene property stores sorted names. The script API enumerates insertion
// order and returns a fresh list, with shared resource identities.
function order(a:string,b:string){
  for(let i=0;i<a.length&&i<b.length;){
    const x=a.codePointAt(i)!,y=b.codePointAt(i)!
    if(x!==y)return x-y
    i+=x>0xffff?2:1
  }
  return a.length-b.length
}
export class ResourcePreloader extends Node {
  readonly $kind='ResourcePreloader'
  readonly #entries=new Map<string,Asset>()
  constructor(){super();this.name='ResourcePreloader'}
  get resources():[string[],Asset[]]{
    const names=this.get_resource_list().sort(order)
    return [names,names.map(name=>this.#entries.get(name)!)]
  }
  set resources(value:[string[],Asset[]]){
    if(!Array.isArray(value)||value.length!==2)throw TypeError('Invalid ResourcePreloader table')
    const [names,assets]=value
    if(!Array.isArray(names)||!Array.isArray(assets)||names.length!==assets.length)
      throw TypeError('Mismatched ResourcePreloader entries')
    for(let i=0;i<names.length;i++){
      if(typeof names[i]!=='string'||!resource(assets[i]))throw TypeError('Invalid ResourcePreloader entry')
    }
    this.#entries.clear()
    for(let i=0;i<names.length;i++)this.#entries.set(names[i],assets[i])
  }
  add_resource(name:string,value:Asset){
    if(typeof name!=='string'||!resource(value))return
    let key=name
    for(let i=2;this.#entries.has(key);i++)key=name+' '+i
    this.#entries.set(key,value)
  }
  remove_resource(name:string){this.#entries.delete(name)}
  rename_resource(name:string,newname:string){
    const value=this.#entries.get(name)
    if(!value||typeof newname!=='string')return
    this.#entries.delete(name)
    this.add_resource(newname,value)
  }
  has_resource(name:string){return this.#entries.has(name)}
  get_resource(name:string){return this.#entries.get(name)??null}
  get_resource_list(){return markPacked([...this.#entries.keys()],34)}
}

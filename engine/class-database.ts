import {markPacked} from './value.js'
import {describeSignals,type SignalSpec} from './member-info.js'

type Entry={
  parent?:string;construct?:boolean;methods?:Record<string,number>;signals?:SignalSpec[]
  properties?:Record<string,[string,string]>;constants?:Record<string,number>
  enums?:Record<string,[boolean,string[]]>
}
export type ClassTable=Readonly<Record<string,Entry>>
type Wrap=(items:Map<string,unknown>)=>unknown
function field<T>(map:Readonly<Record<string,T>>|undefined,key:string){
  return map&&Object.prototype.hasOwnProperty.call(map,key)?map[key]:undefined
}
const list=(items:string[])=>markPacked(items,34)

// Only passive metadata from the exporter is searchable here. In particular,
// no script-provided class or member name is resolved on a JS prototype.
export class ClassDB {
  readonly #table:ClassTable
  readonly #wrap:Wrap
  constructor(table:ClassTable={},wrap:Wrap=items=>items){this.#table=table;this.#wrap=wrap}
  *#parents(name:string,own=false):Generator<Entry>{
    let info=field(this.#table,name)
    while(info){
      yield info
      if(own||!info.parent)break
      info=field(this.#table,info.parent)
    }
  }
  get_class_list(){return list(Object.keys(this.#table))}
  get_inheriters_from_class(name:string){
    return list(Object.keys(this.#table).filter(key=>key!==name&&this.is_parent_class(key,name)))
  }
  get_parent_class(name:string){return field(this.#table,name)?.parent??''}
  class_exists(name:string){return !!field(this.#table,name)}
  is_class_exposed(name:string){return this.class_exists(name)}
  is_class_enabled(name:string){return this.class_exists(name)}
  can_instantiate(name:string){return !!field(this.#table,name)?.construct}
  class_get_api_type(name:string){return this.class_exists(name)?0:4}
  is_parent_class(name:string,parent:string){
    const test=field(this.#table,parent)
    if(test)for(const info of this.#parents(name))if(info===test)return true
    return false
  }
  #argc(name:string,key:string,own:boolean){
    for(const row of this.#parents(name,own)){
      const count=field(row.methods,key)
      if(count!==undefined)return count
    }
    return undefined
  }
  class_has_method(name:string,key:string,own=false){return this.#argc(name,key,own)!==undefined}
  class_get_method_argument_count(name:string,key:string,own=false){return this.#argc(name,key,own)??0}
  #accessor(name:string,key:string,i:number){
    for(const row of this.#parents(name)){
      const pair=field(row.properties,key)
      if(pair)return pair[i]
    }
    return ''
  }
  class_get_property_getter(name:string,key:string){return this.#accessor(name,key,0)}
  class_get_property_setter(name:string,key:string){return this.#accessor(name,key,1)}
  #signal(name:string,key:string){
    for(const row of this.#parents(name)){
      const signal=row.signals?.find(item=>item[0]===key)
      if(signal)return signal
    }
    return undefined
  }
  class_has_signal(name:string,key:string){return !!this.#signal(name,key)}
  class_get_signal(name:string,key:string){
    const signal=this.#signal(name,key)
    return signal?describeSignals({},[signal],this.#wrap)[0]:this.#wrap(new Map())
  }
  class_get_signal_list(name:string,own=false){
    const rows=[...this.#parents(name,own)].reverse()
    return describeSignals({},rows.flatMap(row=>row.signals??[]),this.#wrap)
  }
  #constant(name:string,key:string){
    for(const row of this.#parents(name)){
      const value=field(row.constants,key)
      if(value!==undefined)return value
    }
    return undefined
  }
  class_has_integer_constant(name:string,key:string){return this.#constant(name,key)!==undefined}
  class_get_integer_constant(name:string,key:string){return this.#constant(name,key)??0}
  class_get_integer_constant_list(name:string,own=false){
    return list([...this.#parents(name,own)].flatMap(row=>Object.keys(row.constants??{})))
  }
  #enum(name:string,key:string,own:boolean){
    for(const row of this.#parents(name,own)){
      const entry=field(row.enums,key)
      if(entry)return entry
    }
    return undefined
  }
  class_has_enum(name:string,key:string,own=false){return !!this.#enum(name,key,own)}
  class_get_enum_list(name:string,own=false){
    return list([...this.#parents(name,own)].flatMap(row=>Object.keys(row.enums??{})))
  }
  class_get_enum_constants(name:string,key:string,own=false){return list([...(this.#enum(name,key,own)?.[1]??[])])}
  class_get_integer_constant_enum(name:string,key:string,own=false){
    for(const row of this.#parents(name,own))
      for(const [label,entry] of Object.entries(row.enums??{}))if(entry[1].includes(key))return label
    return ''
  }
  is_class_enum_bitfield(name:string,key:string,own=false){return this.#enum(name,key,own)?.[0]??false}
}

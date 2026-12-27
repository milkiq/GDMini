import {Color,Vector2,Vector2i,Vector3,markPacked} from './value.js'

type Value=string|boolean|number|readonly number[]|readonly string[]
type Setting=readonly [string,string,Value,readonly (readonly [string,Value])[]]
export type PublicSettings=readonly Setting[]

// Never return a reference to the linked configuration. Packed arrays use
// copy-on-write in Godot, and Colors and vectors have value semantics.
function materialize(kind:string,value:Value){
  const v=value as readonly number[]
  switch(kind){
    case 'Vector2':return new Vector2(v[0],v[1])
    case 'Vector2i':return new Vector2i(v[0],v[1])
    case 'Vector3':return new Vector3(v[0],v[1],v[2])
    case 'Color':return new Color(v[0],v[1],v[2],v[3])
    case 'PackedStringArray':return markPacked([...(value as readonly string[])],34)
    default:return value
  }
}

export class ProjectValues {
  readonly #entries=new Map<string,Setting>()
  readonly #features:readonly string[]
  constructor(settings:PublicSettings=[],features:readonly string[]=['web']){
    for(const row of settings)this.#entries.set(row[0],row)
    this.#features=[...features,'template','template_release','release','single']
  }
  has_setting(key:string){return this.#entries.has(key)}
  get_setting(key:string,otherwise:unknown=null):unknown{
    const row=this.#entries.get(key)
    return row?materialize(row[1],row[2]):otherwise
  }
  get_setting_with_override(key:string){
    return this.get_setting_with_override_and_custom_features(key,this.#features)
  }
  get_setting_with_override_and_custom_features(key:string,features:readonly string[]):unknown{
    const row=this.#entries.get(key)
    if(row)for(const [feature,value] of row[3])if(features.includes(feature))return materialize(row[1],value)
    return this.get_setting(key)
  }
}

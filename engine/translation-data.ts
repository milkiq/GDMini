import {Resource} from './resource.js'
import {markPacked} from './value.js'
import {evaluate,splitLocale,type Rule} from './locale-core.js'
import {parsePluralRule,pluralRules} from './locale-rules.js'

// Keep the ordered keys distinct even when the two strings contain the
// gettext context separator. Only get_message_list flattens them.
type Entry={context:string,key:string,forms:readonly string[]}
function id(key:string,context:string){return context.length+':'+context+key}

export class Translation extends Resource {
  readonly #rows=new Map<string,Entry>()
  #locale='en'
  #override=''
  #rule?:Rule
  #optimized=false
  constructor(path='',locale='en',pairs:readonly (readonly [string,string,string])[]=[]){
    super(path)
    this.locale=locale
    for(const [context,key,value] of pairs)this.add_message(key,value,context)
  }
  static catalog(path:string,locale:string,messages:ReadonlyMap<string,string|readonly string[]>,rule?:Rule,override=''){
    const table=new Translation(path,locale)
    for(const [qualified,value] of messages){
      const split=qualified.indexOf('\u0004')
      table.add_plural_message(qualified.slice(split+1),typeof value==='string'?[value]:value,
        split<0?'':qualified.slice(0,split))
    }
    table.#override=override
    table.#rule=rule
    table.#optimized=rule===undefined
    return table
  }
  get locale(){return this.#locale}
  set locale(value:string){
    this.#locale=splitLocale(value).filter(Boolean).join('_')
    if(!this.#override)this.#rule=undefined
  }
  set_locale(value:string){this.locale=value}
  get_locale(){return this.locale}
  get plural_rules_override(){return this.#override}
  set plural_rules_override(value:string){this.#override=value;this.#rule=undefined}
  get_plural_rules_override(){return this.#override}
  set_plural_rules_override(value:string){this.plural_rules_override=value}
  get_message_count(){return this.#optimized?0:this.#rows.size}
  get_message_list(){
    const keys:string[]=[]
    if(!this.#optimized)for(const {context,key} of this.#rows.values())keys.push(context?context+'\u0004'+key:key)
    return markPacked(keys,34)
  }
  get_translated_message_list(){
    const values:string[]=[]
    for(const row of this.#rows.values())for(const value of row.forms)values.push(value)
    return markPacked(values,34)
  }
  add_message(key:string,value:string,context=''){this.add_plural_message(key,[value],context)}
  add_plural_message(key:string,forms:readonly string[],context=''){
    if(!this.#optimized&&forms.length)this.#rows.set(id(key,context),{context,key,forms:[...forms]})
  }
  erase_message(key:string,context=''){if(!this.#optimized)this.#rows.delete(id(key,context))}
  get_message(key:string,context=''){
    return this.#rows.get(id(key,this.#optimized?'':context))?.forms[0]??''
  }
  get_plural_message(key:string,_plural:string,n:number,context=''){
    if(this.#optimized)return this.get_message(key)
    if(n<0)return ''
    const row=this.#rows.get(id(key,context))
    if(!row)return ''
    this.#rule??=parsePluralRule(this.#override)??parsePluralRule(pluralRules(this.#locale))??['!=','n',1]
    return row.forms[evaluate(this.#rule,n)]??''
  }
}

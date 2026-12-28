import {typedArray} from './collection-tags.js'
import {markPacked} from './value.js'
import {Translation} from './translation-data.js'
import {splitLocale,evaluate,type Rule} from './locale-core.js'
import {pluralRules} from './locale-rules.js'

declare const GDMINI_RUNTIME_TRANSLATIONS:boolean
type Message=string|readonly string[]
type Table={locale:string;path:string;rule?:Rule;override?:string;messages:ReadonlyMap<string,Message>;resource?:Translation}
export interface LocaleCatalog{
  locale:string
  path:string
  messages:readonly (readonly [string,Message])[]
  rule?:Rule
  override?:string
}

export class TranslationServer{
  #locale:string
  readonly #tables:Table[]
  #active:readonly Table[]
  onChanged?:()=>void
  constructor(language='en',private readonly fallback='en',catalogs:readonly LocaleCatalog[]=[]){
    this.#tables=catalogs.map(({locale,path,messages,rule,override})=>({locale,path,rule,override,messages:new Map(messages)}))
    this.#locale=this.standardize_locale(language||'en')
    this.#active=this.#select()
  }
  standardize_locale(locale:string,add_defaults=false){
    return splitLocale(locale,add_defaults).filter(Boolean).join('_')
  }
  compare_locales(a:string,b:string){
    if(a===b)return 10
    const [la,sa,ra]=splitLocale(a,true),[lb,sb,rb]=splitLocale(b,true)
    if(la!==lb)return 0
    if(sa===sb&&ra===rb)return 10
    return 5+(sa&&sb?(sa===sb?1:-1):0)+(ra&&rb?(ra===rb?1:-1):0)
  }
  #rank(locale:string){
    return this.#tables.map((table,i)=>({table,i,score:this.compare_locales(locale,table.locale)}))
      .filter(t=>t.score>0)
      // Godot takes the first exact hit, but the last equal partial hit.
      .sort((a,b)=>b.score-a.score||(a.score===10?a.i-b.i:b.i-a.i))
  }
  #select(){
    const order=this.#rank(this.#locale)
    if(this.fallback.length>=2&&this.fallback!==this.#locale)order.push(...this.#rank(this.fallback))
    return Array.from(new Set(order.map(t=>t.table)))
  }
  set_locale(locale:string){
    if(!locale)return
    const next=this.standardize_locale(locale)
    if(next===this.#locale)return
    this.#locale=next
    this.#active=this.#select()
    this.onChanged?.()
  }
  get_locale(){return this.#locale}
  #refresh(){
    if(typeof GDMINI_RUNTIME_TRANSLATIONS==='undefined'||GDMINI_RUNTIME_TRANSLATIONS){
      let dirty=false
      for(const table of this.#tables)if(table.resource&&table.resource.locale!==table.locale){
        table.locale=table.resource.locale
        dirty=true
      }
      if(dirty)this.#active=this.#select()
    }
  }
  #resource(table:Table){
    if(typeof GDMINI_RUNTIME_TRANSLATIONS==='undefined'||GDMINI_RUNTIME_TRANSLATIONS)
      return table.resource??=Translation.catalog(table.path,table.locale,table.messages,table.rule,table.override)
    throw Error('Runtime translations are not linked')
  }
  add_translation(resource:Translation){
    if(typeof GDMINI_RUNTIME_TRANSLATIONS==='undefined'||GDMINI_RUNTIME_TRANSLATIONS){
      if(!(resource instanceof Translation)||this.has_translation(resource))return
      this.#tables.push({locale:resource.locale,path:resource.resource_path,messages:new Map(),resource})
      this.#active=this.#select()
    }
  }
  remove_translation(resource:Translation){
    const index=this.#tables.findIndex(table=>table.resource===resource)
    if(index<0)return
    // Godot uses HashSet, which fills the removed slot from the tail.
    const last=this.#tables.pop()!
    if(index<this.#tables.length)this.#tables[index]=last
    this.#active=this.#select()
  }
  clear(){this.#tables.length=0;this.#active=[]}
  has_translation(resource:Translation){return !!resource&&this.#tables.some(table=>table.resource===resource)}
  get_translation_object(locale:string){
    this.#refresh()
    const best=this.#rank(locale)[0]
    return best?this.#resource(best.table):null
  }
  get_translations(){return typedArray(this.#tables.map(t=>this.#resource(t)),'Translation')}
  find_translations(locale:string,exact:boolean){
    this.#refresh()
    const found=this.#tables.filter(t=>exact?t.locale===locale:this.compare_locales(locale,t.locale)>0)
    return typedArray(found.map(t=>this.#resource(t)),'Translation')
  }
  get_plural_rules(locale:string){
    if(typeof GDMINI_RUNTIME_TRANSLATIONS==='undefined'||GDMINI_RUNTIME_TRANSLATIONS)return pluralRules(locale)
    return ''
  }
  get_tool_locale(){
    this.#refresh()
    const best=this.#rank(this.#locale)[0]
    return best?.score===10?this.#locale:best?.table.locale??this.fallback
  }
  get_loaded_locales(){
    this.#refresh()
    return markPacked(Array.from(new Set(this.#tables.map(t=>t.locale))),34)
  }
  has_translation_for_locale(locale:string,exact:boolean){
    this.#refresh()
    return this.#tables.some(t=>exact?t.locale===locale:this.compare_locales(locale,t.locale)!==0)
  }
  #lookup(key:string,context:string,n?:number){
    this.#refresh()
    const qualified=context?context+'\u0004'+key:key
    for(const table of this.#active){
      if(typeof GDMINI_RUNTIME_TRANSLATIONS==='undefined'||GDMINI_RUNTIME_TRANSLATIONS){
        if(table.resource){
          const value=n===undefined?table.resource.get_message(key,context):table.resource.get_plural_message(key,'',n,context)
          if(value)return value
          continue
        }
      }
      // OptimizedTranslation ignores context and uses a single form.
      const compressed=table.rule===undefined
      const forms=table.messages.get(compressed?key:qualified)
      if(!forms)continue
      const index=n===undefined||compressed?0:n<0?-1:evaluate(table.rule!,n)
      const result=typeof forms==='string'?(index===0?forms:''):forms[index]
      if(result)return result
    }
    return ''
  }
  translate(message:string,context=''){return this.#lookup(message,context)||message}
  translate_plural(message:string,plural:string,n:number,context=''){
    return this.#lookup(message,context,n)||(n===1?message:plural)
  }
}

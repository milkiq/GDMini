import {typedArray} from './collection-tags.js'
import {markPacked} from './value.js'
import {Translation} from './translation-data.js'
import {RefCounted} from './object.js'
import {languages,scripts,countries} from './locale-names.js'
import {numeralSystems} from './locale-numerals.js'
declare const GDMINI_LOCALE_NAMES:boolean
declare const GDMINI_LOCALE_NUMBERS:boolean
import {previewText,type PseudoConfig} from './pseudolocalization.js'
declare const GDMINI_TRANSLATION_DOMAINS:boolean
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

class TranslationTables{
  #locale:string
  readonly #tables:Table[]
  #active:readonly Table[]
  onChanged?:()=>void
  constructor(language='en',readonly fallback='en',catalogs:readonly LocaleCatalog[]=[]){
    this.#tables=catalogs.map(({locale,path,messages,rule,override})=>({locale,path,rule,override,messages:new Map(messages)}))
    this.#locale=this.standardize_locale(language||'en')
    this.#active=this.#select()
  }
  standardize_locale(locale:string,add_defaults=false){
    return splitLocale(locale,add_defaults).filter(Boolean).join('_')
  }
  compare_locales(a:string,b:string){
    if(a===b)return 10
    const [la,sa,ra,va]=splitLocale(a,true),[lb,sb,rb,vb]=splitLocale(b,true)
    if(la!==lb)return 0
    if(sa===sb&&ra===rb&&va===vb)return 10
    return 5+(sa&&sb?(sa===sb?1:-1):0)+(ra&&rb?(ra===rb?1:-1):0)+(va&&vb?(va===vb?1:-1):0)
  }
  #rank(locale:string){
    return this.#tables.map((table,i)=>({table,i,score:this.compare_locales(locale,table.locale)}))
      .filter(t=>t.score>0)
      // Godot takes the first exact hit, but the last equal partial hit.
      .sort((a,b)=>b.score-a.score||(a.score===10?a.i-b.i:b.i-a.i))
  }
  #select(locale=this.#locale){
    const order=this.#rank(locale)
    if(this.fallback.length>=2&&this.fallback!==locale)order.push(...this.#rank(this.fallback))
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
  lookup(key:string,context:string,n?:number,locale=this.#locale){
    this.#refresh()
    const qualified=context?context+'\u0004'+key:key
    for(const table of locale===this.#locale?this.#active:this.#select(locale)){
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
  translate(message:string,context=''){return this.lookup(message,context)||message}
  translate_plural(message:string,plural:string,n:number,context=''){
    return this.lookup(message,context,n)||(n===1?message:plural)
  }
}

function displayName(table:Readonly<Record<string,string>>,code:string){
  return Object.prototype.hasOwnProperty.call(table,code)?table[code]:code
}
class NamedLocales extends TranslationTables {
  get_all_languages(){return markPacked(Object.keys(languages),34)}
  get_all_scripts(){return markPacked(Object.keys(scripts),34)}
  get_all_countries(){return markPacked(Object.keys(countries),34)}
  get_language_name(code:string){return displayName(languages,code)}
  get_script_name(code:string){return displayName(scripts,code)}
  get_country_name(code:string){return displayName(countries,code)}
  get_locale_name(locale:string){
    const [lang,script,region]=splitLocale(locale)
    return this.get_language_name(lang)+(script?' ('+this.get_script_name(script)+')':'')+
      (region?', '+this.get_country_name(region):'')
  }
}
const NameBase=(typeof GDMINI_LOCALE_NAMES==='undefined'||GDMINI_LOCALE_NAMES?
  NamedLocales:TranslationTables) as typeof NamedLocales

function numeral(locale:string){
  if(!locale||locale.includes(' '))return undefined
  return numeralSystems.find(([names])=>(' '+names+' ').includes(' '+locale+' '))
}
class NumericLocales extends NameBase {
  format_number(text:string,locale:string){
    const system=numeral(locale)
    if(!system)return text
    const [,symbols,,lower,upper]=system,digits=Array.from(symbols)
    return text.replace(/e/g,lower).replace(/E/g,upper)
      .replace(/[0-9.,]/g,c=>digits[c==='.'||c===','?10:Number(c)])
  }
  parse_number(text:string,locale:string){
    const system=numeral(locale)
    if(!system)return text
    const [,symbols,,lower,upper]=system,digits=Array.from(symbols)
    const result=text.split(lower).join('e').split(upper).join('E')
    return Array.from(result,c=>{
      const i=digits.indexOf(c)
      return i<0?c:i===10?'.':String(i)
    }).join('')
  }
  get_percent_sign(locale:string){return numeral(locale)?.[2]??'%'}
}
const NumberBase=(typeof GDMINI_LOCALE_NUMBERS==='undefined'||GDMINI_LOCALE_NUMBERS?
  NumericLocales:NameBase) as typeof NumericLocales

export class TranslationDomain extends RefCounted {
  readonly $kind='TranslationDomain'
  readonly #server:TranslationTables
  readonly #tables:TranslationTables
  #locale=''
  enabled=true
  pseudolocalization_enabled=false
  pseudolocalization_accents_enabled=true
  pseudolocalization_double_vowels_enabled=false
  pseudolocalization_fake_bidi_enabled=false
  pseudolocalization_override_enabled=false
  pseudolocalization_skip_placeholders_enabled=true
  pseudolocalization_prefix='['
  pseudolocalization_suffix=']'
  #ratio=0
  constructor(server:TranslationTables,main=false){
    super()
    this.#server=server
    this.#tables=main?server:new TranslationTables(server.get_locale(),server.fallback)
  }
  get_class(){return 'TranslationDomain'}
  get_locale_override(){return this.#locale}
  set_locale_override(locale:string){this.#locale=locale?this.#server.standardize_locale(locale):''}
  is_enabled(){return this.enabled}
  set_enabled(value:boolean){this.enabled=value}
  get_translation_object(locale:string){return this.#tables.get_translation_object(locale)}
  add_translation(resource:Translation){this.#tables.add_translation(resource)}
  remove_translation(resource:Translation){this.#tables.remove_translation(resource)}
  clear(){this.#tables.clear()}
  get_translations(){return this.#tables.get_translations()}
  has_translation_for_locale(locale:string,exact:boolean){return this.#tables.has_translation_for_locale(locale,exact)}
  has_translation(resource:Translation){return this.#tables.has_translation(resource)}
  find_translations(locale:string,exact:boolean){return this.#tables.find_translations(locale,exact)}
  translate(message:string,context=''){
    if(!this.enabled)return message
    const text=this.#tables.lookup(message,context,undefined,this.#locale||this.#server.get_locale())||message
    return this.pseudolocalization_enabled?this.pseudolocalize(text):text
  }
  translate_plural(message:string,plural:string,n:number,context=''){
    // The 4.8 plural path does not run the preview filter.
    return (this.enabled&&this.#tables.lookup(message,context,n,this.#locale||this.#server.get_locale()))||
      (n===1?message:plural)
  }
  get pseudolocalization_expansion_ratio(){return this.#ratio}
  set pseudolocalization_expansion_ratio(value:number){this.#ratio=Math.fround(value)}
  is_pseudolocalization_enabled(){return this.pseudolocalization_enabled}
  set_pseudolocalization_enabled(value:boolean){this.pseudolocalization_enabled=value}
  is_pseudolocalization_accents_enabled(){return this.pseudolocalization_accents_enabled}
  set_pseudolocalization_accents_enabled(value:boolean){this.pseudolocalization_accents_enabled=value}
  is_pseudolocalization_double_vowels_enabled(){return this.pseudolocalization_double_vowels_enabled}
  set_pseudolocalization_double_vowels_enabled(value:boolean){this.pseudolocalization_double_vowels_enabled=value}
  is_pseudolocalization_fake_bidi_enabled(){return this.pseudolocalization_fake_bidi_enabled}
  set_pseudolocalization_fake_bidi_enabled(value:boolean){this.pseudolocalization_fake_bidi_enabled=value}
  is_pseudolocalization_override_enabled(){return this.pseudolocalization_override_enabled}
  set_pseudolocalization_override_enabled(value:boolean){this.pseudolocalization_override_enabled=value}
  is_pseudolocalization_skip_placeholders_enabled(){return this.pseudolocalization_skip_placeholders_enabled}
  set_pseudolocalization_skip_placeholders_enabled(value:boolean){this.pseudolocalization_skip_placeholders_enabled=value}
  get_pseudolocalization_expansion_ratio(){return this.pseudolocalization_expansion_ratio}
  set_pseudolocalization_expansion_ratio(value:number){this.pseudolocalization_expansion_ratio=value}
  get_pseudolocalization_prefix(){return this.pseudolocalization_prefix}
  set_pseudolocalization_prefix(value:string){this.pseudolocalization_prefix=value}
  get_pseudolocalization_suffix(){return this.pseudolocalization_suffix}
  set_pseudolocalization_suffix(value:string){this.pseudolocalization_suffix=value}
  pseudolocalize(text:string){
    return previewText(text,{
      use_pseudolocalization:this.pseudolocalization_enabled,
      replace_with_accents:this.pseudolocalization_accents_enabled,
      double_vowels:this.pseudolocalization_double_vowels_enabled,
      fake_bidi:this.pseudolocalization_fake_bidi_enabled,
      override:this.pseudolocalization_override_enabled,
      skip_placeholders:this.pseudolocalization_skip_placeholders_enabled,
      expansion_ratio:this.#ratio,prefix:this.pseudolocalization_prefix,suffix:this.pseudolocalization_suffix
    })
  }
}

// The empty domain is another handle on the project's catalog. Removing a
// custom name leaves existing references alive until their scripts drop them.
class DomainServer extends NumberBase {
  readonly #main:TranslationDomain=new TranslationDomain(this,true)
  readonly #domains=new Map<string,TranslationDomain>()
  constructor(language='en',fallback='en',catalogs:readonly LocaleCatalog[]=[],private readonly preview:PseudoConfig={}){
    super(language,fallback,catalogs)
    this.#main.pseudolocalization_enabled=preview.use_pseudolocalization??false
    this.#configure()
  }
  has_domain(name:string){return name===''||this.#domains.has(name)}
  get_or_add_domain(name:string){
    if(name==='')return this.#main
    let domain=this.#domains.get(name)
    if(!domain){domain=new TranslationDomain(this);this.#domains.set(name,domain)}
    return domain
  }
  remove_domain(name:string){this.#domains.delete(name)}
  translate(message:string,context=''):string{return this.#main.translate(message,context)}
  translate_plural(message:string,plural:string,n:number,context=''):string{return this.#main.translate_plural(message,plural,n,context)}
  get pseudolocalization_enabled(){return this.#main.pseudolocalization_enabled}
  set pseudolocalization_enabled(value:boolean){
    this.#main.pseudolocalization_enabled=value
    this.onChanged?.()
  }
  is_pseudolocalization_enabled(){return this.pseudolocalization_enabled}
  set_pseudolocalization_enabled(value:boolean){this.pseudolocalization_enabled=value}
  pseudolocalize(text:string){return this.#main.pseudolocalize(text)}
  #configure(){
    const main=this.#main,config=this.preview
    main.pseudolocalization_accents_enabled=config.replace_with_accents??true
    main.pseudolocalization_double_vowels_enabled=config.double_vowels??false
    main.pseudolocalization_fake_bidi_enabled=config.fake_bidi??false
    main.pseudolocalization_override_enabled=config.override??false
    main.pseudolocalization_skip_placeholders_enabled=config.skip_placeholders??true
    main.pseudolocalization_expansion_ratio=config.expansion_ratio??0
    main.pseudolocalization_prefix=config.prefix??'['
    main.pseudolocalization_suffix=config.suffix??']'
  }
  reload_pseudolocalization(){this.#configure();this.onChanged?.()}
}
export const TranslationServer=(typeof GDMINI_TRANSLATION_DOMAINS==='undefined'||GDMINI_TRANSLATION_DOMAINS?
  DomainServer:NumberBase) as typeof DomainServer
export type TranslationServer=InstanceType<typeof TranslationServer>

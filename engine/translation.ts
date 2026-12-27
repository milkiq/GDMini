// Catalogs are exported from the imported Godot resource. Gettext formulas
// arrive as a validated expression tree. No project string becomes JS.
type Rule=number|'n'|readonly [string,Rule,Rule?,Rule?]
type Message=string|readonly string[]
type Table={locale:string;rule?:Rule;messages:ReadonlyMap<string,Message>}
export interface LocaleCatalog{
  locale:string
  path:string
  messages:readonly (readonly [string,Message])[]
  rule?:Rule
}

function evaluate(rule:Rule,n:number):number{
  if(typeof rule==='number')return rule
  if(rule==='n')return n
  const [op,x,y,z]=rule,a=evaluate(x,n)
  if(op==='?')return evaluate(a?y!:z!,n)
  if(op==='!')return Number(!a)
  if(y===undefined)return op==='-'?-a:a
  if(op==='&&')return Number(!!a&&!!evaluate(y,n))
  if(op==='||')return Number(!!a||!!evaluate(y,n))
  const b=evaluate(y,n)
  switch(op){
    case '==':return Number(a===b)
    case '!=':return Number(a!==b)
    case '<':return Number(a<b)
    case '<=':return Number(a<=b)
    case '>':return Number(a>b)
    case '>=':return Number(a>=b)
    case '%':return a%b
    case '/':return Math.trunc(a/b)
    case '*':return a*b
    case '+':return a+b
    case '-':return a-b
    default:throw TypeError('Unknown plural expression')
  }
}
// Ambiguous writing systems as reported by Godot 4.8 standardize_locale.
// An empty region matches the first row for the language. A default
// country is only inferred when Godot also chooses one for this script.
const writingSystems:readonly (readonly [string,string,string,string?])[]=[
  ['az','Latn','AZ'],['az','Arab','IR'],['bs','Latn','BA'],
  ['ff','Latn','BF CM GH GM GN GW LR MR NE NG SL SN'],
  ['pa','Arab','PK','PK'],['pa','Guru','IN','IN'],
  ['sd','Arab','PK','PK'],['sd','Deva','IN','IN'],['shi','Tfng','MA'],
  ['sr','Cyrl','BA RS XK'],['sr','Latn','ME'],['uz','Latn','UZ'],['uz','Arab','AF','AF'],
  ['vai','Vaii','LR'],['yue','Hans','CN','CN'],['yue','Hant','HK','HK'],
  ['zh','Hans','CN SG','CN'],['zh','Hant','TW HK MO','TW']
]
function splitLocale(locale:string,defaults=false){
  const [base,extra='']=locale.replace(/-/g,'_').split('@')
  const [language,a='',b='']=base.split('_')
  let script=/^[A-Z][a-z]{3}$/.test(a)?a:''
  let region=/^[A-Z]{2}$/.test(b)?b:/^[A-Z]{2}$/.test(a)?a:''
  const lang=language==='iw'?'he':language==='in'?'id':language==='no'?'nb':language
  region=region==='UK'?'GB':region==='BU'?'MM':region==='KV'?'XK':region==='TP'?'TL':region
  for(const option of extra.toLowerCase().split(';')){
    if(option==='latin'){script='Latn';break}
    if(option==='cyrillic'){script='Cyrl';break}
    if(option==='devanagari'){script='Deva';break}
  }
  if(defaults){
    for(const [language,tag,regions,defaultRegion] of writingSystems){
      if(language!==lang)continue
      if(!script&&(!region||regions.split(' ').includes(region)))script=tag
      if(!region&&script===tag&&defaultRegion)region=defaultRegion
    }
  }
  return [lang,script,region]
}

export class TranslationServer{
  #locale:string
  readonly #tables:readonly Table[]
  #active:readonly Table[]
  onChanged?:()=>void
  constructor(language='en',private readonly fallback='en',catalogs:readonly LocaleCatalog[]=[]){
    this.#tables=catalogs.map(({locale,messages,rule})=>({locale,rule,messages:new Map(messages)}))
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
  get_tool_locale(){
    const best=this.#rank(this.#locale)[0]
    return best?.score===10?this.#locale:best?.table.locale??this.fallback
  }
  get_loaded_locales(){return Array.from(new Set(this.#tables.map(t=>t.locale)))}
  has_translation_for_locale(locale:string,exact:boolean){
    return this.#tables.some(t=>exact?t.locale===locale:this.compare_locales(locale,t.locale)!==0)
  }
  #lookup(key:string,context:string,n?:number){
    const qualified=context?context+'\u0004'+key:key
    for(const table of this.#active){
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

import {scriptCodes} from './locale-scripts.js'
export type Rule=number|'n'|readonly [string,Rule,Rule?,Rule?]

export function evaluate(rule:Rule,n:number):number{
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
export function splitLocale(locale:string,defaults=false){
  const [base,extra='']=locale.replace(/-/g,'_').split('@')
  const [language,a='',b='',c='']=base.split('_')
  let script=/^[A-Z][a-z]{3}$/.test(a)&&scriptCodes.includes(' '+a+' ')?a:''
  let variant=''
  const matchVariant=(key:string)=>{
    if((key==='valencia'&&language==='ca')||(key==='iqtelif'&&language==='tt')||
        (key==='saaho'&&language==='aa')||(key==='tradnl'&&language==='es'))variant=key
  }
  matchVariant(b.toLowerCase())
  matchVariant(c.toLowerCase())
  let region=/^[A-Z]{2}$/.test(b)?b:/^[A-Z]{2}$/.test(a)?a:''
  const lang=language==='C'?'en':language==='iw'?'he':language==='in'?'id':language==='no'?'nb':language
  region=region==='UK'?'GB':region==='BU'?'MM':region==='KV'?'XK':region==='TP'?'TL':region
  for(const option of extra.toLowerCase().split(';')){
    if(option==='latin'){script='Latn';break}
    if(option==='cyrillic'){script='Cyrl';break}
    if(option==='devanagari'){script='Deva';break}
    matchVariant(option)
  }
  if(defaults){
    for(const [language,tag,regions,defaultRegion] of writingSystems){
      if(language!==lang)continue
      if(!script&&(!region||regions.split(' ').includes(region)))script=tag
      if(!region&&script===tag&&defaultRegion)region=defaultRegion
    }
  }
  return [lang,script,region,variant]
}

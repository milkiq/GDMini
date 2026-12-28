import {splitLocale,type Rule} from './locale-core.js'

// Godot 4.8 TranslationServer.get_plural_rules, grouped by identical expressions.
// The stock probe in tests/web_translations.py checks every language and pt_BR.
const defaults:readonly [string,string][]=[
  ["bm bo dz id ig ii ja jbo jv kde kea km ko lkt lo ms my nqo osa sah ses sg su th to tpi vi wo yo yue zh","nplurals=1; plural=0;"],
  ["af an asa ast az bal bem bez bg brx ca ce cgg chr ckb da de dv ee el en eo es et eu fi fo fur fy gl gsw ha haw he hu ia io it jgo jmc ka kaj kcg kk kkj kl ks ksb ku ky lb lg lij mas mgo ml mn mr nah nb nd ne nl nn nnh nr ny nyn om or os pap ps pt rm rof rwk saq sc sd sdh seh sn so sq ss ssy st sv sw syr ta te teo tig tk tn tr ts ug ur uz ve vo vun wae xh xog yi","nplurals=2; plural=(n != 1);"],
  ["ak bho ff fr hy kab ln mg nso pa pt_BR si ti wa","nplurals=2; plural=(n > 1);"],
  ["is mk","nplurals=2; plural=(n%10==1 && n%100!=11);"],
  ["tzm","nplurals=2; plural=(n<=1 || (n>=11 && n<=99));"],
  ["am as bn doi fa gu hi kn pcm zu","nplurals=2; plural=(n==0 || n==1);"],
  ["ceb fil tl","nplurals=2; plural=(n==1 || n==2 || n==3 || (n%10!=4 && n%10!=6 && n%10!=9));"],
  ["prg","nplurals=3; plural=(n%10==0 || (n%100>=11 && n%100<=19) ? 0 : n%10==1 && n%100!=11 ? 1 : 2);"],
  ["lv","nplurals=3; plural=(n%10==1 && n%100!=11 ? 0 : n != 0 ? 1 : 2);"],
  ["lt","nplurals=3; plural=(n%10==1 && n%100!=11 ? 0 : n%10>=2 && (n%100<10 || n%100>=20) ? 1 : 2);"],
  ["be hr ru sr uk","nplurals=3; plural=(n%10==1 && n%100!=11 ? 0 : n%10>=2 && n%10<=4 && (n%100<10 || n%100>=20) ? 1 : 2);"],
  ["bs sh","nplurals=3; plural=(n%10==1 && n%100!=11 ? 0 : n%10>=2 && n%10<=4 && (n%100<12 || n%100>14) ? 1 : 2);"],
  ["lag","nplurals=3; plural=(n==0 ? 0 : (n==0 || n==1) && n!=0 ? 1 : 2);"],
  ["ksh","nplurals=3; plural=(n==0 ? 0 : n==1 ? 1 : 2);"],
  ["shi","nplurals=3; plural=(n==0 || n==1 ? 0 : n>=2 && n<=10 ? 1 : 2);"],
  ["pl","nplurals=3; plural=(n==1 ? 0 : n%10>=2 && n%10<=4 && (n%100<10 || n%100>=20) ? 1 : 2);"],
  ["iu naq sat se sma smj smn sms","nplurals=3; plural=(n==1 ? 0 : n==2 ? 1 : 2);"],
  ["cs sk","nplurals=3; plural=(n==1) ? 0 : (n>=2 && n<=4) ? 1 : 2;"],
  ["ro","nplurals=3; plural=n==1 ? 0 : (n==0 || (n%100 > 0 && n%100 < 20)) ? 1 : 2;"],
  ["ga","nplurals=3; plural=n==1 ? 0 : n==2 ? 1 : 2;"],
  ["sl","nplurals=4; plural=(n%100==1 ? 0 : n%100==2 ? 1 : n%100==3 || n%100==4 ? 2 : 3);"],
  ["dsb hsb","nplurals=4; plural=(n%100==1 ? 0 : n%100==2 ? 1 : n%100>=3 && n%100<=4 ? 2 : 3);"],
  ["gv","nplurals=4; plural=(n%10==1 ? 0 : n%10==2 ? 1 : n%100==0 || n%100==20 || n%100==40 || n%100==60 || n%100==80 ? 2 : 3);"],
  ["gd","nplurals=4; plural=(n==1 || n==11 ? 0 : n==2 || n==12 ? 1 : (n>=3 && n<=10) || (n>=13 && n<=19) ? 2 : 3);"],
  ["br","nplurals=5; plural=(n%10==1 && n%100!=11 && n%100!=71 && n%100!=91 ? 0 : n%10==2 && n%100!=12 && n%100!=72 && n%100!=92 ? 1 : ((n%10>=3 && n%10<=4) || n%10==9) && (n%100<10 || n%100>19) && (n%100<70 || n%100>79) && (n%100<90 || n%100>99) ? 2 : n!=0 && n%1000000==0 ? 3 : 4);"],
  ["mt","nplurals=5; plural=(n==1 ? 0 : n==2 ? 1 : n==0 || (n%100>=3 && n%100<=10) ? 2 : n%100>=11 && n%100<=19 ? 3 : 4);"],
  ["kw","nplurals=6; plural=(n==0 ? 0 : n==1 ? 1 : n%100==2 || n%100==22 || n%100==42 || n%100==62 || n%100==82 || (n%1000==0 && ((n%100000>=1000 && n%100000<=20000) || n%100000==40000 || n%100000==60000 || n%100000==80000)) || (n!=0 && n%1000000==100000) ? 2 : n%100==3 || n%100==23 || n%100==43 || n%100==63 || n%100==83 ? 3 : n!=1 && (n%100==1 || n%100==21 || n%100==41 || n%100==61 || n%100==81) ? 4 : 5);"],
  ["ar ars","nplurals=6; plural=(n==0 ? 0 : n==1 ? 1 : n==2 ? 2 : n%100>=3 && n%100<=10 ? 3 : n%100>=11 && n%100<=99 ? 4 : 5);"],
  ["cy","nplurals=6; plural=(n==0 ? 0 : n==1 ? 1 : n==2 ? 2 : n==3 ? 3 : n==6 ? 4 : 5);"]
]

let rules:Map<string,string>|undefined
export function pluralRules(locale:string){
  if(!rules){
    rules=new Map()
    for(const [locales,formula] of defaults)for(const id of locales.split(' '))rules.set(id,formula)
  }
  const [language,,region]=splitLocale(locale)
  return rules.get(locale)??rules.get(language+'_'+region)??rules.get(language)??''
}

const precedence=new Map([['||',1],['&&',2],['==',3],['!=',3],['<',4],['<=',4],['>',4],['>=',4],
  ['+',5],['-',5],['*',6],['/',6],['%',6]])
// Mirror build/translation_catalog.py for runtime overrides. Never pass text
// to a host evaluator or accept arbitrary identifiers, calls or properties.
export function parsePluralRule(source:string):Rule|undefined{
  if(!source||source.length>4096)return
  const match=/^(?:Plural-Forms:\s*)?nplurals\s*=\s*([0-9]{1,2})\s*;\s*plural\s*=\s*([^;]+);?\s*$/i.exec(source.trim())
  if(!match||+match[1]<1||+match[1]>64)return
  const words=match[2].match(/[0-9]+|\|\||&&|!=|==|<=|>=|\S/g)
  if(!words||words.length>512)return
  let pos=0
  function read(level:number,depth:number):Rule{
    if(depth>=64)throw SyntaxError()
    const token=words![pos++]
    let left:Rule
    if(token==='('){
      left=read(0,depth+1)
      if(words![pos++]!==')')throw SyntaxError()
    }else if(token==='!'||token==='+'||token==='-')left=[token,read(7,depth+1)]
    else if(token==='n')left=token
    else if(/^[0-9]{1,10}$/.test(token))left=Number(token)
    else throw SyntaxError()
    while((precedence.get(words![pos])??-1)>=level){
      const op=words![pos++]
      left=[op,left,read(precedence.get(op)!+1,depth+1)]
    }
    if(!level&&words![pos]==='?'){
      pos++
      const yes=read(0,depth+1)
      if(words![pos++]!==':')throw SyntaxError()
      left=['?',left,yes,read(0,depth+1)]
    }
    return left
  }
  try{
    const tree=read(0,0)
    if(pos===words.length)return tree
  }catch(error){if(!(error instanceof SyntaxError))throw error}
}

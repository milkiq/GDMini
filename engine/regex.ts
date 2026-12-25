import {RefCounted} from './object.js'

// Godot 4.8 uses PCRE2-32 without UCP. Restrict the portable grammar to
// expressions we can map to a Unicode-aware JS matcher without eval.
type Span=[number,number]
type Matched=RegExpExecArray&{indices:(Span|undefined)[]}
type Parsed={matcher:RegExp;captures:number;names:Map<string,number>}

function parse(pattern:string):Parsed{
  let source='',group=false,captures=0
  const names=new Map<string,number>()
  const fail=():never=>{throw TypeError('Unsupported portable regular expression')}
  for(let i=0;i<pattern.length;i++){
    const c=pattern[i]
    if(c==='\\'){
      const b=pattern[++i]
      if(!b)fail()
      if(b==='p'||b==='P'){
        const prop=pattern.slice(i+1).match(/^\{([A-Za-z_]+)\}/)
        if(!prop)throw TypeError('Expected a supported Unicode property')
        const name=prop[1]
        // PCRE2 interprets a bare script value using Script_Extensions.
        const script=['Han','Hiragana','Katakana','Cyrillic','Latin','Greek','Arabic','Hangul'].includes(name)
        source+='\\'+b+'{'+(script?'Script_Extensions=':'')+name+'}'
        i+=prop[0].length
      }else if(b==='s')source+=group?'\\x09-\\x0d ':'[\\x09-\\x0d ]'
      else if(b==='S'&&!group)source+='[^\\x09-\\x0d ]'
      else if('dDwWbBfnrt'.includes(b))source+='\\'+b
      else if(/^[^A-Za-z0-9]$/.test(b)){
        source+='\\u{'+b.charCodeAt(0).toString(16)+'}'
      }else fail()
    }else if(c==='['&&!group){
      if(pattern[i+1]===':'||pattern.slice(i+1,i+3)==='[:')fail()
      source+=c;group=true
    }else if(c===']'&&group){source+=c;group=false}
    else if(c==='('&&!group){
      if(pattern[i+1]!=='?'){captures++;source+=c;continue}
      const label=pattern.slice(i).match(/^\(\?P?<([A-Za-z_][A-Za-z_0-9]*)>/)
      if(label){
        if(names.has(label[1]))fail()
        names.set(label[1],++captures)
        // Convert the named group to a numbered one. Backreferences are
        // outside the profile and therefore cannot observe this lowering.
        source+='('
        i+=label[0].length-1
      }else if(['(?:','(?=','(?!'].includes(pattern.slice(i,i+3))){
        source+=pattern.slice(i,i+3);i+=2
      }else fail()
    }else if(!group&&c==='{'){
      const count=pattern.slice(i).match(/^\{\d+(,\d*)?\}/)
      if(count){source+=count[0];i+=count[0].length-1}
      else source+='\\{'
    }else if(!group&&c==='}')source+='\\}'
    else if(!group&&c==='.')source+='[^\\n]'
    else if(!group&&c==='$')source+='(?=\\n?$)'
    else source+=c
  }
  if(group)fail()
  return {matcher:new RegExp(source,'dgu'),captures,names}
}

export class RegExMatch extends RefCounted{
  constructor(readonly subject='',private readonly groups:(Span|undefined)[]=[],private readonly labels=new Map<string,number>(),
              private readonly text:string[]=[]){super()}
  get_subject(){return this.subject}
  get_group_count(){return Math.max(0,this.groups.length-1)}
  get_strings(){return this.text.slice()}
  get strings(){return this.get_strings()}
  get_names(){return new Map(this.labels)}
  get names(){return this.get_names()}
  private index(name:string|number){return typeof name==='string'?this.labels.get(name)??-1:Math.trunc(name)}
  get_string(name:string|number=0){return this.text[this.index(name)]??''}
  get_start(name:string|number=0){return this.groups[this.index(name)]?.[0]??-1}
  get_end(name:string|number=0){return this.groups[this.index(name)]?.[1]??-1}
}

export class RegEx extends RefCounted{
  #parsed?:Parsed
  #pattern=''
  static create_from_string(pattern:string,show_error=true){
    const value=new RegEx()
    value.compile(pattern,show_error)
    return value
  }
  compile(pattern:string,_show_error=true){
    this.clear()
    this.#pattern=pattern
    // The exporter also calls this implementation for every admitted literal.
    // An engine with no indices flag cannot safely emulate group positions.
    this.#parsed=parse(pattern)
    return 0
  }
  is_valid(){return this.#parsed!==undefined}
  clear(){this.#parsed=undefined}
  get_pattern(){return this.#pattern}
  get_group_count(){return this.#parsed?.captures??0}
  get_names(){return Array.from(this.#parsed?.names.keys()??[]).sort()}
  search(subject:string,offset=0,end=-1){return this.#find(subject,offset,end,false)[0]??null}
  search_all(subject:string,offset=0,end=-1){return this.#find(subject,offset,end,true)}
  #find(subject:string,offset:number,end:number,all:boolean){
    const out:RegExMatch[]=[]
    if(!this.#parsed||offset<0||!Number.isSafeInteger(offset)||!Number.isSafeInteger(end))return out
    const {matcher,names}=this.#parsed
    // JS RegExp indices are UTF-16 offsets. Godot exposes Unicode code point
    // offsets. Build both maps once per subject, also for empty matches.
    const unit=[0],point=new Uint32Array(subject.length+1)
    for(let i=0;i<subject.length;){
      i+=subject.codePointAt(i)!>65535?2:1
      point[i]=unit.length
      unit.push(i)
    }
    const stop=end<0?unit.length-1:Math.min(end,unit.length-1)
    if(offset>stop)return out
    const slice=subject.slice(0,unit[stop])
    matcher.lastIndex=unit[offset]
    for(;;){
      const match=matcher.exec(slice) as Matched|null
      if(match===null)break
      const spans=match.indices.map((s):Span|undefined=>s&&[point[s[0]],point[s[1]]])
      const labels=new Map(Array.from(names).filter(([,i])=>spans[i]).sort(([a],[b])=>a<b?-1:a>b?1:0))
      out.push(new RegExMatch(subject,spans,labels,Array.from(match,x=>x??'')))
      if(!all)break
      if(match[0].length===0){
        const next=point[matcher.lastIndex]+1
        if(next>stop)break
        matcher.lastIndex=unit[next]
      }
    }
    return out
  }
}

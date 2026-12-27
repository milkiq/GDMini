import {floatMembers} from './text-values.js'

export type JSONMap=(entries:Map<unknown,unknown>)=>object
type Token={kind:string,value?:string|number}
const escapes:Record<string,string>={'"':'"','\\':'\\','/':'/',b:'\b',f:'\f',n:'\n',r:'\r',t:'\t'}
const numeric=/-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/y

// Follow the Godot tokenizer directly. JSON.parse rejects trailing commas,
// raw newlines and some numeric forms accepted by exported GDScript.
export class JSONReader {
  line=0
  #pos=0
  error=''
  code=0
  extra=false
  constructor(readonly text:string,readonly wrap:JSONMap=entries=>entries){}
  #fail(message:string,code=43):never{
    this.error=message;this.code=code
    throw this
  }
  #hex(){
    const s=this.text.slice(this.#pos,this.#pos+4)
    if(/[^a-fA-F0-9]/.test(s))this.#fail('Malformed hex constant in string')
    if(s.length!==4)this.#fail('Unterminated string')
    this.#pos+=4
    return parseInt(s,16)
  }
  #string(){
    let out='',start=this.#pos
    while(this.#pos<this.text.length){
      const c=this.text[this.#pos++]
      if(c==='"')return out+this.text.slice(start,this.#pos-1)
      if(c==='\n')this.line++
      if(c!=='\\')continue
      out+=this.text.slice(start,this.#pos-1)
      const escape=this.text[this.#pos++]
      if(!escape)this.#fail('Unterminated string')
      if(escape==='u'){
        const n=this.#hex()
        if(n>=0xd800&&n<=0xdbff){
          const message='Invalid UTF-16 sequence in string, unpaired lead surrogate'
          if(!this.text.startsWith('\\u',this.#pos))this.#fail(message)
          this.#pos+=2
          const low=this.#hex()
          if(low<0xdc00||low>0xdfff)this.#fail(message)
          out+=String.fromCharCode(n,low)
        }else if(n>=0xdc00&&n<=0xdfff)this.#fail('Invalid UTF-16 sequence in string, unpaired trail surrogate')
        else out+=String.fromCharCode(n)
      }else{
        if(escapes[escape]===undefined)this.#fail('Invalid escape sequence')
        out+=escapes[escape]
      }
      start=this.#pos
    }
    return this.#fail('Unterminated string')
  }
  #next():Token{
    if(this.text.length===0)this.#fail('Unknown error getting token')
    while(this.#pos<this.text.length){
      const start=this.#pos,c=this.text[this.#pos++]
      if(c==='\n')this.line++
      if(c<=' ')continue
      if('{}[]:,'.includes(c))return {kind:c}
      if(c==='"')return {kind:'string',value:this.#string()}
      if(c==='-'||(c>='0'&&c<='9')){
        numeric.lastIndex=start
        const match=numeric.exec(this.text)
        if(!match)this.#fail('Unexpected character')
        this.#pos=numeric.lastIndex
        return {kind:'number',value:Number(match[0])}
      }
      if(/[a-zA-Z]/.test(c)){
        while(this.#pos<this.text.length&&/[a-zA-Z]/.test(this.text[this.#pos]))this.#pos++
        return {kind:'id',value:this.text.slice(start,this.#pos)}
      }
      this.#fail('Unexpected character')
    }
    return {kind:'EOF'}
  }
  #value(token:Token,depth:number):unknown{
    if(depth>100)this.#fail('JSON structure is too deep',6)
    const kind=token.kind
    if(kind==='number'||kind==='string')return token.value
    if(kind==='id'){
      if(token.value==='true')return true
      if(token.value==='false')return false
      if(token.value==='null')return null
      this.#fail("Expected 'true', 'false', or 'null', got '"+token.value+"'")
    }
    if(kind!=='['&&kind!=='{')this.#fail("Expected value, got '"+(kind==='EOF'?kind:"'"+kind+"'")+"'")
    const end=kind==='['?']':'}'
    const entries=kind==='{'?new Map<unknown,unknown>():null
    const items:unknown[]=[]
    let comma=false
    while(this.#pos<this.text.length){
      const next=this.#next()
      if(next.kind===end)return floatMembers(entries?this.wrap(entries):items)
      if(comma){
        if(next.kind!==',')this.#fail(entries?"Expected '}' or ','":"Expected ','")
        comma=false
        continue
      }
      if(entries){
        if(next.kind!=='string')this.#fail('Expected key')
        if(this.#next().kind!==':')this.#fail("Expected ':'")
        if(this.#pos===this.text.length)break
        entries.set(next.value,this.#value(this.#next(),depth+1))
      }else items.push(this.#value(next,depth+1))
      comma=true
    }
    return this.#fail("Expected '"+end+"'")
  }
  read(){
    try{
      const result=this.#value(this.#next(),0)
      if(this.#pos<this.text.length){
        this.extra=true
        if(this.#next().kind!=='EOF')this.#fail("Expected 'EOF'")
        this.extra=false
      }
      return result
    }catch(error){
      if(error!==this)throw error
      if(this.extra)this.error="Expected 'EOF'"
      return null
    }
  }
}

import {RefCounted,GDObject} from './object.js'

interface Fields {
  readExpression(receiver:unknown,key:string):[boolean,unknown]
}
interface Methods {
  invokeArray(receiver:GDObject,name:string,args:unknown[]):unknown
}
type Program={name:string,base?:number,args?:readonly number[]}
function identifier(key:unknown):key is string{
  return typeof key==='string'&&/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(key)&&
    !key.startsWith('__')&&key!=='constructor'&&key!=='prototype'&&!(key in Object.prototype)
}

// The portable Expression subset is a syntax tree with just two node forms.
// Every read or call goes through the same linker's scope as get() or callv().
export class Expression extends RefCounted{
  #program?:Program
  #failed=false
  #error=''
  constructor(private readonly fields?:Fields,private readonly methods?:Methods){super()}
  parse(source:string,inputs:readonly string[]=[]){
    this.#program=undefined
    this.#error=''
    this.#failed=false
    if(typeof source!=='string'||!Array.isArray(inputs)||inputs.some(n=>!identifier(n))||new Set(inputs).size!==inputs.length)
      throw TypeError('Expected unique expression input identifiers')
    const text=source.trim()
    if(identifier(text)&&!['true','false','null','self','PI','TAU','INF','NAN'].includes(text)){
      const index=inputs.indexOf(text)
      this.#program=index<0?{name:text}:{name:text,base:index}
      return 0
    }
    const call=/^([a-zA-Z_]\w*)\s*\.\s*([a-zA-Z_]\w*)\s*\(([^()]*)\)$/.exec(text)
    if(call&&identifier(call[1])&&identifier(call[2])){
      const base=inputs.indexOf(call[1])
      const names=call[3].trim()?call[3].split(',').map(k=>k.trim()):[]
      const args=names.map(k=>inputs.indexOf(k))
      if(base>=0&&names.every(identifier)&&args.every(i=>i>=0)){
        this.#program={name:call[2],base,args}
        return 0
      }
    }
    this.#error='Expression outside linked grammar'
    throw TypeError(this.#error)
  }
  execute(values:unknown[]=[],base:GDObject|null=null,showError=true,constOnly=false){
    const p=this.#program
    if(!p||!Array.isArray(values)||typeof showError!=='boolean'||constOnly!==false)throw TypeError('Invalid Expression execution')
    this.#failed=false
    this.#error=''
    if(p.base!==undefined){
      if(p.base>=values.length||p.args?.some(i=>i>=values.length))return this.#fail('Missing expression input',showError)
      const value=values[p.base]
      if(!p.args)return value
      if(!this.methods||!(value instanceof GDObject))throw TypeError('Expected a linked expression method receiver')
      return this.methods.invokeArray(value,p.name,p.args.map(i=>values[i]))
    }
    if(!this.fields)throw TypeError('Expression metadata was not linked')
    const [present,result]=this.fields.readExpression(base,p.name)
    if(!present)return this.#fail('Unknown expression property '+p.name,showError)
    return result
  }
  #fail(reason:string,show:boolean){
    this.#failed=true
    this.#error=reason
    if(show)throw Error(reason)
    return null
  }
  get_error_text(){return this.#error}
  has_execute_failed(){return this.#failed}
}

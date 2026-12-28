// Godot 4.8 uses a base-34 alphabet. Reading also accepts z and 9,
// although writing never produces them. Keep the low 63 bits exactly.
const alphabet='abcdefghijklmnopqrstuvwxy012345678'
const prefix='uid://',word=4294967296
type UID=number|bigint
type Words=[number,number]

function words(text:string):Words|null{
  if(typeof text!=='string'||!text.startsWith(prefix))return null
  let high=0,low=0
  for(let i=prefix.length;i<text.length;i++){
    const c=text.charCodeAt(i)
    const digit=c>=97&&c<=122?c-97:c>=48&&c<=57?c-48+25:-1
    if(digit<0)return null
    const next=low*34+digit
    low=next>>>0
    high=(high*34+Math.floor(next/word))&0x7fffffff
  }
  return [high,low]
}
function write(high:number,low:number){
  let text=''
  do{
    const part=(high%34)*word+low
    text=alphabet[part%34]+text
    low=Math.floor(part/34)
    high=Math.floor(high/34)
  }while(high||low)
  return prefix+text
}

// The table is private to an exported project. A UID only describes a linked
// resource, never a filesystem handle or a way to load an unmounted package.
export class ResourceUID {
  readonly #paths=new Map<string,string>()
  readonly #reverse=new Map<string,string>()
  constructor(aliases:Iterable<readonly [string,string]>){
    for(const [key,path] of aliases){
      const parts=words(key)
      if(!parts)continue
      const text=write(...parts)
      this.#paths.set(text,path)
      this.#reverse.set(path,text)
    }
  }
  text_to_id(text:string):UID{
    const parts=words(text)
    if(!parts)return -1
    const [high,low]=parts
    if(high<0x200000)return high*word+low
    if(typeof BigInt!=='function')throw RangeError('Wide resource IDs require BigInt. Use ResourceUID.uid_to_path for text IDs.')
    return BigInt(high)*BigInt(word)+BigInt(low)
  }
  id_to_text(id:UID){
    if(id<0)return prefix+'<invalid>'
    if(typeof id==='bigint'){
      if(id>BigInt('9223372036854775807'))throw RangeError('Resource ID outside int64')
      return write(Number(id/BigInt(word)),Number(id%BigInt(word)))
    }
    if(!Number.isSafeInteger(id))throw RangeError('Inexact resource ID')
    return write(Math.floor(id/word),id>>>0)
  }
  has_id(id:UID){return this.#paths.has(this.id_to_text(id))}
  get_id_path(id:UID){return this.#paths.get(this.id_to_text(id))??''}
  uid_to_path(uid:string){
    const parts=words(uid)
    return parts?this.#paths.get(write(...parts))??'':''
  }
  ensure_path(path:string){return path.startsWith(prefix)?this.uid_to_path(path):path}
  #key(path:string){
    if(path.startsWith(prefix))return this.uid_to_path(path)
    if(path.includes('://')&&!path.startsWith('res://'))return ''
    const parts:string[]=[]
    for(const name of (path.startsWith('res://')?path.slice(6):path).split('/')){
      if(!name||name==='.')continue
      if(name==='..')parts.pop()
      else parts.push(name)
    }
    return 'res://'+parts.join('/')
  }
  path_to_uid(path:string){return this.#reverse.get(this.#key(path))??path}
  get_resource_uid(path:string):UID{
    const text=this.#reverse.get(this.#key(path))
    return text?this.text_to_id(text):-1
  }
}

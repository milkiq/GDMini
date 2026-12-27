import {base64Encode,base64Decode,utf8Bytes,utf8String} from './bytes.js'
import {var_to_bytes,bytes_to_var,type DictionaryFactory} from './variant-binary.js'

declare const GDMINI_VARIANT_BINARY:boolean

export class Marshalls {
  readonly #wrap?:DictionaryFactory
  constructor(wrap?:DictionaryFactory){this.#wrap=wrap}
  raw_to_base64(data:number[]){return base64Encode(data)}
  base64_to_raw(text:string){return base64Decode(text)}
  utf8_to_base64(text:string){return base64Encode(utf8Bytes(text))}
  base64_to_utf8(text:string){return utf8String(base64Decode(text))}
  variant_to_base64(value:unknown,objects=false,kind=''){
    if(typeof GDMINI_VARIANT_BINARY!=='undefined'&&!GDMINI_VARIANT_BINARY)return ''
    if(objects)return ''
    return base64Encode(var_to_bytes(value,kind))
  }
  base64_to_variant(text:string,objects=false){
    if(typeof GDMINI_VARIANT_BINARY!=='undefined'&&!GDMINI_VARIANT_BINARY)return null
    if(objects)return null
    return bytes_to_var(base64Decode(text),this.#wrap)
  }
}

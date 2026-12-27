// Godot Array and Dictionary use reference semantics. Keep array identity
// observable by the rest of the runtime; never encode Dictionary as a JS object.
import {Color,Rect2,Rect2i,Vector2,Vector2i,Vector3,Vector3i,Vector4,Vector4i,Quaternion,safeInteger,markPacked,packedType,stringFind} from './value.js'
import {spaceDefault,spaceEqual,spaceKey,spaceTruth} from './space-data.js'
declare const GDMINI_SPACE_VALUES:boolean
import {arrayAt,checkedRID} from './variants.js'
import {copyDeclaration,elementName,typedArray,typeNames,collectionTag} from './collection-tags.js'
import {GDObject,Signal,alive,dispose,methodCallable,emptySignal,emptyCallable} from './object.js'

type List=unknown[]
type Dict=Map<unknown,unknown>
type RandomSource={randi():number}

function pristine(target:unknown,owner:new()=>GDObject){
  if(!(target instanceof GDObject)||!target[alive]||Object.getPrototypeOf(target)!==owner.prototype)
    throw TypeError('Expected a live native instance without a script')
  return target
}
export function defaultPropertyList(target:unknown,owner:new()=>GDObject,rows:readonly (readonly (string|number)[])[]){
  pristine(target,owner)
  const fields=['name','class_name','type','hint','hint_string','usage']
  return rows.map(values=>new Map(fields.map((key,i)=>[key,values[i]])))
}
export function freePristine(target:unknown,owner:new()=>GDObject){pristine(target,owner)[dispose]()}

export function boolInteger(value:boolean){return value?1:0}
export function noLinkedMethod(value:unknown){
  if(!(value instanceof GDObject)||!value[alive])throw TypeError('Expected a live receiver for has_method')
  return false
}
export function scriptValueIs(value:unknown,tag:string){
  if(tag==='String')return typeof value==='string'
  if(tag==='bool')return typeof value==='boolean'
  if(tag==='Dictionary')return value instanceof Map
  if(tag==='Array')return Array.isArray(value)&&packedType(value)===28
  throw TypeError('Unsupported type test '+tag)
}

// Mirrors Variant::is_zero for the value families linked by this profile.
// JS would treat [] and a zero vector as true and keep a disposed node truthy.
export function variantTruth(value:unknown):boolean {
  if(value==null||value===emptySignal||value===emptyCallable)return false
  if(typeof value==='number')return value!==0
  if(value instanceof GDObject)return value[alive]
  if(Array.isArray(value))return value.length!==0
  if(value instanceof Map)return value.size!==0
  if(value instanceof Vector2||value instanceof Vector2i)return value.x!==0||value.y!==0
  if(value instanceof Vector3||value instanceof Vector3i)return value.x!==0||value.y!==0||value.z!==0
  if(value instanceof Rect2||value instanceof Rect2i)return variantTruth(value.position)||variantTruth(value.size)
  if(value instanceof Color)return value.r!==0||value.g!==0||value.b!==0||value.a!==1
  if(value instanceof Quaternion)return !value.equals(new Quaternion())
  if(typeof GDMINI_SPACE_VALUES==='undefined'||GDMINI_SPACE_VALUES)return spaceTruth(value)??!!value
  return !!value
}

export function collectionNumber(value:unknown):number {
  if(typeof value!=='number'||!Number.isFinite(value))throw TypeError('Expected a numeric Variant')
  return value
}
export function checkedInteger(value:unknown):number{return safeInteger(collectionNumber(value))}
export function needsWriteback(value:unknown):boolean{
  return !(value instanceof GDObject||Array.isArray(value)||value instanceof Map)
}
export function checkedString(value:unknown):string {
  if(typeof value!=='string')throw TypeError('Expected a String')
  return value
}
export function checkedBool(value:unknown):boolean {
  if(typeof value!=='boolean')throw TypeError('Expected a bool')
  return value
}
export function checkedDictionaries(value:unknown):Dict[]{
  const items=collectionArray(value)
  if(!items.every(v=>v instanceof Map))throw TypeError('Expected Array[Dictionary]')
  return items as Dict[]
}
export function checkedArrays(value:unknown):List[]{
  const items=collectionArray(value)
  if(!items.every(Array.isArray))throw TypeError('Expected Array[Array]')
  return items as List[]
}
export function checkedObjects(value:unknown,owner:new(...args:any[])=>GDObject){
  const items=collectionArray(value)
  if(!items.every(item=>item===null||item instanceof owner))throw TypeError('Invalid object element in typed Array')
  return items
}
export function checkedValue<T>(value:unknown,ctor:new(...args:any[])=>T):T{
  if(!(value instanceof ctor))throw TypeError('Incompatible GDScript value')
  return value
}
// A Variant holding a typed collection retains its declaration. Never tag
// an arbitrary untyped list or dictionary as a verified spatial collection.
export function checkedTypedValues(value:unknown,expected:string){
  if((Array.isArray(value)||value instanceof Map)&&collectionTag(value)===expected)return value
  throw TypeError('Expected '+expected)
}
export function packedInts(value:unknown){return markPacked(collectionArray(value).map(v=>checkedInteger(v)|0),30)}
export function packedIntAppend(items:number[],value:unknown){
  items.push(checkedInteger(value)|0)
  return true
}
export function packedIntHas(items:number[],value:unknown){return items.includes(checkedInteger(value)|0)}
export function packedIntAppendAll(items:number[],tail:unknown){arrayAppendAll(items,packedInts(tail))}
export function packedIntSlice(items:number[],begin:number,end=2147483647){
  return markPacked(items.slice(checkedInteger(begin),checkedInteger(end)),30)
}
export function packedIntWrite(items:number[],index:number,value:unknown){arrayWrite(items,index,checkedInteger(value)|0)}
// Keep the same JS array identity through Variant aliases. Writes, including
// writes through Variant, must round to binary32 before the next read.
function packedFloat(value:unknown){return Math.fround(collectionNumber(value))}
export function packedFloats(value:unknown){return markPacked(collectionArray(value).map(packedFloat),32)}
export function packedFloatAppend(items:number[],value:unknown){items.push(packedFloat(value));return true}
export function packedFloatAppendAll(items:number[],tail:unknown){
  arrayAppendAll(items,collectionArray(tail).map(packedFloat))
}
export function packedFloatWrite(items:number[],index:number,value:unknown){arrayWrite(items,index,packedFloat(value))}
export function packedFloatFill(items:number[],value:unknown){items.fill(packedFloat(value))}
export function packedFloatFind(items:number[],value:unknown,start=0){return arrayFind(items,packedFloat(value),start)}
export function packedFloatHas(items:number[],value:unknown){return packedFloatFind(items,value)>=0}
export function packedFloatResize(items:number[],size:number){return arrayResize(items,size,'float')}
export function packedVectorAppend(items:Vector2[],value:unknown){items.push(collectionVector(value));return true}
export function packedVectorAppendAll(items:Vector2[],tail:unknown){
  arrayAppendAll(items,collectionArray(tail).map(collectionVector))
}
export function packedVectorWrite(items:Vector2[],index:number,value:unknown){arrayWrite(items,index,collectionVector(value))}
export function packedVectorFill(items:Vector2[],value:unknown){items.fill(collectionVector(value))}
export function packedVectorResize(items:Vector2[],size:number){return arrayResize(items,size,'Vector2')}
function packedColor(value:unknown){return checkedValue(value,Color)}
export function packedColors(value:unknown){return markPacked(collectionArray(value).map(packedColor),37)}
export function packedColorAppend(items:Color[],value:unknown){items.push(packedColor(value));return true}
export function packedColorAppendAll(items:Color[],tail:unknown){arrayAppendAll(items,collectionArray(tail).map(packedColor))}
export function packedColorWrite(items:Color[],index:number,value:unknown){arrayWrite(items,index,packedColor(value))}
export function packedColorFill(items:Color[],value:unknown){items.fill(packedColor(value))}
export function packedColorResize(items:Color[],size:number){return arrayResize(items,size,'Color')}
export function packedStringWrite(items:string[],index:number,value:unknown){arrayWrite(items,index,checkedString(value))}
export function unpackArray(value:unknown){return collectionArray(value).slice()}

// The key comes from a checked GDScript identifier. Only linked classes
// declaring that exact field may participate. Dictionary keys never escape
// through prototype lookup on an ordinary JavaScript object.
type Class=new(...args:any[])=>GDObject
function fieldValue(value:unknown,guard:string|Class[]){
  if(Array.isArray(guard)){
    if(value===null||value instanceof GDObject&&value[alive]&&guard.some(ctor=>value instanceof ctor))return value
  }else switch(guard){
    case 'Variant':return value
    case 'RID':return checkedRID(value)
    case 'bool':return checkedBool(value)
    case 'float':return collectionNumber(value)
    case 'int':return checkedInteger(value)
    case 'String':case 'StringName':case 'NodePath':return checkedString(value)
    case 'Dictionary':return collectionDictionary(value)
    case 'Array':return collectionArray(value)
    case 'Vector2':return checkedValue(value,Vector2)
    case 'Vector2i':return checkedValue(value,Vector2i)
    case 'Vector3':return checkedValue(value,Vector3)
    case 'Vector3i':return checkedValue(value,Vector3i)
    case 'Rect2':return checkedValue(value,Rect2)
    case 'Rect2i':return checkedValue(value,Rect2i)
    case 'Color':return checkedValue(value,Color)
  }
  throw TypeError('Invalid value for linked property')
}
export function setLinkedField(target:unknown,key:string,value:unknown,dictionary:boolean,
    clauses:readonly [Class[],string|Class[]][]){
  if(target instanceof Vector2&&(key==='x'||key==='y')){
    const n=collectionNumber(value)
    return key==='x'?new Vector2(n,target.y):new Vector2(target.x,n)
  }
  if(target instanceof Vector2i&&(key==='x'||key==='y')){
    const n=checkedInteger(value)
    return key==='x'?new Vector2i(n,target.y):new Vector2i(target.x,n)
  }
  if((target instanceof Vector3||target instanceof Vector3i)&&(key==='x'||key==='y'||key==='z'))
    return vector3WithComponent(target,'xyz'.indexOf(key),value)
  if(target instanceof Color&&(key==='r'||key==='g'||key==='b'||key==='a')){
    const n=collectionNumber(value)
    return new Color(key==='r'?n:target.r,key==='g'?n:target.g,key==='b'?n:target.b,key==='a'?n:target.a)
  }
  if(target instanceof Rect2&&(key==='position'||key==='size')){
    const v=checkedValue(value,Vector2)
    return key==='position'?new Rect2(v,target.size):new Rect2(target.position,v)
  }
  if(target instanceof Rect2i&&(key==='position'||key==='size')){
    const v=checkedValue(value,Vector2i)
    return key==='position'?new Rect2i(v,target.size):new Rect2i(target.position,v)
  }
  if(dictionary&&target instanceof Map){dictionarySet(target,key,value);return target}
  if(target instanceof GDObject&&target[alive]){
    for(const [owners,guard] of clauses){
      if(!owners.some(owner=>target instanceof owner))continue
      const checked=fieldValue(value,guard)
      ;(target as unknown as Record<string,unknown>)[key]=checked
      return target
    }
  }
  throw TypeError('No linked writable field '+key+' on this receiver')
}
export function variantField(target:unknown,key:string,owners:Class[],methods:Class[]=[]){
  if(target instanceof Map)return dictionaryAt(target,key)
  if(target instanceof Vector2&&(key==='x'||key==='y'))return target[key]
  if(target instanceof Vector2i&&(key==='x'||key==='y'))return target[key]
  if((target instanceof Vector3||target instanceof Vector3i)&&(key==='x'||key==='y'||key==='z'))return target[key]
  if(target instanceof Color&&(key==='r'||key==='g'||key==='b'||key==='a'))return target[key]
  if((target instanceof Rect2||target instanceof Rect2i)&&(key==='position'||key==='size'||key==='end'))return target[key]
  if(target instanceof GDObject&&target[alive]&&owners.some(owner=>target instanceof owner))
    return (target as unknown as Record<string,unknown>)[key]
  if(target instanceof GDObject&&target[alive]&&methods.some(owner=>target instanceof owner))
    return methodCallable(target,key)
  throw TypeError('No linked field '+key+' on this Variant')
}
export function variantElement(target:unknown,key:unknown){
  if(target instanceof Map)return dictionaryAt(target,key)
  if(target instanceof Vector3||target instanceof Vector3i)return valueComponent(target,key,'xyz')
  if(Array.isArray(target))return arrayAt(target,checkedInteger(key))
  if(typeof target==='string')return arrayAt(Array.from(target),checkedInteger(key))
  throw TypeError('Expected an Array, Dictionary or String to index')
}
export function variantWrite(target:unknown,key:unknown,value:unknown){
  if(target instanceof Map){dictionarySet(target,key,value);return}
  if(Array.isArray(target)){
    const index=checkedInteger(key)
    switch(packedType(target)){
      case 29:return arrayWrite(target,index,checkedInteger(value)&255)
      case 30:return packedIntWrite(target,index,value)
      case 31:return arrayWrite(target,index,checkedInteger(value))
      case 33:return arrayWrite(target,index,collectionNumber(value))
      case 36:return arrayWrite(target,index,checkedValue(value,Vector3))
      case 38:return arrayWrite(target,index,checkedValue(value,Vector4))
      case 32:return packedFloatWrite(target,index,value)
      case 34:return packedStringWrite(target,index,value)
      case 35:return packedVectorWrite(target,index,value)
      case 37:return packedColorWrite(target,index,value)
    }
    arrayWrite(target,index,value);return
  }
  throw TypeError('Expected an Array or Dictionary for a dynamic write')
}
export function vector3WithComponent(v:Vector3|Vector3i,index:unknown,value:unknown){
  const axis=checkedInteger(index)
  if(axis<0||axis>2)throw RangeError('Invalid Vector3 component')
  const n=v instanceof Vector3i?checkedInteger(value):collectionNumber(value)
  const ctor=v instanceof Vector3i?Vector3i:Vector3
  return new ctor(axis===0?n:v.x,axis===1?n:v.y,axis===2?n:v.z)
}
export function valueComponent(value:Vector2|Color|object,index:unknown,fields:string){
  const key=typeof index==='number'?fields[checkedInteger(index)]:index
  if(typeof key!=='string'||key.length!==1||!fields.includes(key))throw RangeError('Unknown value component')
  const part=(value as Record<string,unknown>)[key]
  if(typeof part!=='number')throw TypeError('Expected numeric value component')
  return part
}
export function variantHas(target:unknown,key:unknown){
  if(target instanceof Map)return dictionaryHas(target,key)
  if(Array.isArray(target))return arrayHas(target,key)
  throw TypeError('Expected an Array or Dictionary for has')
}
export function variantSize(target:unknown){
  if(target instanceof Map)return target.size
  if(Array.isArray(target))return target.length
  throw TypeError('Expected an Array or Dictionary for size')
}
export function variantEmpty(target:unknown){
  if(typeof target==='string')return target.length===0
  return variantSize(target)===0
}
export function variantLength(target:unknown){
  if(typeof target==='string')return Array.from(target).length
  if(target instanceof Vector2)return target.length()
  if(target instanceof Vector2i)return Math.hypot(target.x,target.y)
  throw TypeError('Expected a String or Vector2 for length')
}
export function variantClear(target:unknown){
  if(target instanceof Map){target.clear();return}
  if(Array.isArray(target)){target.length=0;return}
  throw TypeError('Expected an Array or Dictionary for clear')
}
export function variantPushBack(target:unknown,value:unknown){
  if(Array.isArray(target)){
    switch(packedType(target)){
      case 29:target.push(checkedInteger(value)&255);return true
      case 30:return packedIntAppend(target,value)
      case 31:target.push(checkedInteger(value));return true
      case 33:target.push(collectionNumber(value));return true
      case 36:target.push(checkedValue(value,Vector3));return true
      case 38:target.push(checkedValue(value,Vector4));return true
      case 32:return packedFloatAppend(target,value)
      case 34:target.push(checkedString(value));return true
      case 35:return packedVectorAppend(target,value)
      case 37:return packedColorAppend(target,value)
    }
    target.push(value);return
  }
  throw TypeError('Expected an Array for push_back')
}
export function variantPushFront(target:unknown,value:unknown){
  if(Array.isArray(target)){target.unshift(value);return}
  throw TypeError('Expected an Array for push_front')
}
export function variantPopFront(target:unknown){
  if(Array.isArray(target))return target.length?target.shift():null
  throw TypeError('Expected an Array for pop_front')
}
export function variantPopBack(target:unknown){
  if(Array.isArray(target))return target.length?target.pop():null
  throw TypeError('Expected an Array for pop_back')
}
export function variantCount(target:unknown,value:unknown){
  if(Array.isArray(target))return arrayCount(target,value)
  if(typeof target==='string'&&typeof value==='string'){
    if(!value)return 0
    return target.split(value).length-1
  }
  throw TypeError('Expected an Array or String for count')
}
export function variantErase(target:unknown,value:unknown){
  if(target instanceof Map)return dictionaryErase(target,value)
  if(Array.isArray(target)){arrayErase(target,value);return}
  throw TypeError('Expected an Array or Dictionary for erase')
}
export function variantGet(target:unknown,key:unknown,fallback:unknown=null){
  if(target instanceof Map)return dictionaryGet(target,key,fallback)
  if(Array.isArray(target))return arrayGet(target,checkedInteger(key))
  throw TypeError('Expected an Array or Dictionary for get')
}
export function variantFind(target:unknown,value:unknown,start=0){
  if(Array.isArray(target))return arrayFind(target,value,start)
  if(typeof target==='string'&&typeof value==='string')return stringFind(target,value,start)
  throw TypeError('Expected an Array or String for find')
}
export function variantRemoveAt(target:unknown,index:unknown){
  if(Array.isArray(target)){arrayRemoveAt(target,checkedInteger(index));return}
  throw TypeError('Expected an Array for remove_at')
}
export function variantReplace(target:unknown,what:unknown,withValue:unknown){
  if(typeof target==='string'&&typeof what==='string'&&typeof withValue==='string')
    return what?target.split(what).join(withValue):target
  throw TypeError('Expected String operands for replace')
}
export function variantShuffle(target:unknown,random:RandomSource){
  arrayShuffle(scriptArray(target),random)
}
export function variantPickRandom(target:unknown,random:RandomSource){
  return arrayPickRandom(scriptArray(target),random)
}
// Packed arrays also use JS arrays but do not expose Array's full API.
export function scriptArray(value:unknown):List{
  if(!Array.isArray(value)||packedType(value)!==28)throw TypeError('Expected an Array')
  return value
}
export function packedStrings(value:unknown):string[]{return markPacked(collectionArray(value).map(checkedString),34)}
export function collectionArray(value:unknown):List{
  if(!Array.isArray(value))throw TypeError('Expected an Array to iterate')
  return value
}
// For Variant sources Godot iterates Dictionary keys and Unicode code
// points. A raw JS Map iterator would produce [key,value] pairs instead.
export function collectionIteration(value:unknown):Iterable<unknown>{
  if(value instanceof Map)return value.keys()
  if(Array.isArray(value)||typeof value==='string')return value
  if(typeof value==='number'&&Number.isSafeInteger(value)){
    return (function*(){for(let i=0;i<value;i++)yield i})()
  }
  throw TypeError('Expected an Array, Dictionary, String or int to iterate')
}
export function scriptRange(start:number,stop?:number,step=1){
  if(stop===undefined){stop=start;start=0}
  safeInteger(start);safeInteger(stop);safeInteger(step)
  if(step===0)throw RangeError('range step cannot be zero')
  const count=Math.max(0,Math.ceil(safeInteger(stop-start)/step))
  if(count>0x7fffffff)throw RangeError('range exceeds Array capacity')
  const values=new Array<number>(count)
  for(let i=0;i<count;i++)values[i]=safeInteger(start+i*step)
  return values
}
export function collectionDictionary(value:unknown):Dict{
  if(!(value instanceof Map))throw TypeError('Expected a Dictionary')
  return value
}
export function arrayJoinCopy(a:List,b:List){
  const result=collectionArray(a).concat(collectionArray(b))
  return elementName(a)===elementName(b)?copyArrayType(a,result):result
}
export function arrayEquals(a:List,b:List){
  return a===b||a.length===b.length&&a.every((v,i)=>equal(v,b[i]))
}
export function collectionVector(value:unknown):Vector2{
  if(!(value instanceof Vector2))throw TypeError('Expected a Vector2')
  return value
}
export function packedVectors(value:unknown):Vector2[]{return markPacked(collectionArray(value).map(collectionVector),35)}
export function integerShift(a:number,b:number,op:'<<'|'>>'){
  if(!Number.isSafeInteger(b)||b<0||b>=64)throw RangeError('Invalid integer shift')
  return op==='<<'?safeInteger(safeInteger(a)*2**b):Math.floor(safeInteger(a)/2**b)
}
// Keep the untyped arithmetic path separate from statically lowered numeric
// code. No JS object, array or string receives implicit number coercion.
type NumericKind='int'|'float'|undefined
export function arithmeticKind(a:NumericKind,b:NumericKind):NumericKind{
  if(a==='float'||b==='float')return 'float'
  return a==='int'&&b==='int'?'int':undefined
}
export function variantArithmetic(a:unknown,b:unknown,op:'+'|'-'|'*'|'/',kind?:NumericKind){
  if(typeof a==='number'&&typeof b==='number'){
    if(op==='/'&&kind==='int'){
      if(b===0)throw RangeError('Integer division by zero')
      return Math.trunc(safeInteger(a)/safeInteger(b))||0
    }
    if(op==='/'&&kind!=='float')throw TypeError('Ambiguous numeric Variant in division')
    const n=op==='+'?a+b:op==='-'?a-b:op==='*'?a*b:a/b
    if(!Number.isFinite(n)||Math.abs(n)>Number.MAX_SAFE_INTEGER)
      throw RangeError('Dynamic arithmetic outside the supported number domain')
    return n
  }
  if(op==='+'&&typeof a==='string'&&typeof b==='string')return a+b
  if(a instanceof Vector2){
    if(b instanceof Vector2){
      if(op==='+')return a.plus(b)
      if(op==='-')return a.minus(b)
      if(op==='*')return new Vector2(a.x*b.x,a.y*b.y)
      if(op==='/'&&b.x!==0&&b.y!==0)return new Vector2(a.x/b.x,a.y/b.y)
    }
    if(typeof b==='number'&&op==='*')return a.times(b)
    if(typeof b==='number'&&op==='/'&&b!==0)
      return new Vector2(a.x/Math.fround(b),a.y/Math.fround(b))
  }
  if(a instanceof Vector2i){
    if(b instanceof Vector2i){
      if(op==='+')return a.plus(b)
      if(op==='-')return a.minus(b)
      if(op==='*')return new Vector2i(a.x*b.x,a.y*b.y)
    }
    if(typeof b==='number'&&op==='*')return a.times(b)
  }
  if(b instanceof Vector2&&typeof a==='number'&&op==='*')return b.times(a)
  if(b instanceof Vector2i&&typeof a==='number'&&op==='*')return b.times(a)
  throw TypeError('Unsupported Variant arithmetic operands')
}
export function variantDivideInteger(value:unknown,divisor:number,kind?:NumericKind){
  return variantArithmetic(value,safeInteger(divisor),'/',kind)
}
export function variantDivide(a:unknown,b:unknown,kind?:NumericKind){
  return variantArithmetic(a,b,'/',kind)
}
export function variantRemainder(a:unknown,b:unknown,kind?:NumericKind){
  if(kind!=='int')throw TypeError('Expected integer operands for modulo')
  const divisor=checkedInteger(b)
  if(divisor===0)throw RangeError('Integer modulo by zero')
  return checkedInteger(a)%divisor||0
}
export function variantNegate(value:unknown){
  if(typeof value==='number')return -value
  if(value instanceof Vector2||value instanceof Vector2i)return value.times(-1)
  throw TypeError('Unsupported Variant operand for unary minus')
}

// JS bitwise operators truncate to 32 bits. Keep the high signed word for
// all Godot integers in the supported exact (+/- 53 bit) number domain.
export function integerBits(a:number,b:number,operation:'&'|'|'|'^'){
  const word=0x100000000
  const bit=(x:number,y:number)=>operation==='&'?x&y:operation==='|'?x|y:x^y
  const high=bit(Math.floor(safeInteger(a)/word),Math.floor(safeInteger(b)/word))
  return safeInteger(high*word+(bit(a,b)>>>0))
}

export function scriptIdentity(a:unknown,b:unknown){
  if((a!=null&&!(a instanceof GDObject))||(b!=null&&!(b instanceof GDObject)))
    throw TypeError('Expected an object or null')
  return (a??null)===(b??null)
}

function indexOf(a:List,index:number){
  arrayAt(a,index)
  return index<0?a.length+index:index
}

export function arrayWrite(a:List,index:number,value:unknown){a[indexOf(a,index)]=value}
export function arrayGet(a:List,index:number){
  if(index<0)throw RangeError('Array.get requires a nonnegative index')
  return arrayAt(a,index)
}
export function arrayAppend(a:List,value:unknown){a.push(value)}
export function arrayAppendAll(a:List,tail:List){
  const n=tail.length
  for(let i=0;i<n;i++)a.push(tail[i])
}
export function arrayPushFront(a:List,value:unknown){a.unshift(value)}
export function arrayPopFront(a:List){return a.length?a.shift():null}
export function arrayPopBack(a:List){return a.length?a.pop():null}
export function arrayPopAt(a:List,index:number){
  safeInteger(index)
  return index< -a.length||index>=a.length?null:a.splice(index,1)[0]
}
export function arrayRemoveAt(a:List,index:number){a.splice(indexOf(a,index),1)}
export function arrayClear(a:List){a.length=0}
export function arrayDuplicate(a:List,deep=false){
  return deep?deepCopy(a) as List:copyArrayType(a,a.slice())
}
function deepCopy(value:unknown,depth=0):unknown{
  if(depth>100)throw RangeError('Cannot copy a cyclic or deeply nested collection')
  if(Array.isArray(value))return copyArrayType(value,value.map(item=>deepCopy(item,depth+1)))
  if(value instanceof Map){
    const copy=copyDeclaration(value,new Map())
    for(const [key,item] of value)copy.set(checkedKey(deepCopy(key,depth+1)),deepCopy(item,depth+1))
    return copy
  }
  return value
}
export function variantDuplicate(target:unknown,deep=false):unknown{
  if(typeof deep!=='boolean')throw TypeError('Expected bool for duplicate')
  if(target instanceof Map)return dictionaryDuplicate(target,deep)
  if(Array.isArray(target))return arrayDuplicate(target,deep)
  if(target&&typeof target==='object'&&typeof (target as {duplicate?:unknown}).duplicate==='function')
    return (target as {duplicate(d?:boolean):unknown}).duplicate(deep)
  throw TypeError('Expected an Array, Dictionary or Resource for duplicate')
}
function equal(a:unknown,b:unknown,depth=0):boolean{
  if(a===b)return true
  if(a==null||b==null)return false
  if(depth>100)throw RangeError('Cannot compare cyclic or deeply nested collections')
  if(a instanceof Vector2)return b instanceof Vector2&&a.equals(b)
  if(a instanceof Vector2i)return b instanceof Vector2i&&a.equals(b)
  if(a instanceof Vector3)return b instanceof Vector3&&a.equals(b)
  if(a instanceof Vector3i)return b instanceof Vector3i&&a.equals(b)
  if(a instanceof Rect2)return b instanceof Rect2&&a.equals(b)
  if(a instanceof Rect2i)return b instanceof Rect2i&&a.equals(b)
  if(a instanceof Color)return b instanceof Color&&a.equals(b)
  if(a instanceof Vector4)return b instanceof Vector4&&a.equals(b)
  if(a instanceof Vector4i)return b instanceof Vector4i&&a.equals(b)
  if(a instanceof Quaternion)return b instanceof Quaternion&&a.equals(b)
  if(typeof GDMINI_SPACE_VALUES==='undefined'||GDMINI_SPACE_VALUES){
    const result=spaceEqual(a,b)
    if(result!==undefined)return result
  }
  if(Array.isArray(a))return Array.isArray(b)&&packedType(a)===packedType(b)&&a.length===b.length&&a.every((v,i)=>equal(v,b[i],depth+1))
  if(a instanceof Map){
    if(!(b instanceof Map)||a.size!==b.size)return false
    for(const [key,v] of a){
      const other=lookupKey(b,key,depth+1)
      if(!b.has(other)||!equal(v,b.get(other),depth+1))return false
    }
    return true
  }
  return false
}
export function variantEqual(a:unknown,b:unknown){return equal(a??null,b??null)}
export function arrayFind(a:List,value:unknown,start=0){
  safeInteger(start)
  if(start<0)return -1
  for(let i=start;i<a.length;i++)if(equal(a[i],value))return i
  return -1
}
export function arrayRFind(a:List,value:unknown,start=-1){
  safeInteger(start)
  if(start< -a.length)start=-1
  for(let i=Math.min(a.length-1,start<0?start+a.length:start);i>=0;i--)if(equal(a[i],value))return i
  return -1
}
export function arrayHas(a:List,value:unknown){return arrayFind(a,value)>=0}
export function variantContains(container:unknown,key:unknown):boolean {
  if(Array.isArray(container))return arrayHas(container,key)
  if(container instanceof Map)return dictionaryHas(container,key)
  if(typeof container==='string'&&typeof key==='string')return container.includes(key)
  throw TypeError('Unsupported membership test')
}
export function arrayErase(a:List,value:unknown){
  const i=arrayFind(a,value)
  if(i!==-1)a.splice(i,1)
}

// Coordinates are common keys in grids. A map owns its index, avoiding
// global interning or a full key scan on each lookup. Prefixes separate
// integer and floating point vectors with the same components.
function valueKey(v:unknown):string|undefined{
  if(v instanceof Vector2)return 'v2:'+v.x+','+v.y
  if(v instanceof Vector2i)return 'i2:'+v.x+','+v.y
  if(v instanceof Vector3)return 'v3:'+v.x+','+v.y+','+v.z
  if(v instanceof Vector3i)return 'i3:'+v.x+','+v.y+','+v.z
  if(v instanceof Vector4)return 'v4:'+v.x+','+v.y+','+v.z+','+v.w
  if(v instanceof Vector4i)return 'i4:'+v.x+','+v.y+','+v.z+','+v.w
  if(v instanceof Rect2||v instanceof Rect2i)return 'r:'+valueKey(v.position)+';'+valueKey(v.size)
  if(v instanceof Color)return 'c:'+v.r+','+v.g+','+v.b+','+v.a
  if(v instanceof Quaternion)return 'q:'+v.x+','+v.y+','+v.z+','+v.w
  if(typeof GDMINI_SPACE_VALUES==='undefined'||GDMINI_SPACE_VALUES)return spaceKey(v)
}
let keyIndexes:WeakMap<Dict,Map<string,unknown>>|undefined
function valueIndex(d:Dict){
  keyIndexes??=new WeakMap()
  let index=keyIndexes.get(d)
  if(!index){
    index=new Map()
    for(const v of d.keys()){
      const token=valueKey(v)
      if(token!==undefined)index.set(token,v)
    }
    keyIndexes.set(d,index)
  }
  return index
}
function checkedKey(k:unknown){
  if(k===null||typeof k==='string'||typeof k==='boolean'||Number.isSafeInteger(k)||k instanceof Map||Array.isArray(k)||k instanceof GDObject||valueKey(k)!==undefined)return k
  throw TypeError('Unsupported Dictionary key')
}
// Godot collection keys compare by content. Preserve the first inserted
// key identity and iteration order when an equivalent key is assigned.
function lookupKey(d:Dict,k:unknown,depth=0):unknown{
  const key=checkedKey(k)
  const token=valueKey(key)
  if(token!==undefined){
    const cached=valueIndex(d).get(token)
    return d.has(cached)&&cached!==undefined?cached:key
  }
  if((key instanceof Map||Array.isArray(key))&&!d.has(key))
    for(const existing of d.keys())if(equal(existing,key,depth))return existing
  return key
}
export function dictionary(...pairs:unknown[]):Dict {
  if(pairs.length%2)throw Error('Incomplete Dictionary entry')
  const result=new Map()
  for(let i=0;i<pairs.length;i+=2)dictionarySet(result,pairs[i],pairs[i+1])
  return result
}
// Object.freeze does not protect the storage inside a Map. Guard the methods
// that can mutate it, including writes dispatched through a Variant alias.
class ConstantDictionary extends Map<unknown,unknown> {
  override set(_key:unknown,_value:unknown):this{throw TypeError('Cannot modify a constant Dictionary')}
  override delete(_key:unknown):boolean{throw TypeError('Cannot modify a constant Dictionary')}
  override clear():void{throw TypeError('Cannot modify a constant Dictionary')}
}
export function constantDictionary(...pairs:unknown[]):Dict{
  const result=new ConstantDictionary()
  for(let i=0;i<pairs.length;i+=2)Map.prototype.set.call(result,lookupKey(result,pairs[i]),pairs[i+1])
  return Object.freeze(result)
}
export function dictionaryAt(d:Dict,key:unknown){
  key=lookupKey(d,key)
  if(!d.has(key))throw RangeError('Missing Dictionary key')
  return d.get(key)
}
export function dictionarySet(d:Dict,key:unknown,value:unknown){
  const canonical=lookupKey(d,key),token=valueKey(canonical)
  d.set(canonical,value)
  if(token!==undefined)valueIndex(d).set(token,canonical)
  return true
}
export function dictionarySize(d:Dict){return d.size}
export function dictionaryEmpty(d:Dict){return d.size===0}
export function dictionaryClear(d:Dict){d.clear();keyIndexes?.delete(d)}
function dictionaryList(d:Dict,items:unknown[],index:number){
  const type=typeNames(collectionTag(d))[index]
  return type&&type!=='Variant'?typedArray(items,type):items
}
export function dictionaryKeys(d:Dict){return dictionaryList(d,Array.from(d.keys()),0)}
export function dictionaryValues(d:Dict){return dictionaryList(d,Array.from(d.values()),1)}
export function dictionaryHas(d:Dict,key:unknown){return d.has(lookupKey(d,key))}
export function dictionaryErase(d:Dict,key:unknown){
  const removed=d.delete(lookupKey(d,key)),token=valueKey(key)
  if(removed&&token!==undefined)keyIndexes?.get(d)?.delete(token)
  return removed
}
export function dictionaryGet(d:Dict,key:unknown,fallback:unknown=null){
  key=lookupKey(d,key)
  return d.has(key)?d.get(key):fallback
}
export function dictionaryGetOrAdd(d:Dict,key:unknown,fallback:unknown=null){
  if(!dictionaryHas(d,key))dictionarySet(d,key,fallback)
  return dictionaryGet(d,key)
}
export function dictionaryAssign(d:Dict,other:Dict){
  if(d===other)return
  dictionaryClear(d)
  dictionaryMerge(d,other)
}
export function dictionarySort(d:Dict){
  const keys=dictionaryKeys(d)
  arraySort(keys)
  const values=keys.map(k=>d.get(k))
  dictionaryClear(d)
  keys.forEach((k,i)=>dictionarySet(d,k,values[i]))
}
export function dictionaryRecursiveEqual(d:Dict,other:Dict,depth:number){return equal(d,other,depth)}
export function dictionaryDuplicate(d:Dict,deep=false){
  return deep?deepCopy(d) as Dict:copyDeclaration(d,new Map(d))
}
export function dictionaryMerged(d:Dict,other:Dict,overwrite=false){
  const copy=copyDeclaration(d,new Map(d))
  dictionaryMerge(copy,other,overwrite)
  return copy
}
export function dictionaryMerge(d:Dict,other:Dict,overwrite=false){
  checkedBool(overwrite)
  for(const [key,v] of collectionDictionary(other))if(overwrite||!dictionaryHas(d,key))dictionarySet(d,key,v)
}
export function dictionaryFindKey(d:Dict,value:unknown){
  for(const [key,v] of d)if(equal(v,value))return key
  return null
}
export function arrayFront(a:List){return arrayAt(a,0)}
export function arrayBack(a:List){return arrayAt(a,-1)}
// Array uses one global rand() modulo the current length per draw. Using
// randi_range would change the stream for a singleton and on rejection.
export function arrayShuffle(a:List,random:RandomSource){
  for(let i=a.length-1;i>0;i--){
    const j=random.randi()%(i+1)
    const tmp=a[i];a[i]=a[j];a[j]=tmp
  }
}
export function arrayPickRandom(a:List,random:RandomSource){
  if(!a.length)return null
  return a[random.randi()%a.length]
}
export function arrayCount(a:List,value:unknown){
  let n=0
  for(let i=0;i<a.length;i++)if(equal(a[i],value))n++
  return n
}
export function arrayReverse(a:List){a.reverse()}
function compareValues(a:unknown,b:unknown):number{
  if(typeof a==='number'&&typeof b==='number')return a-b
  if(typeof a==='string'&&typeof b==='string'){
    if(a===b)return 0
    const x=Array.from(a),y=Array.from(b)
    for(let i=0;i<Math.min(x.length,y.length);i++){
      if(x[i]!==y[i])return x[i].codePointAt(0)!-y[i].codePointAt(0)!
    }
    return x.length-y.length
  }
  if(a&&b&&typeof a==='object'&&typeof b==='object'&&a.constructor===b.constructor&&'x' in a&&'x' in b&&'y' in a&&'y' in b){
    if(a.x!==b.x)return Number(a.x)-Number(b.x)
    if(a.y!==b.y)return Number(a.y)-Number(b.y)
    if('z' in a&&'z' in b&&a.z!==b.z)return Number(a.z)-Number(b.z)
    if('w' in a&&'w' in b)return Number(a.w)-Number(b.w)
  }
  return 0
}
export function arraySort(a:List){a.sort(compareValues)}
export function arrayBSearch(a:List,value:unknown,before=true){
  let lower=0,upper=a.length
  while(lower<upper){
    const mid=lower+Math.floor((upper-lower)/2),cmp=compareValues(a[mid],value)
    if(cmp<0||!before&&cmp===0)lower=mid+1
    else upper=mid
  }
  return lower
}
export function arrayMax(a:List){
  if(!a.length)return null
  let best=a[0]
  for(let i=1;i<a.length;i++)if((a[i] as number)>(best as number))best=a[i]
  return best
}
export function arrayMin(a:List){
  if(!a.length)return null
  let best=a[0]
  for(let i=1;i<a.length;i++)if((a[i] as number)<(best as number))best=a[i]
  return best
}
export function copyArrayType(source:List,items:List){
  const kind=packedType(source)
  if(kind===29||kind===30||kind===31||kind===32||kind===33||kind===34||kind===35||kind===36||kind===37||kind===38)return markPacked(items,kind)
  const element=elementName(source)
  return element?typedArray(items,element):items
}
function defaultElement(type:string|undefined){
  switch(type){
    case 'int':case 'float':return 0
    case 'bool':return false
    case 'String':case 'StringName':case 'NodePath':return ''
    case 'Array':return []
    case 'Dictionary':return new Map()
    case 'Vector2':return new Vector2()
    case 'Vector2i':return new Vector2i()
    case 'Vector3':return new Vector3()
    case 'Vector3i':return new Vector3i()
    case 'Vector4':return new Vector4()
    case 'Vector4i':return new Vector4i()
    case 'Quaternion':return new Quaternion()
    case 'Rect2':return new Rect2()
    case 'Rect2i':return new Rect2i()
    case 'Color':return new Color()
    case 'Signal':return new Signal()
    default:
      if(typeof GDMINI_SPACE_VALUES==='undefined'||GDMINI_SPACE_VALUES)return spaceDefault(type)??null
      return null
  }
}
export function arrayResize(a:List,size:number,element=elementName(a)){
  safeInteger(size)
  if(size<0)return 1
  const old=a.length
  a.length=size
  for(let i=old;i<size;i++)a[i]=defaultElement(element)
  return 0
}
export function arrayFill(a:List,value:unknown){a.fill(value)}
export function arrayAssign(a:List,other:List){
  scriptArray(other)
  if(a===other)return
  a.length=0
  arrayAppendAll(a,other)
}
export function dictionaryHasAll(d:Dict,keys:List){
  for(const k of collectionArray(keys))if(!dictionaryHas(d,k))return false
  return true
}
export function arrayInsert(a:List,position:number,value:unknown){
  safeInteger(position)
  if(position<0)position+=a.length
  if(position<0||position>a.length)throw RangeError('Array.insert outside supported range')
  a.splice(position,0,value)
  return 0
}
export function arraySlice(a:List,begin:number,end=2147483647,step=1,deep=false){
  safeInteger(begin);safeInteger(end);safeInteger(step)
  if(step===0)throw RangeError('Array.slice cannot use a zero step')
  const size=a.length
  const result=copyArrayType(a,[])
  if(!size||step<0&&begin< -size||step>0&&begin>=size)return result
  begin=Math.max(-size,Math.min(size-1,begin))
  end=Math.max(-size-1,Math.min(size,end))
  if(begin<0)begin+=size
  if(end<0)end+=size
  if((end-begin)*step<0)throw RangeError('Invalid Array.slice direction')
  for(let i=begin;step>0?i<end:i>end;i+=step)result.push(deep?deepCopy(a[i]):a[i])
  return result
}

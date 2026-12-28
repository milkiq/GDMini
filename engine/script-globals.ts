// Linkable GlobalScope functions. Integer checks and vector rounding match
// the shared value domain; unused functions are removed by the bundler.
import {GDObject,RefCounted,Signal,is_instance_valid} from './object.js'
import {InstanceRandom} from './random.js'
import {str} from './text-values.js'
export {formatReal,str} from './text-values.js'
import {isRID} from './variants.js'
import {Vector2,Vector2i,Vector3,Vector3i,Vector4,Vector4i,Quaternion,Color,Rect2,Rect2i,safeInteger,vectorLerp,packedType} from './value.js'
import {spaceTag} from './space-data.js'
declare const GDMINI_SPACE_VALUES:boolean

export {TranslationServer} from './translation.js'

export {Time} from './time.js'

export {Engine} from './engine-state.js'

export function checkedSettingKey(value:unknown,...known:string[]){
  if(typeof value!=='string'||!known.includes(value))throw TypeError('Project setting outside verified keys')
  return value
}
import {ProjectValues,type PublicSettings} from './project-values.js'
export class ProjectSettings extends ProjectValues{
  readonly #paths:Map<string,string>
  constructor(private readonly config:{width:number;height:number;physics_interpolation?:boolean;jitter?:number;fps:number;
      locale_fallback?:string;locale_test?:string;translations?:readonly {path:string}[];
      public_settings?:PublicSettings;resource_settings?:readonly (readonly [string,string])[];project_classes?:readonly Record<string,unknown>[]},features?:readonly string[]){
    super(config?.public_settings,features)
    this.#paths=new Map(config?.resource_settings)
  }
  get_global_class_list(){
    if(!this.config.project_classes)throw TypeError('No linked project class scope')
    return this.config.project_classes.map(row=>new Map(Object.entries(row)))
  }
  override has_setting(key:string){
    return super.has_setting(key)||this.#paths.has(key)||['display/window/size/viewport_width','display/window/size/viewport_height',
      'physics/common/physics_interpolation','physics/common/physics_jitter_fix','physics/common/physics_ticks_per_second',
      'internationalization/locale/fallback','internationalization/locale/test','internationalization/locale/translations'].includes(key)
  }
  override get_setting(key:string,_fallback:unknown=null){
    if(super.has_setting(key))return super.get_setting(key)
    if(this.#paths.has(key))return this.#paths.get(key)!
    switch(key){
      case 'display/window/size/viewport_width':return this.config.width
      case 'display/window/size/viewport_height':return this.config.height
      case 'physics/common/physics_interpolation':return this.config.physics_interpolation??false
      case 'physics/common/physics_jitter_fix':return this.config.jitter??0.5
      case 'physics/common/physics_ticks_per_second':return this.config.fps
      case 'internationalization/locale/fallback':return this.config.locale_fallback??'en'
      case 'internationalization/locale/test':return this.config.locale_test??''
      case 'internationalization/locale/translations':return this.config.translations?.map(t=>t.path)??[]
      default:throw Error('Project setting not linked: '+key)
    }
  }
}

export const cos=Math.cos,sin=Math.sin,abs=Math.abs,absf=Math.abs,absi=Math.abs
export const sqrt=Math.sqrt,asin=Math.asin,acos=Math.acos,atan=Math.atan,atan2=Math.atan2,exp=Math.exp,log=Math.log
export const maxf=Math.max,maxi=Math.max,minf=Math.min,mini=Math.min
export const max=Math.max,min=Math.min,pow=Math.pow
export function fmod(x:number,y:number){return x%y}
export function fposmod(x:number,y:number){
  const r=x%y
  return (r<0&&y>0||r>0&&y<0?r+y:r)+0
}
export function posmod(x:number,y:number){
  if(!safeInteger(y))throw RangeError('Integer modulo by zero')
  return fposmod(safeInteger(x),y)
}
export {wrapf} from './game-math.js'
export function smoothstep(from:number,to:number,x:number){
  if(is_equal_approx(from,to))return x<=from?0:1
  const t=clampf((x-from)/(to-from),0,1)
  return t*t*(3-2*t)
}
export function move_toward(from:number,to:number,delta:number){
  return Math.abs(to-from)<=delta?to:from+Math.sign(to-from)*delta
}
export const floorf=Math.floor,ceilf=Math.ceil
export function ceili(n:number){return safeInteger(Math.ceil(n))||0}
export function roundf(x:number){return x<0?-Math.round(-x):Math.round(x)}
export function snappedf(x:number,step:number){return step!==0?Math.floor(x/step+0.5)*step:x}
export function signf(x:number){return Math.sign(x)}
export function signi(x:number){return Math.sign(safeInteger(x))||0}
export function sign(x:unknown){
  if(typeof x==='number')return Math.sign(x)||0
  if(x instanceof Vector2)return new Vector2(Math.sign(x.x)||0,Math.sign(x.y)||0)
  if(x instanceof Vector2i)return new Vector2i(Math.sign(x.x)||0,Math.sign(x.y)||0)
  throw TypeError('Expected a number or Vector2 for sign')
}
export function floor(x:unknown){
  if(typeof x==='number')return Math.floor(x)
  if(x instanceof Vector2)return new Vector2(Math.floor(x.x),Math.floor(x.y))
  throw TypeError('Expected a number or Vector2 for floor')
}
export function ceil(x:unknown){
  if(typeof x==='number')return Math.ceil(x)
  if(x instanceof Vector2)return new Vector2(Math.ceil(x.x),Math.ceil(x.y))
  throw TypeError('Expected a number or Vector2 for ceil')
}
export function round(x:unknown){
  if(typeof x==='number')return roundf(x)
  if(x instanceof Vector2)return new Vector2(roundf(x.x),roundf(x.y))
  throw TypeError('Expected a number or Vector2 for round')
}
export function snapped(x:unknown,step:unknown){
  const snap=snappedf
  if(typeof x==='number'&&typeof step==='number')return snap(x,step)
  if(x instanceof Vector2&&step instanceof Vector2)return new Vector2(snap(x.x,step.x),snap(x.y,step.y))
  if(x instanceof Vector2i&&step instanceof Vector2i)return new Vector2i(snap(x.x,step.x),snap(x.y,step.y))
  throw TypeError('Unsupported snapped operands')
}
export function deg_to_rad(deg:number){return deg*Math.PI/180}
export function rad_to_deg(rad:number){return rad*180/Math.PI}
export function is_equal_approx(a:number,b:number){
  if(a===b)return true
  const tol=Math.max(1e-5,1e-5*Math.abs(a))
  return Math.abs(a-b)<tol
}
export function is_zero_approx(x:number){return Math.abs(x)<1e-5}
export {OS} from './platform.js'
export function floori(n:number){return safeInteger(Math.floor(n))}
export function roundi(n:number){return safeInteger(n<0?-Math.round(-n):Math.round(n))||0}
export function clampf(n:number,lo:number,hi:number){return n<lo?lo:n>hi?hi:n}
export const clampi=clampf
export function lerpf(a:number,b:number,t:number){return a+(b-a)*t}
export function lerp_angle(a:number,b:number,t:number){
  const turn=Math.PI*2,d=(b-a)%turn
  return a+((2*d)%turn-d)*t
}
export function lerp(a:unknown,b:unknown,t:number){
  if(typeof a==='number'&&typeof b==='number')return lerpf(a,b,t)
  if(a instanceof Vector2&&b instanceof Vector2)return vectorLerp(a,b,t)
  if(a instanceof Color&&b instanceof Color){
    const c=(x:number,y:number)=>Math.fround(Math.fround(y-x)*Math.fround(t))+x
    return new Color(c(a.r,b.r),c(a.g,b.g),c(a.b,b.b),c(a.a,b.a))
  }
  throw TypeError('Expected two numbers, Vector2 or Color values')
}

export function stringPadZeros(value:string,digits:number){
  const chars=Array.from(value)
  const point=chars.indexOf('.'),end=point<0?chars.length:point
  if(end===0)return value
  let i=0
  while(i<end&&(chars[i]<'0'||chars[i]>'9'))i++
  const count=safeInteger(digits)-(end-i)
  return count<=0?value:chars.slice(0,i).join('')+'0'.repeat(count)+chars.slice(i).join('')
}
export function stringStrip(value:string,left=true,right=true){
  let from=0,to=value.length
  if(left)while(from<to&&value.charCodeAt(from)<=32)from++
  if(right)while(to>from&&value.charCodeAt(to-1)<=32)to--
  return value.slice(from,to)
}
export function stringLength(value:string){return Array.from(value).length}
export function stringIsEmpty(value:string){return !value.length}
export function stringReplace(value:string,what:string,withValue:string){
  return what?value.split(what).join(withValue):value
}
function formatToken(kind:string,flags:string,width:number,precision:number,value:unknown):string{
  let body:string,sign=''
  if(kind==='s')body=str(value)
  else{
    if(typeof value!=='number'||!Number.isFinite(value))throw TypeError('Expected a numeric format argument')
    if(kind==='f'){
      body=Math.abs(value).toFixed(precision)
      if(value<0||Object.is(value,-0))sign='-'
    }else{
      const n=Math.trunc(value)
      if(!Number.isSafeInteger(n))throw TypeError('Expected an integer format argument')
      body=Math.abs(n).toString(kind==='d'?10:kind==='o'?8:16)
      if(kind==='X')body=body.toUpperCase()
      if(n<0)sign='-'
    }
    if(!sign&&flags.includes('+'))sign='+'
  }
  const count=Math.max(0,width-sign.length-stringLength(body))
  if(flags.includes('-'))return sign+body+' '.repeat(count)
  if(kind!=='s'&&flags.includes('0'))return sign+'0'.repeat(count)+body
  return ' '.repeat(count)+sign+body
}
export function formatText(format:string,value:string){
  if(typeof value!=='string')throw TypeError('Expected a String')
  return formatValues(format,[value])
}
export function formatSingle(format:string,value:unknown){
  return formatValues(format,Array.isArray(value)?value:[value])
}
export function formatValues(format:string,values:readonly unknown[]){
  if(typeof format!=='string'||!Array.isArray(values))throw TypeError('Expected a format String and arguments')
  let index=0
  const result=format.replace(/%%|%([-+0]*)([1-9]\d*)?(?:\.(\d*))?([sdfoxX])|%/g,(field,flags,width,precision,kind,at)=>{
    if(field==='%%')return '%'
    if(!kind)throw TypeError('Unsupported or incomplete format specifier: '+format.slice(at,at+16))
    if(index===values.length)throw RangeError('Missing format argument')
    return formatToken(kind,flags,Number(width??0),Number(precision??6),values[index++])
  })
  if(index!==values.length)throw RangeError('Unused format arguments')
  return result
}
export function stringBaseDir(path:string){
  const scheme=path.indexOf('://'),drive=path.search(/:[/\\]/)
  let end=scheme>=0?scheme+3:drive>=0?drive+2:0
  if(!end&&(/^(?:\/\/|\\\\)/).test(path)){
    const first=path.slice(2).search(/[/\\]/)+2
    if(first>1){
      const next=path.slice(first+1).search(/[/\\]/)
      if(next>=0)end=first+2+next
    }
  }
  if(!end&&path.startsWith('/'))end=1
  return path.slice(0,Math.max(end,path.lastIndexOf('/'),path.lastIndexOf('\\')))
}
export function stringAt(value:string,index:number){
  const glyphs=Array.from(value)
  safeInteger(index)
  if(index<0)index+=glyphs.length
  if(index<0||index>=glyphs.length)throw RangeError('String index out of bounds')
  return glyphs[index]
}
export function checkedNodePath(value:unknown,allowSceneRoot=false):string{
  if(typeof value!=='string'||value.startsWith('/')&&!(allowSceneRoot&&(value==='/root'||value.startsWith('/root/')))||value.includes(':')||
     value.split('/').some(part=>part.startsWith('%')&&(part.length<2||part.slice(1).includes('%'))))
    throw TypeError(allowSceneRoot?'Expected a scene node path':'Expected a relative node path')
  return value
}

type NativeConstructor=abstract new(...args:never[])=>GDObject
// A validated ClassDB call ignores a same-named GDScript method. A Variant
// call tries that script method first (even on a native class-name query).
export function scriptIsClass(value:unknown,name:string,native:NativeConstructor|null,overrides:NativeConstructor[]){
  if(!is_instance_valid(value))throw TypeError('Expected a live Object')
  if(overrides.some(type=>value instanceof type)){
    const method=(value as GDObject&{is_class(name:string):boolean}).is_class
    if(typeof method!=='function')throw TypeError('Missing linked script override')
    return method.call(value,name)
  }
  return native!==null&&value instanceof native
}
export function stringBeginsWith(value:string,prefix:string){return value.startsWith(prefix)}
export function stringEndsWith(value:string,suffix:string){return value.endsWith(suffix)}

export function print(write:(text:string)=>void,...values:unknown[]){write(str(...values))}
export const printerr=print,printraw=print
export function printt(write:(text:string)=>void,...values:unknown[]){write(values.map(v=>str(v)).join('\t'))}
// Release exports do not turn on verbose editor logging.
export function print_verbose(_write:(text:string)=>void,..._values:unknown[]){}
export const print_rich=print // Persist BBCode in the host log, without UI styling.
export const push_warning=print,push_error=print
export function prints(write:(text:string)=>void,...values:unknown[]){write(values.map(v=>str(v)).join(' '))}

// Static tags disambiguate values sharing a JS representation. A dynamic
// integer-like float cannot be distinguished from int after type erasure.
export function gdType(value:unknown,tag='Variant'):number {
  if(tag==='RID'||isRID(value))return 23
  if(value==null)return tag==='Callable'?25:tag==='Signal'?26:0
  if(typeof value==='boolean')return 1
  if(typeof value==='bigint')return 2
  if(typeof value==='number'){
    if(tag==='int')return 2
    if(tag==='float'||!Number.isInteger(value))return 3
    throw TypeError('Ambiguous numeric Variant in typeof')
  }
  if(typeof value==='string')return tag==='StringName'?21:tag==='NodePath'?22:4
  if(value instanceof Vector2)return 5
  if(value instanceof Vector2i)return 6
  if(value instanceof Rect2)return 7
  if(value instanceof Rect2i)return 8
  if(value instanceof Vector3)return 9
  if(value instanceof Vector3i)return 10
  if(tag==='Transform2D')return 11
  if(value instanceof Vector4)return 12
  if(value instanceof Vector4i)return 13
  if(value instanceof Quaternion)return 15
  if(typeof GDMINI_SPACE_VALUES==='undefined'||GDMINI_SPACE_VALUES){
    const kind=spaceTag(value)
    if(kind!==undefined)return kind
  }
  if(value instanceof Color)return 20
  if(value instanceof GDObject)return 24
  if(typeof value==='function')return 25
  if(value instanceof Signal)return 26
  if(value instanceof Map)return 27
  if(Array.isArray(value)){
    if(tag==='PackedByteArray')return 29
    if(tag==='PackedVector2Array')return 35
    if(tag==='PackedFloat32Array')return 32
    if(tag==='PackedInt32Array')return 30
    if(tag==='PackedInt64Array')return 31
    if(tag==='PackedFloat64Array')return 33
    if(tag==='PackedVector3Array')return 36
    if(tag==='PackedVector4Array')return 38
    if(tag==='PackedStringArray')return 34
    if(tag==='PackedColorArray')return 37
    return packedType(value)
  }
  throw TypeError('Unknown Variant type')
}
export {gdType as typeof}

// RandomNumberGenerator uses RandomPCG's float distribution, which consumes
// an exponent draw and a significand draw. Global randf uses one draw.
export class RandomNumberGenerator extends RefCounted {
  readonly #stream=new InstanceRandom()
  get seed(){return this.#stream.seed}
  set seed(v:number){this.#stream.seed=v}
  get_seed(){return this.seed}
  set_seed(v:number){this.seed=v}
  randomize(){this.#stream.randomize()}
  randi(){return this.#stream.randi()}
  randi_range(a:number,b:number){return this.#stream.randi_range(a,b)}
  randf(){return this.#stream.randf()}
  randf_range(a:number,b:number){return this.#stream.randf_range(a,b)}
  randfn(mean=0,deviation=1){return this.#stream.randfn(mean,deviation)}
  rand_weighted(weights:number[]){return this.#stream.rand_weighted(weights)}
}

import {GDObject,Signal,alive,is_instance_valid} from '../object.js'
import {Vector2i,Rect2i} from '../value.js'
import {RandomStream,randf_range} from '../random.js'
import {arrayType,Dictionary,fromJSON} from './containers.js'
import {geometry} from './geometry.js'
import {BitmapImage,Texture} from './resources.js'
import {approx,clamp,truth,valueStatic,valueType} from './values.js'
import type {World} from './contracts.js'

export function* range(from:number,to?:number,step=1){
  if(to===undefined){to=from;from=0}
  if(!step)throw RangeError('Zero range step')
  for(let i=from;step<0?i>to:i<to;i+=step)yield i
}
function dateParts(s:string){
  const d=new Date(s)
  return fromJSON({year:d.getUTCFullYear(),month:d.getUTCMonth()+1,day:d.getUTCDate(),
    weekday:d.getUTCDay(),hour:d.getUTCHours(),minute:d.getUTCMinutes(),second:d.getUTCSeconds()})
}
const mod=(x:number,y:number)=>((x%y)+y)%y
const round=(x:number)=>Math.sign(x)*Math.round(Math.abs(x))
const angle=(a:number,b:number)=>{const delta=(b-a)%(2*Math.PI);return (2*delta)%(2*Math.PI)-delta}
const kinds=['Nil','bool','int','float','String','Vector2','Vector2i','Rect2','Rect2i','Vector3','Vector3i',
  'Transform2D','Vector4','Vector4i','Plane','Quaternion','AABB','Basis','Transform3D','Projection','Color',
  'StringName','NodePath','RID','Object','Callable','Signal','Dictionary','Array','PackedByteArray','PackedInt32Array',
  'PackedInt64Array','PackedFloat32Array','PackedFloat64Array','PackedStringArray','PackedVector2Array','PackedVector3Array',
  'PackedColorArray','PackedVector4Array']
function kindOf(v:any){
  if(v==null)return 0
  switch(typeof v){
    case 'boolean':return 1
    case 'number':return Number.isInteger(v)?2:3
    case 'string':return 4
    case 'function':return 25
  }
  if(v instanceof Signal)return 26
  if(v instanceof Dictionary)return 27
  if(Array.isArray(v))return Math.max(28,kinds.indexOf(arrayType(v)))
  return kinds.indexOf(valueType(v)??'Object')
}
export function utilities(world:World,random:RandomStream){
  return Object.assign(Object.create(null),{
    abs:Math.abs,absf:Math.abs,absi:Math.abs,asin:Math.asin,acos:Math.acos,atan:Math.atan,atan2:Math.atan2,
    cos:Math.cos,sin:Math.sin,tan:Math.tan,pow:Math.pow,sqrt:Math.sqrt,exp:Math.exp,log:Math.log,
    min:Math.min,minf:Math.min,mini:Math.min,max:Math.max,maxf:Math.max,maxi:Math.max,
    floor:Math.floor,floorf:Math.floor,floori:Math.floor,ceil:Math.ceil,ceilf:Math.ceil,ceili:Math.ceil,
    clamp,clampf:clamp,clampi:clamp,round,roundf:round,roundi:round,sign:Math.sign,signi:Math.sign,signf:Math.sign,
    is_finite:Number.isFinite,is_equal_approx:approx,is_zero_approx:(x:number)=>Math.abs(x)<.00001,
    is_instance_valid,is_instance_id_valid:(id:number)=>world.globals.$ids.get(id)?.[alive]===true,
    deg_to_rad:(x:number)=>x*Math.PI/180,rad_to_deg:(x:number)=>x*180/Math.PI,
    fmod:(x:number,y:number)=>x%y,fposmod:mod,posmod:mod,wrapf:(x:number,a:number,b:number)=>a===b?a:a+mod(x-a,b-a),
    lerpf:(x:number,y:number,t:number)=>x+(y-x)*t,inverse_lerp:(x:number,y:number,t:number)=>(t-x)/(y-x),
    lerp_angle:(x:number,y:number,t:number)=>x+angle(x,y)*t,angle_difference:angle,
    move_toward:(x:number,y:number,d:number)=>Math.abs(y-x)<=d?y:x+Math.sign(y-x)*d,
    pingpong:(x:number,len:number)=>len?len-Math.abs(mod(x,2*len)-len):0,
    snappedf:(x:number,k:number)=>k?Math.floor(x/k+.5)*k:x,
    smoothstep:(a:number,b:number,x:number)=>{
      const t=a===b?Number(x>=a):clamp((x-a)/(b-a),0,1)
      return t*t*(3-2*t)
    },
    randf:()=>random.randf(),randi:()=>random.randi(),
    randf_range:(x:number,y:number)=>randf_range(random,x,y),
    randi_range:(x:number,y:number)=>random.randi_range(x,y),
    randfn:(mean=0,dev=1)=>mean+dev*Math.cos(2*Math.PI*random.randf())*Math.sqrt(-2*Math.log(Math.max(1e-10,random.randf()))),
    typeof:kindOf,range:(...args:[number,number?,number?])=>[...range(...args)],
    load:(key:string)=>world.load(key),str:(...args:any[])=>args.map(x=>x==null?'<null>':String(x)).join(''),
    print:(...args:any[])=>world.host.log?.('log',...args),
    push_error:(...args:any[])=>world.host.log?.('error',...args),
    push_warning:(...args:any[])=>world.host.log?.('warn',...args),
    error_string:(err:number)=>String(err)
  })
}

export class Services {
  private saved=new Map<string,string>()
  private pending=new Map<number,()=>void>()
  private serial=0
  private started=Date.now()
  private muted=new Set<string>()
  private db=new Map<string,number>()
  private files:Set<string>
  readonly globals:Record<string,any>
  constructor(readonly world:World){
    const p=world.project
    this.files=new Set([...Object.keys(p.catalog),...Object.keys(p.textures),...Object.keys(p.scenes),...Object.keys(p.dataFiles)])
    const makeSafeArea=()=>{
      const s=world.host.safeArea
      return s?new Rect2i(new Vector2i(s.left,s.top),new Vector2i(s.width,s.height)):new Rect2i(new Vector2i(),world.screen)
    }
    const list=(path:string)=>{
      const dir=path.endsWith('/')?path:path+'/'
      return [...new Set([...this.files].filter(f=>f.startsWith(dir)&&!f.includes('::')).map(f=>{
        const name=f.slice(dir.length),end=name.indexOf('/')
        return end<0?name:name.slice(0,end+1)
      }))].sort()
    }
    const exists=(path:string,hint='')=>{
      const key=p.aliases[path]??path
      if(!this.files.has(key))return false
      // Raw FileAccess text can appear in directory listings, but has no
      // Resource factory and must never get a successful threaded ticket.
      const kind=p.textures[key]?'Texture2D':p.scenes[key]?'PackedScene':p.catalog[key]?.kind
      return !!kind&&(!hint||hint==='Resource'||kind===hint||!!p.lineage[kind]?.includes(hint))
    }
    this.globals=Object.assign(Object.create(null),{
      $ids:new Map(),Geometry2D:geometry,
      Projection:{},Engine:{get_main_loop:()=>world.tree,get_process_frames:()=>world.frame,
        has_singleton:()=>false,get_singleton:()=>null},
      RenderingServer:{frame_pre_draw:new Signal(),frame_post_draw:new Signal(),
        canvas_item_set_custom_rect:(item:any,enabled:boolean,rect:any)=>{item.$customRect=enabled?rect:null}},
      AudioServer:{get_bus_index:(name:string)=>name,set_bus_mute:(name:string,v:boolean)=>{
        if(v)this.muted.add(name);else this.muted.delete(name);world.updateMix()
      },set_bus_volume_db:(name:string,v:number)=>{this.db.set(name,v);world.updateMix()},
        add_bus_effect:(name:string,effect:GDObject)=>{this.globals.AudioServer[name]=effect}},
      DisplayServer:{get_display_safe_area:makeSafeArea,window_get_size:()=>world.screen,
        accessibility_should_reduce_animation:()=>false},
      Input:{vibrate_handheld:(ms:number)=>world.host.vibrate?.(ms)},
      OS:{get_cmdline_user_args:()=>world.host.args?.slice()??[],is_debug_build:()=>false,
        get_locale_language:()=>world.host.locale?.split(/[-_]/)[0]??'en',
        has_feature:(key:string)=>key==='web'?!world.host.mobile:key==='mobile'&&!!world.host.mobile},
      Time:{get_ticks_msec:()=>Date.now()-this.started,get_unix_time_from_system:()=>Date.now()/1000,
        get_date_string_from_system:(utc=false)=>new Date(Date.now()-(utc?0:new Date().getTimezoneOffset()*60000)).toISOString().slice(0,10),
        get_unix_time_from_datetime_string:(s:string)=>Date.parse(s)/1000,
        get_datetime_dict_from_datetime_string:dateParts},
      TranslationServer:{get_locale:()=>world.locale,set_locale:(locale:string)=>{world.locale=locale},
        translate:(key:string)=>world.tr(key)},
      ProjectSettings:{get_setting_with_override:(key:string,otherwise:any=null)=>
        key==='rendering/lights_and_shadows/directional_shadow/size'?2048:otherwise},
      ResourceLoader:{exists,list_directory:list,load:(path:string)=>world.load(path),
        preload:async(path:string)=>world.load(path),release:()=>{},
        load_threaded_request:(path:string,hint='')=>exists(path,hint)?0:7,
        load_threaded_get_status:(path:string,progress?:number[])=>{
          const ready=exists(path)
          if(progress){progress.length=1;progress[0]=ready?1:0}
          return ready?3:0
        },
        load_threaded_get:(path:string)=>world.load(path)},
      WorkerThreadPool:{
        add_task:(fn:()=>void)=>{
          const id=++this.serial
          this.pending.set(id,fn)
          world.tree.defer(()=>this.finishTask(id))
          return id
        },
        is_task_completed:(id:number)=>!this.pending.has(id),
        wait_for_task_completion:(id:number)=>this.finishTask(id)
      }
    })
  }
  private finishTask(id:number){
    const fn=this.pending.get(id)
    if(fn){this.pending.delete(id);fn()}
    return 0
  }
  gain(bus:string,volume:number){
    return this.muted.has(bus)||this.muted.has('Master')?0:
      Math.min(1,10**((volume+(this.db.get(bus)??0)+(this.db.get('Master')??0))/20))
  }
  private storageKey(path:string){
    if(!/^user:\/\/[^\\/:\0]+$/.test(path))throw TypeError('Only flat user:// save files are writable')
    return 'gdmini/'+(this.world.project.project.name??this.world.project.project.entry)+'/'+path.slice(7)
  }
  private read(path:string):string|null{
    if(path.startsWith('res://'))return this.world.project.dataFiles[path]??null
    const key=this.storageKey(path)
    return this.world.host.storage?.read(key)??this.saved.get(key)??null
  }
  private write(path:string,data:string|null){
    const key=this.storageKey(path)
    this.world.host.storage?.write(key,data)
    if(data==null)this.saved.delete(key)
    else this.saved.set(key,data)
  }
  staticCall(type:string,name:string,...args:any[]):any{
    const [a,b,c]=args
    switch(type+'.'+name){
      case 'JSON.parse_string':try{return fromJSON(JSON.parse(a))}catch{return null}
      case 'JSON.stringify':return JSON.stringify(a,null,b)
      case 'FileAccess.get_file_as_string':return this.read(a)??''
      case 'FileAccess.file_exists':return this.read(a)!=null
      case 'FileAccess.get_open_error':return 0
      case 'FileAccess.open':{
        if(b===1){const text=this.read(a);return text==null?null:{get_as_text:()=>text,close:()=>{}}}
        if(b!==2||!a.startsWith('user://'))return null
        this.storageKey(a)
        let body=''
        return {store_string:(text:string)=>{body+=text;return true},close:()=>this.write(a,body)}
      }
      case 'DirAccess.rename_absolute':case 'DirAccess.copy_absolute':{
        this.storageKey(a);this.storageKey(b)
        const text=this.read(a)
        if(text==null)return 7
        this.write(b,text)
        if(name==='rename_absolute')this.write(a,null)
        return 0
      }
      case 'Image.create_empty':case 'Image.create':return new BitmapImage(this.world,'Image').init(a,b)
      case 'ImageTexture.create_from_image':return Texture.fromImage(a)
      default:return valueStatic(type,name,args)
    }
  }
}

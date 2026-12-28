import {GDObject,Signal,InstanceScope,weakref,is_instance_valid} from '../object.js'
import {Time} from '../time.js'
import {linear_to_db,db_to_linear} from '../audio-server.js'
declare const GDMINI_SPATIAL_AUDIO_LEVELS:boolean
import {GDJSON} from '../godot-json.js'
import {is_same,type_convert} from '../variant-utility.js'
import {hash} from '../variant-hash.js'
declare const GDMINI_VARIANT_HASH:boolean
import {str} from '../text-values.js'
import {Marshalls} from '../marshalls.js'
import {var_to_bytes,bytes_to_var} from '../variant-binary.js'
import {var_to_str,str_to_var} from '../variant-text.js'
import {DirAccess,FileAccess,UserFiles} from '../files.js'
import {TLSOptions} from '../network.js'
import {Vector3} from '../value.js'
import {ResourceIndex} from '../resource-index.js'
import {ResourceUID} from '../resource-uid.js'
import {ClassDB} from '../class-database.js'
import {Performance} from '../performance.js'
declare const GDMINI_PERFORMANCE:boolean
declare const GDMINI_CLASS_DATABASE:boolean
declare const GDMINI_RESOURCE_UID:boolean
import {ProjectValues} from '../project-values.js'
declare const GDMINI_SPATIAL_SETTINGS:boolean
declare const GDMINI_RESOURCE_INDEX:boolean
import {OS} from '../platform.js'
import {DisplayServer} from '../viewport.js'
import {RandomStream,randf_range,randfn,randomize,rand_from_seed} from '../random.js'
import * as gameMath from '../game-math.js'
import {arrayType,Dictionary} from './containers.js'
import {Geometry2D} from '../geometry-queries.js'
import {BitmapImage,Texture} from './resources.js'
import {approx,clamp,truth,valueStatic,valueType,interpolateValue} from './values.js'
import type {World} from './contracts.js'

declare const GDMINI_SPATIAL_GEOMETRY:boolean
declare const GDMINI_SPATIAL_OS:boolean
declare const GDMINI_SPATIAL_DISPLAY:boolean

declare const GDMINI_GAME_MATH:boolean
declare const GDMINI_JSON:boolean
declare const GDMINI_VALUE_CONVERSION:boolean
declare const GDMINI_VALUE_TEXT:boolean
declare const GDMINI_VARIANT_TEXT:boolean
declare const GDMINI_VARIANT_BINARY:boolean
declare const GDMINI_FILES:boolean
declare const GDMINI_TEMP_FILES:boolean
declare const GDMINI_COMPRESSED_FILE:boolean
declare const GDMINI_MARSHALLS:boolean
declare const GDMINI_TLS_OPTIONS:boolean
declare const GDMINI_SCRIPT_TIME:boolean
export function* range(from:number,to?:number,step=1){
  if(to===undefined){to=from;from=0}
  if(!step)throw RangeError('Zero range step')
  for(let i=from;step<0?i>to:i<to;i+=step)yield i
}
const mod=(x:number,y:number)=>((x%y)+y)%y
const round=(x:number)=>Math.sign(x)*Math.round(Math.abs(x))
const angle=(a:number,b:number)=>{const delta=(b-a)%(2*Math.PI);return (2*delta)%(2*Math.PI)-delta}
const kinds=['Nil','bool','int','float','String','Vector2','Vector2i','Rect2','Rect2i','Vector3','Vector3i',
  'Transform2D','Vector4','Vector4i','Plane','Quaternion','AABB','Basis','Transform3D','Projection','Color',
  'StringName','NodePath','RID','Object','Callable','Signal','Dictionary','Array','PackedByteArray','PackedInt32Array',
  'PackedInt64Array','PackedFloat32Array','PackedFloat64Array','PackedStringArray','PackedVector2Array','PackedVector3Array',
  'PackedColorArray','PackedVector4Array']
function kindOf(v:any,tag=''){
  if(v==null)return 0
  switch(typeof v){
    case 'boolean':return 1
    // An explicitly typed float read from a save can be integral in JS.
    case 'bigint':return 2
    case 'number':return tag==='float'||!Number.isInteger(v)?3:2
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
    ...(typeof GDMINI_GAME_MATH==='undefined'||GDMINI_GAME_MATH?gameMath:{}),
    ...(typeof GDMINI_VARIANT_HASH==='undefined'||GDMINI_VARIANT_HASH?{hash}:{}),
    ...(typeof GDMINI_VALUE_CONVERSION==='undefined'||GDMINI_VALUE_CONVERSION?
      {is_same,type_convert:(value:any,type:number,tag:string)=>type_convert(value,type,tag,()=>new Dictionary())}:{}),
    ...(typeof GDMINI_VARIANT_BINARY==='undefined'||GDMINI_VARIANT_BINARY?
      {var_to_bytes,bytes_to_var:(s:number[])=>bytes_to_var(s,map=>new Dictionary([...map].flat()))}:{}),
    ...(typeof GDMINI_VARIANT_TEXT==='undefined'||GDMINI_VARIANT_TEXT?
      {var_to_str,str_to_var:(s:string)=>str_to_var(s,map=>new Dictionary([...map].flat()))}:{}),
    abs:Math.abs,absf:Math.abs,absi:Math.abs,asin:Math.asin,acos:Math.acos,atan:Math.atan,atan2:Math.atan2,
    cos:Math.cos,sin:Math.sin,tan:Math.tan,pow:Math.pow,sqrt:Math.sqrt,exp:Math.exp,log:Math.log,
    min:Math.min,minf:Math.min,mini:Math.min,max:Math.max,maxf:Math.max,maxi:Math.max,
    floor:Math.floor,floorf:Math.floor,floori:Math.floor,ceil:Math.ceil,ceilf:Math.ceil,ceili:Math.ceil,
    clamp,clampf:clamp,clampi:clamp,round,roundf:round,roundi:round,sign:Math.sign,signi:Math.sign,signf:Math.sign,
    is_finite:Number.isFinite,is_equal_approx:approx,is_zero_approx:(x:number)=>Math.abs(x)<.00001,
    is_instance_valid,weakref,is_instance_id_valid:(id:number)=>world.globals.$ids.is_instance_id_valid(id),
    instance_from_id:(id:number)=>world.globals.$ids.instance_from_id(id),
    deg_to_rad:(x:number)=>x*Math.PI/180,rad_to_deg:(x:number)=>x*180/Math.PI,
    fmod:(x:number,y:number)=>x%y,fposmod:mod,posmod:mod,wrapf:gameMath.wrapf,
    lerp:interpolateValue,lerpf:(x:number,y:number,t:number)=>x+(y-x)*t,inverse_lerp:(x:number,y:number,t:number)=>(t-x)/(y-x),
    lerp_angle:(x:number,y:number,t:number)=>x+angle(x,y)*t,angle_difference:angle,
    move_toward:(x:number,y:number,d:number)=>Math.abs(y-x)<=d?y:x+Math.sign(y-x)*d,
    pingpong:gameMath.pingpong,
    snappedf:(x:number,k:number)=>k?Math.floor(x/k+.5)*k:x,
    smoothstep:(a:number,b:number,x:number)=>{
      const t=a===b?Number(x>=a):clamp((x-a)/(b-a),0,1)
      return t*t*(3-2*t)
    },
    randf:()=>random.randf(),randi:()=>random.randi(),
    randf_range:(x:number,y:number)=>randf_range(random,x,y),
    randi_range:(x:number,y:number)=>random.randi_range(x,y),
    randfn:(mean:number,dev:number)=>randfn(random,mean,dev),
    seed:(value:number)=>random.seed(value),randomize:()=>randomize(random),rand_from_seed,
    typeof:kindOf,range:(...args:[number,number?,number?])=>[...range(...args)],
    load:(key:string)=>world.load(key),
    ...(typeof GDMINI_VALUE_TEXT==='undefined'||GDMINI_VALUE_TEXT?{
      str:(...args:any[])=>args.map(x=>x instanceof GDObject?String(x):str(x)).join(''),
      printt:(...args:any[])=>world.host.log?.('log',args.map(x=>str(x)).join('\t')),
      prints:(...args:any[])=>world.host.log?.('log',args.map(x=>str(x)).join(' ')),
      printraw:(...args:any[])=>world.host.log?.('log',str(...args)),
      print_rich:(...args:any[])=>world.host.log?.('log',str(...args))}:{}),
    print_verbose:()=>{},
    printerr:(...args:any[])=>world.host.log?.('error',...args),
    print:(...args:any[])=>world.host.log?.('log',...args),
    push_error:(...args:any[])=>world.host.log?.('error',...args),
    push_warning:(...args:any[])=>world.host.log?.('warn',...args),
    ...(typeof GDMINI_SPATIAL_AUDIO_LEVELS==='undefined'||GDMINI_SPATIAL_AUDIO_LEVELS?{linear_to_db,db_to_linear}:{}),
    error_string:gameMath.error_string
  })
}

export class Services {
  readonly userFiles?:UserFiles
  private pending=new Map<number,()=>void>()
  private serial=0
  private files:Set<string>
  readonly globals:Record<string,any>
  constructor(readonly world:World){
    const p=world.project
    const projectValues=(typeof GDMINI_SPATIAL_SETTINGS==='undefined'||GDMINI_SPATIAL_SETTINGS)&&p.project.public_settings?
      new ProjectValues(p.project.public_settings,world.host.platformFeatures??[world.host.mobile?'mobile':'web']):null
    const settings=(key:string,otherwise:any=null)=>{
      if(projectValues?.has_setting(key))return projectValues.get_setting(key)
      const cfg=p.project.physics3d
      switch(key){
          case 'internationalization/locale/translations':return p.project.translations?.map(t=>t.path)??[]
          case 'internationalization/locale/fallback':return p.project.locale_fallback??'en'
          case 'internationalization/locale/test':return p.project.locale_test??''
        case 'rendering/lights_and_shadows/directional_shadow/size':return 2048
        case 'physics/common/physics_ticks_per_second':return p.project.fps
        case 'physics/3d/default_gravity':return cfg?.gravity??9.8
        case 'physics/3d/physics_engine':return cfg?.engine??'DEFAULT'
        case 'physics/3d/default_gravity_vector':return cfg?new Vector3(...cfg.direction):new Vector3(0,-1,0)
        case 'physics/3d/default_linear_damp':return cfg?.linear_damp??.1
        case 'physics/3d/default_angular_damp':return cfg?.angular_damp??.1
        default:return otherwise
      }
    }
    this.files=new Set([...Object.keys(p.catalog),...Object.keys(p.textures),...Object.keys(p.scenes),...Object.keys(p.dataFiles)])
    if(typeof GDMINI_FILES==='undefined'||GDMINI_FILES){
      const storage=world.host.storage
      const provider=storage&&('getItem' in storage?storage:{
        getItem:(key:string)=>storage.read(key),setItem:(key:string,value:string)=>storage.write(key,value),
        removeItem:(key:string)=>storage.write(key,null),keys:storage.keys?.bind(storage)})
      this.userFiles=new UserFiles(provider,p.project.name??p.project.entry,p.dataFiles,[...this.files,...(p.fileProbes??[])],true,
        map=>new Dictionary([...map].flat()))
    }
    const uid=typeof GDMINI_RESOURCE_UID==='undefined'||GDMINI_RESOURCE_UID?new ResourceUID(Object.entries({...p.aliases,...p.resourceUIDs})):null
    const index=(typeof GDMINI_RESOURCE_INDEX==='undefined'||GDMINI_RESOURCE_INDEX)&&p.resourceIndex?
      new ResourceIndex(p.resourceIndex):null
    const exists=(path:string,hint='')=>{
      const key=p.aliases[path]??path
      if(!this.files.has(key))return false
      // Raw FileAccess text can appear in directory listings, but has no
      // Resource factory and must never get a successful threaded ticket.
      const kind=p.textures[key]?'Texture2D':p.scenes[key]?'PackedScene':p.catalog[key]?.kind
      return !!kind&&(!hint||hint==='Resource'||kind===hint||!!p.lineage[kind]?.includes(hint))
    }
    this.globals=Object.assign(Object.create(null),{
      $ids:new InstanceScope(),
      // Use an object receiver so the spatial VM does not treat this
      // singleton as a Callable. Dictionaries have a VM-specific wrapper.
      ...(typeof GDMINI_SPATIAL_GEOMETRY==='undefined'||GDMINI_SPATIAL_GEOMETRY?
        {Geometry2D:Object.assign(Object.create(Geometry2D),{
          make_atlas:(sizes:Parameters<typeof Geometry2D.make_atlas>[0])=>new Dictionary([...Geometry2D.make_atlas(sizes)].flat())
        })}:{}),
      ...(typeof GDMINI_MARSHALLS==='undefined'||GDMINI_MARSHALLS?
        {Marshalls:new Marshalls(map=>new Dictionary([...map].flat()))}:{}),
      Projection:{},Engine:world.tree.services.timing??{get_main_loop:()=>world.tree,get_process_frames:()=>world.frame,
        has_singleton:()=>false,get_singleton:()=>null},
      RenderingServer:{frame_pre_draw:new Signal(),frame_post_draw:new Signal(),
        canvas_item_set_custom_rect:(item:any,enabled:boolean,rect:any)=>{item.$customRect=enabled?rect:null}},
      AudioServer:world.tree.services.audioServer,
      DisplayServer:typeof GDMINI_SPATIAL_DISPLAY==='undefined'||GDMINI_SPATIAL_DISPLAY?
        new DisplayServer(world.viewport,world.host):undefined,
      Input:world.tree.input,InputMap:(world.tree.input as {map?:unknown}).map,
      OS:typeof GDMINI_SPATIAL_OS==='undefined'||GDMINI_SPATIAL_OS?
        new OS(world.host.platformFeatures??[world.host.mobile?'mobile':'web'],world.host.locale,world.host.args,world.host.midi):undefined,
      Time:typeof GDMINI_SCRIPT_TIME==='undefined'||GDMINI_SCRIPT_TIME?
        new Time(world.host.now?.bind(world.host),Date.now,map=>new Dictionary([...map].flat())):undefined,
      TranslationServer:world.translation,
      ProjectSettings:{get_setting:settings,
        has_setting:(key:string)=>settings(key,null)!=null,
        get_setting_with_override:(key:string)=>projectValues?.has_setting(key)?projectValues.get_setting_with_override(key):settings(key),
        get_setting_with_override_and_custom_features:(key:string,features:string[])=>projectValues?.has_setting(key)?
          projectValues.get_setting_with_override_and_custom_features(key,features):settings(key)},
      ...((typeof GDMINI_CLASS_DATABASE==='undefined'||GDMINI_CLASS_DATABASE)&&p.classDB?
        {ClassDB:new ClassDB(p.classDB,items=>new Dictionary([...items].flat()))}:{}),
      ...(uid?{ResourceUID:uid}:{}),
      ResourceLoader:{exists,...(uid?{get_resource_uid:(path:string)=>uid.get_resource_uid(path)}:{}),list_directory:(path:string)=>index!.list(path),load:(path:string)=>world.load(path),
        get_resource_type:(path:string)=>index!.getType(p.aliases[path]??path),
        get_dependencies:(path:string)=>index!.getDependencies(p.aliases[path]??path),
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
    if(typeof GDMINI_PERFORMANCE==='undefined'?p.singletons?.includes('Performance'):GDMINI_PERFORMANCE){
      const services=world.tree.services
      this.globals.Performance=services.performance=new Performance(
        ()=>services.timing!.get_frames_per_second!(),()=>world.tree.get_node_count(),
        ()=>this.globals.Time.get_ticks_usec(),()=>services.audio?.outputLatency?.()??0)
    }
  }
  private finishTask(id:number){
    const fn=this.pending.get(id)
    if(fn){this.pending.delete(id);fn()}
    return 0
  }
  staticCall(type:string,name:string,...args:any[]):any{
    const [a,b,c]=args
    if((typeof GDMINI_RESOURCE_UID==='undefined'||GDMINI_RESOURCE_UID)&&type==='ResourceUID'){
      const uid:ResourceUID=this.globals.ResourceUID
      if(name==='uid_to_path'||name==='path_to_uid'||name==='ensure_path')return uid[name](a)
    }
    if(typeof GDMINI_FILES==='undefined'||GDMINI_FILES){
      const fs=this.userFiles!
      if((typeof GDMINI_TEMP_FILES==='undefined'||GDMINI_TEMP_FILES)&&name==='create_temp'){
        if(type==='FileAccess')return FileAccess.create_temp(a,b,c,args[3],fs)
        if(type==='DirAccess')return DirAccess.create_temp(a,b,fs)
      }
      if((typeof GDMINI_COMPRESSED_FILE==='undefined'||GDMINI_COMPRESSED_FILE)&&
         type==='FileAccess'&&name==='open_compressed')return fs.openCompressed(a,b,c,args[3])
      switch(type+'.'+name){
        case 'FileAccess.get_file_as_string':return fs.get_file_as_string(a)
        case 'FileAccess.get_file_as_bytes':return fs.get_file_as_bytes(a)
        case 'FileAccess.get_size':return fs.get_size(a)
        case 'FileAccess.file_exists':return fs.hasFile(a)
        case 'FileAccess.get_open_error':return fs.get_open_error()
        case 'FileAccess.open':return a.startsWith('res://')?b===1?fs.openProject(a,b):null:fs.open(a,b)
        case 'DirAccess.open':return DirAccess.open(a,fs)
        case 'DirAccess.get_open_error':return DirAccess.get_open_error(fs)
        case 'DirAccess.dir_exists_absolute':return DirAccess.dir_exists_absolute(a,fs)
        case 'DirAccess.make_dir_absolute':return DirAccess.make_dir_absolute(a,fs)
        case 'DirAccess.make_dir_recursive_absolute':return DirAccess.make_dir_recursive_absolute(a,fs)
        case 'DirAccess.get_files_at':return DirAccess.get_files_at(a,fs)
        case 'DirAccess.get_directories_at':return DirAccess.get_directories_at(a,fs)
        case 'DirAccess.rename_absolute':return DirAccess.rename_absolute(a,b,fs)
        case 'DirAccess.copy_absolute':return DirAccess.copy_absolute(a,b,c,fs)
        case 'DirAccess.remove_absolute':return DirAccess.remove_absolute(a,fs)
      }
    }
    switch(type+'.'+name){
      case 'TLSOptions.client':
        if(args.length)throw TypeError('Web hosts use the default certificate store')
        if(typeof GDMINI_TLS_OPTIONS==='undefined'||GDMINI_TLS_OPTIONS)return TLSOptions.client()
        break
      case 'JSON.parse_string':case 'JSON.stringify':case 'JSON.from_native':case 'JSON.to_native':
        if(typeof GDMINI_JSON==='undefined'||GDMINI_JSON){
          const wrap=(m:Map<unknown,unknown>)=>new Dictionary([...m].flat())
          if(name==='parse_string')return GDJSON.parse_string(a,wrap)
          if(name==='from_native')return GDJSON.from_native(a,b,c,wrap)
          if(name==='to_native')return GDJSON.to_native(a,b,wrap)
          return GDJSON.stringify(...args as [unknown])
        }
        break
      case 'Image.create_empty':case 'Image.create':return new BitmapImage(this.world,'Image').init(a,b)
      case 'ImageTexture.create_from_image':return Texture.fromImage(a)
      default:return valueStatic(type,name,args)
    }
  }
}

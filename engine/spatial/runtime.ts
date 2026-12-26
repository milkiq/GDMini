import {GDObject, Signal, alive, dispose, callableValid, methodCallable, trackCallable, callableReceiver,signalConnections} from '../object.js'
import {gdStart} from '../async.js'
import {Node,childrenOf} from '../tree.js'
import {SceneChangeTree} from '../scene-change.js'
import {Tween,TweenSystem} from '../tween.js'
import {RandomStream} from '../random.js'
import {PackageRequests} from '../packages.js'
import {Vector2,Vector2i,Rect2,Color} from '../value.js'
import {transformPoint,inverse} from '../affine.js'
import {Viewport2D,ViewportMapping} from '../viewport.js'
import {InputEvent,InputEventScreenDrag,InputEventScreenTouch,InputEventMouseButton,InputEventMouseMotion,
  type PointerEvent2D} from '../ports.js'
import type {World,SpatialHost,ProjectData,Program,ScriptInfo} from './contracts.js'
import {CanvasNode,layout} from './canvas.js'
import {Node3D,Geometry3D,Camera3D,Sun,SpatialNode,SpatialWindow,SoundPlayer} from './nodes.js'
import {Mesh,Material,DataObject,Texture,Font,SurfaceTool,Style,Theme,MultiMesh,Curve3D,BitMap,
  JsonReader,RandomGenerator} from './resources.js'
import {axes,binary,unary,truth,makeValue,updated,isValue,valueType,rectCall,vectorCall,hsv} from './values.js'
import {array,asElement,arrayType,arrayCall,stringCall,Dictionary,indexOf,copyContainer} from './containers.js'
import {range,utilities,Services} from './services.js'

type Instance=GDObject&Record<string,any>
declare const GDMINI_PACKAGES:boolean
const own=(o:any,k:string)=>Object.prototype.hasOwnProperty.call(o,k)
function checked(key:any){
  if(typeof key!=='string'||key==='prototype'||key==='constructor'||key.startsWith('$')||key.startsWith('__'))
    throw TypeError('Invalid property '+String(key))
  return key
}
function inherited<T>(spec:ScriptInfo,classes:ScriptInfo[],map:(s:ScriptInfo)=>T|undefined):T|undefined{
  for(let s:ScriptInfo|undefined=spec;s;s=s.parent===undefined?undefined:classes[s.parent]){
    const value=map(s)
    if(value!==undefined)return value
  }
}
function assignMethod(obj:Instance,name:string,fn:Function){
  Object.defineProperty(obj,checked(name),{value:fn,writable:true,configurable:true})
}
class Script extends GDObject {
  [key:string]:any
  readonly $kind='GDScript'
  readonly $vars:any[]
  readonly $chain:ScriptInfo[]=[]
  constructor(readonly $runtime:SpatialGame,readonly $meta:ScriptInfo){
    super()
    this.$vars=Array($meta.variables.length).fill(null)
    inherited($meta,$runtime.program.classes,s=>{this.$chain.unshift(s)})
  }
  get resource_path(){return this.$meta.path}
  get_global_name(){return this.$meta.name??''}
  get_script_method_list(){
    return Object.keys({...this.$meta.methods,...this.$meta.static}).map(name=>new Dictionary(['name',name]))
  }
  new(...args:any[]){return this.$runtime.instantiate(this,args)}
}
class GameTree extends SceneChangeTree<SpatialNode> {
  quitRequested=false
  quit(){this.quitRequested=true}
  begin(scene:SpatialNode){
    this.setInitialScene(scene)
    this.root!.add_child(scene)
  }
  change_scene_to_file(path:string){
    const world=(this.root as SpatialWindow|null)?.$world
    if(!world)return 3
    if(!world.globals.ResourceLoader.exists(path,'PackedScene'))return 19
    return this.change_scene_to_packed(world.load(path))
  }
  change_scene_to_packed(scene:Packed){
    if(!(scene instanceof Packed)||scene.$world.tree!==this)return 31
    return this.change_scene_to_node(scene.instantiate())
  }
  destroy(n:Node){n.get_parent()?.remove_child(n);this.releaseSubtree(n)}
}
class Packed extends DataObject {
  constructor(world:World,readonly path:string){super(world,'PackedScene');this.resource_path=path}
  instantiate(){return (this.$world as SpatialGame).scene(this.path)}
}

export class SpatialGame implements World {
  readonly tree:GameTree
  readonly viewport:Viewport2D
  readonly scripts:Script[]
  readonly globals:Record<string,any>
  readonly services:Services
  readonly random:RandomStream
  readonly root:SpatialWindow
  readonly methods:Function[]
  private readonly util:Record<string,Function>
  private readonly cache=new Map<string,any>()
  private readonly requests?:PackageRequests<DataObject>
  private readonly natives=new Map<string,any>()
  private readonly scriptOf=new WeakMap<GDObject,Script>()
  private readonly prototypes=new Map<Script,Map<object,object>>()
  private readonly capture=new Map<number,CanvasNode>()
  camera:Camera3D|null=null
  screen:Vector2i
  time=0
  frame=0
  locale:string
  private accumulator=0
  constructor(readonly project:ProjectData,readonly program:Program,readonly host:SpatialHost={}){
    const cfg=project.project
    this.screen=new Vector2i(cfg.width,cfg.height)
    this.viewport=new Viewport2D(cfg.width,cfg.height)
    this.tree=new GameTree(cfg.fps,{viewport:this.viewport,tweens:new TweenSystem(),
      emulateMouseFromTouch:cfg.emulate_mouse_from_touch!==false,emulateTouchFromMouse:!!cfg.emulate_touch_from_mouse})
    this.viewport.guiInput=event=>this.gui(event)
    this.root=new SpatialWindow(this,'Window')
    this.root.name='root'
    this.random=new RandomStream(cfg.seed)
    this.locale=host.locale??'en'
    this.services=new Services(this)
    this.globals=this.services.globals
    const loader=this.globals.ResourceLoader
    loader.has_cached=(path:string)=>this.cache.has(project.aliases[path]??path)&&(!this.requests||this.requests.ready(path))
    if((typeof GDMINI_PACKAGES==='undefined'||GDMINI_PACKAGES)&&project.package_manifest){
      const packages=host.packages
      if(!packages?.ready())throw Error('Start the spatial PackageManager before creating the game')
      const requests=this.requests=new PackageRequests<DataObject>(packages,project.aliases,loader.exists,loader.load)
      for(const fn of ['preload','release','load_threaded_request','load_threaded_get_status','load_threaded_get'] as const)
        loader[fn]=requests[fn].bind(requests)
      const paths=new Map<string,string[]>()
      for(const [key,owner] of Object.entries(project.package_manifest.resources)){
        if(!paths.has(owner))paths.set(owner,[])
        paths.get(owner)!.push(key)
      }
      packages.onEvict(name=>{
        for(const path of paths.get(name)??[])this.cache.delete(path)
      })
      packages.onDispose(()=>this.cache.clear())
    }
    this.util=utilities(this,this.random)
    this.scripts=program.classes.map(meta=>new Script(this,meta))
    for(const s of this.scripts)this.cache.set(s.resource_path,s)
    this.methods=program.bind(this)
    for(const s of this.scripts){
      for(const meta of s.$chain){
        for(const [k,i] of Object.entries(meta.static))assignMethod(s,k,this.methods[i])
        for(const [k,i] of Object.entries(meta.refs))s[checked(k)]=this.scripts[i]
      }
      s.$meta.variables.forEach(([name],i)=>{
        Object.defineProperty(s,checked(name),{get:()=>s.$vars[i],set:v=>{s.$vars[i]=v}})
      })
    }
    for(const s of this.scripts)if(own(s.$meta.static,'@static_initializer'))s['@static_initializer']()
  }
  startGame(){
    this.tree.mount(this.root)
    const autoloads=this.project.autoloads.map(spec=>{
      const obj=this.load(spec.path)
      const n=obj instanceof Script?obj.new():obj.instantiate()
      n.name=spec.name
      if(spec.singleton)this.globals[checked(spec.name)]=n
      return n
    })
    for(const node of autoloads)this.root.add_child(node)
    this.tree.begin(this.scene(this.project.project.entry))
    layout(this.root)
    return this
  }
  resize(mapping:ViewportMapping){
    this.screen=new Vector2i(mapping.pixelWidth,mapping.pixelHeight)
    this.viewport.setDisplay(mapping)
    this.viewport.resize(mapping.width,mapping.height,mapping.pixelWidth,mapping.pixelHeight)
    this.root.size_changed.emit()
    layout(this.root)
  }
  step(delta:number,draw?:(game:SpatialGame)=>void){
    if(this.tree.quitRequested)return
    this.time+=delta;this.frame++
    this.accumulator+=delta
    const dt=this.tree.dt
    for(let n=0;this.accumulator>=dt&&n<8;n++){this.tree.physicsStep();this.accumulator-=dt}
    this.accumulator%=dt
    this.tree.process(delta)
    layout(this.root)
    this.globals.RenderingServer.frame_pre_draw.emit()
    draw?.(this)
    this.globals.RenderingServer.frame_post_draw.emit()
    if(typeof GDMINI_PACKAGES==='undefined'||GDMINI_PACKAGES)
      this.host.packages?.endFrame(draw?this.project.prefetch:undefined)
  }
  dispatch(e:PointerEvent2D){this.tree.inputEvent(e)}
  destroy(n:Node){this.tree.destroy(n)}
  tr(key:string){
    const messages=this.project.translations
    return messages[this.locale]?.[key]??messages[this.locale.split(/[-_]/)[0]]?.[key]??messages.en?.[key]??key
  }
  mix(p:SoundPlayer){p.$voice?.volume(this.services.gain(p.bus,p.volume_db))}
  updateMix(){
    const visit=(n:Node)=>{if(n instanceof SoundPlayer)this.mix(n);for(const child of childrenOf(n))visit(child)}
    visit(this.root)
  }
  private derives(kind:string,type:string){return kind===type||!!this.project.lineage[kind]?.includes(type)}
  makeNative(type:string):Instance{
    switch(type){
      case 'Camera3D':return new Camera3D(this,type)
      case 'DirectionalLight3D':return new Sun(this,type)
      case 'Node3D':return new Node3D(this,type)
      case 'MeshInstance3D':case 'MultiMeshInstance3D':case 'Sprite3D':case 'Label3D':case 'Trail3D':
        return new Geometry3D(this,type)
      case 'Node':case 'WorldEnvironment':case 'CanvasLayer':{
        const n=new SpatialNode(this,type)
        if(type==='CanvasLayer')n.layer=1
        return n
      }
      case 'SubViewport':return new SpatialWindow(this,type)
      case 'AudioStreamPlayer':return new SoundPlayer(this,type)
      case 'ArrayMesh':case 'PlaneMesh':case 'QuadMesh':case 'SphereMesh':case 'BoxMesh':return new Mesh(this,type)
      case 'ShaderMaterial':case 'StandardMaterial3D':return new Material(this,type)
      case 'SurfaceTool':return new SurfaceTool(this,type)
      case 'MultiMesh':return new MultiMesh(this,type)
      case 'BitMap':return new BitMap(this,type)
      case 'Curve3D':return new Curve3D(this,type)
      case 'StyleBoxTexture':case 'StyleBoxFlat':case 'StyleBoxEmpty':return new Style(this,type)
      case 'Theme':return new Theme(this,type)
      case 'FontFile':return new Font(this,type)
      case 'AtlasTexture':case 'Texture2D':case 'ViewportTexture':case 'ImageTexture':return new Texture(this,type)
      case 'RandomNumberGenerator':return new RandomGenerator(this,type)
      case 'JSON':return new JsonReader(this,type)
      case 'Resource':case 'RefCounted':case 'Environment':case 'Shader':case 'AudioEffectHardLimiter':
      case 'AudioStreamOggVorbis':case 'AudioStreamMP3':case 'AudioStreamWAV':return new DataObject(this,type)
      default:
        if(this.derives(type,'CanvasItem'))return new CanvasNode(this,type)
        throw TypeError('Unsupported native class '+type)
    }
  }
  native(type:string){
    if(!this.natives.has(type))this.natives.set(type,{new:()=>this.makeNative(type)})
    return this.natives.get(type)
  }
  private attach(target:Instance,script:Script){
    const native=Object.getPrototypeOf(target)
    let table=this.prototypes.get(script)
    if(!table){table=new Map();this.prototypes.set(script,table)}
    let proto=table.get(native)
    if(!proto){
      const p=Object.create(native)
      for(const meta of script.$chain){
        for(const [name,i] of Object.entries(meta.methods))assignMethod(p,name,this.methods[i])
        for(const [name,i] of Object.entries(meta.static))if(!name.startsWith('@'))assignMethod(p,name,this.methods[i].bind(script))
        for(const k of meta.fields){
          if(own(p,k))continue
          const prop=meta.access[k]
          Object.defineProperty(p,checked(k),{
            configurable:true,
            get:prop?.get?function(this:Instance){return this[prop.get!]()}:
              function(this:Instance){return this.$fields[k]},
            set:prop?.set?function(this:Instance,v:any){this[prop.set!](v)}:
              function(this:Instance,v:any){this.$fields[k]=v}
          })
        }
      }
      p.get_script=()=>script
      proto=p;table.set(native,p)
    }
    Object.setPrototypeOf(target,proto!)
    this.scriptOf.set(target,script)
    target.$fields=Object.create(null)
    for(const meta of script.$chain){
      for(const key of meta.fields){
        if(own(target,key))delete target[key]
        if(!own(target.$fields,key))target.$fields[key]=null
      }
      for(const key of meta.signals)if(!own(target,key))target[key]=new Signal(target)
    }
    for(const meta of script.$chain){
      const index=meta.methods['@implicit_new']
      if(index!==undefined)this.methods[index].call(target)
    }
  }
  instantiate(script:Script,args:any[]=[],kind=script.$meta.base){
    const target=this.makeNative(kind)
    this.attach(target,script)
    target._init?.(...args)
    return target
  }
  superCall(target:Instance,owner:number,name:string,...args:any[]){
    const parent=this.program.classes[owner].parent
    const index=parent===undefined?undefined:inherited(this.program.classes[parent],this.program.classes,s=>s.methods[name])
    if(index!==undefined)return this.methods[index].apply(target,args)
    const base=Object.getPrototypeOf(Object.getPrototypeOf(target))
    return base[name]?.apply(target,args)??null
  }
  decode(v:any):any{
    if(v==null||typeof v!=='object')return v
    if(v.path)return this.load(v.path)
    if(v.k==='Dictionary'){
      const map=new Dictionary()
      for(const [key,value] of v.v)map.set(this.decode(key),this.decode(value))
      return map
    }
    if(v.k==='Array'||v.k==='Vector2[]'||v.k.startsWith('Packed'))return array(v.k,v.v.map((x:any)=>this.decode(x)))
    const args=v.v.map((x:any)=>x==='+inf'?Infinity:x==='-inf'?-Infinity:x==='nan'?NaN:x)
    return this.make(v.k,...args)
  }
  load(path:string):any{
    const key=this.requests?.check(path)??this.project.aliases[path]??path
    if(this.cache.has(key))return this.cache.get(key)
    if(own(this.project.scenes,key)){
      const packed=new Packed(this,key);this.cache.set(key,packed);return packed
    }
    const tex=this.project.textures[key]
    if(tex){
      const result=Object.assign(new Texture(this,'Texture2D'),tex,{resource_path:key})
      this.cache.set(key,result);return result
    }
    const spec=this.project.catalog[key]
    if(!spec)return null
    const obj=spec.script?this.load(spec.script).new():this.makeNative(spec.kind)
    this.cache.set(key,obj)
    try{
      obj.resource_path=key
      if(spec.kind==='Shader')obj.code=spec.code
      if(spec.file)Object.assign(obj,{file:spec.file,length:spec.length,loop:spec.loop??false})
      for(const [name,value] of spec.props??[])this.set(obj,name,this.decode(value))
      if(spec.surfaces)obj.loadSurfaces(spec.surfaces.map((s:any)=>{
        const material=this.decode(s.material)
        if((typeof GDMINI_PACKAGES==='undefined'||GDMINI_PACKAGES)&&s.asset){
          const data=this.host.packages!.data(s.asset)
          if(!Array.isArray(data)||data.length!==s.channels.length)throw TypeError('Invalid mesh table '+key)
          const surface:Record<string,unknown>={material}
          for(let i=0;i<data.length;i++){
            const values=data[i]
            if(!Array.isArray(values)||!values.every(Number.isFinite))throw TypeError('Invalid mesh channel '+key)
            surface[s.channels[i]]=values
          }
          return surface
        }
        return {...s,material}
      }))
    }catch(error){this.cache.delete(key);throw error}
    return obj
  }
  scene(path:string){
    if(this.requests)path=this.requests.check(path)
    const spec=this.project.scenes[path],nodes=new Map<string,Instance>()
    for(const item of spec.nodes){
      const node=item.script?this.instantiate(this.load(item.script),[],item.type):this.makeNative(item.type)
      node.name=item.name
      if(item.unique_name_in_owner)node.unique_name_in_owner=true
      if(item.path==='.')node.scene_file_path=path
      for(const [key,value] of item.props)this.set(node,key,this.decode(value))
      for(const group of item.groups??[])node.add_to_group(group)
      nodes.set(item.path,node)
      if(item.path!=='.'){
        nodes.get(item.path.slice(0,item.path.lastIndexOf('/')) || '.')!.add_child(node)
        if(item.owner)node.owner=nodes.get(item.owner)
      }
    }
    for(const edge of spec.connections)nodes.get(edge.from)![edge.signal].connect(
      methodCallable(nodes.get(edge.to)!,edge.method),(edge.flags??0)&5)
    const root=nodes.get('.')! as SpatialNode
    this.requests?.holdInstance(path,root)
    return root
  }
  is(v:any,type:string):boolean{
    if(type==='Variant')return true
    if(v==null)return type==='Nil'
    if(type==='Array'||type.startsWith('Array['))return Array.isArray(v)
    if(type==='Dictionary'||type.startsWith('Dictionary['))return v instanceof Dictionary
    if(type==='Callable')return typeof v==='function'
    if(type==='String'||type==='StringName')return typeof v==='string'
    if(type==='int'||type==='float')return typeof v==='number'
    if(type==='bool')return typeof v==='boolean'
    if(type==='Tween')return v instanceof Tween
    if(type==='SceneTree')return v===this.tree
    if(type==='InputEvent')return v instanceof InputEvent
    if(type==='InputEventMouseButton')return v instanceof InputEventMouseButton
    if(type==='InputEventMouseMotion')return v instanceof InputEventMouseMotion
    if(type==='InputEventScreenTouch')return v instanceof InputEventScreenTouch
    if(type==='InputEventScreenDrag')return v instanceof InputEventScreenDrag
    if(v.$kind&&this.derives(v.$kind,type))return true
    if(this.scriptOf.get(v)?.$chain.some(s=>s.name===type||'script:'+s.path===type))return true
    return valueType(v)===type
  }
  cast(v:any,type:string){
    if(v==null||this.is(v,type))return v
    if(['int','float','bool','String','StringName'].includes(type))return this.make(type,v)
    return null
  }
  shared(v:any){return Array.isArray(v)||v instanceof Dictionary||v instanceof GDObject}
  truth(v:any){return v instanceof Dictionary?!v.is_empty():truth(v)}
  unary(op:string,v:any){return op==='not'?!this.truth(v):unary(op,v)}
  binary=binary
  array=array
  dict(...args:any[]){return new Dictionary(args)}
  range=range
  iterate(v:any):Iterable<any>{return typeof v==='number'?range(v):v}
  make(type:string,...args:any[]):any{
    const [a,b]=args
    switch(type){
      case 'int':return Math.trunc(Number(a??0))||0
      case 'float':return Number(a??0)
      case 'bool':return this.truth(a)
      case 'String':case 'StringName':case 'NodePath':return String(a??'')
      case 'Callable':return a?this.get(a,b):null
      case 'Dictionary':return a??new Dictionary()
      case 'Array':return a?Array.from(a):[]
    }
    if(type.startsWith('Packed')||type.startsWith('Array['))return array(type,a?Array.from(a):[])
    if(type.startsWith('Dictionary['))return new Dictionary()
    return makeValue(type,...args)
  }
  lambda(owner:GDObject|null,fn:Function,...args:any[]){return trackCallable(fn.bind(owner,...args),owner)}
  start(owner:GDObject|null,body:Generator){return gdStart(owner,body)}
  utility(name:string,...args:any[]){
    if(!this.util[name])throw TypeError('Unknown utility '+name)
    return this.util[name](...args)
  }
  staticCall(type:string,name:string,...args:any[]){return this.services.staticCall(type,name,...args)}
  get(obj:any,key:any):any{
    if(obj==null)throw TypeError('Cannot read '+key+' on null')
    if(obj instanceof Dictionary)return obj.get(key)
    if(Array.isArray(obj)||typeof obj==='string'){
      if(typeof key==='string')return (...args:any[])=>this.call(obj,key,...args)
      return obj[indexOf(obj,key)]
    }
    if(typeof key==='number'&&axes(obj))key=axes(obj)![key]
    if(obj instanceof Color&&(key==='h'||key==='s'||key==='v'))return hsv(obj)[key as 'h'|'s'|'v']
    checked(key)
    if(key==='device'&&(obj instanceof InputEventScreenTouch||obj instanceof InputEventScreenDrag))return obj.emulatesMouse?-1:0
    const v=obj[key]
    if(typeof v==='function'){
      if(obj instanceof GDObject&&!own((obj as Instance).$fields??{},key)&&!(obj instanceof Script&&obj.$meta.variables.some(([name])=>name===key)))
        return methodCallable(obj,key)
      if(obj instanceof Signal)return v.bind(obj)
    }
    if(v===undefined&&!(key in obj))throw TypeError('Unknown property '+(obj.$kind??valueType(obj)??'object')+'.'+key)
    return v??null
  }
  set(obj:any,key:any,v:any):any{
    if(obj==null)throw TypeError('Cannot set '+key+' on null')
    if(obj instanceof Dictionary)obj.set(key,v)
    else if(Array.isArray(obj))obj[indexOf(obj,key)]=asElement(arrayType(obj),v)
    else if(isValue(obj))return updated(obj,key,v)
    else if(obj instanceof Material&&key.startsWith('shader_parameter/'))obj.set_shader_parameter(key.slice(17),v)
    else if(obj instanceof Geometry3D&&key.startsWith('surface_material_override/'))obj.set_surface_override_material(+key.split('/')[1],v)
    else if(obj instanceof CanvasNode&&key==='anchors_preset')obj.set_anchors_preset(v)
    else obj[checked(key)]=v
    return obj
  }
  call(obj:any,name:string,...args:any[]):any{
    if(name==='is_valid'&&obj==null)return false
    if(name==='is_null'&&obj==null)return true
    if(obj==null)throw TypeError('Cannot call '+name+' on null')
    if(typeof obj==='function'){
      if(name==='is_valid')return callableValid(obj)
      if(name==='is_null')return false
      if(name==='call')return obj(...args)
      if(name==='call_deferred'){this.tree.defer(()=>{if(callableValid(obj))obj(...args)});return null}
      if(name==='bind'||name==='unbind'){
        const fn=(...params:any[])=>name==='bind'?obj(...params,...args):obj(...params.slice(0,params.length-args[0]))
        return trackCallable(fn,callableReceiver(obj)??null,obj)
      }
      throw TypeError('Invalid callable method '+name)
    }
    if(Array.isArray(obj))return arrayCall(obj,name,args,this.random)
    if(typeof obj==='string')return stringCall(obj,name,args)
    if(axes(obj))return vectorCall(obj,name,args)
    if(obj instanceof Rect2)return rectCall(obj,name,args)
    if(obj instanceof Signal&&name==='get_connections')return obj[signalConnections]().map(
      ({fn,flags})=>new Dictionary(['signal',obj,'callable',fn,'flags',flags]))
    if(obj instanceof GDObject){
      if(name==='get')return this.get(obj,args[0])
      if(name==='set'){this.set(obj,args[0],args[1]);return null}
      if(name==='call'||name==='callv')return this.call(obj,checked(args[0]),...(name==='callv'?args[1]:args.slice(1)))
      if(name==='get_instance_id'){
        const id=obj.get_instance_id();this.globals.$ids.set(id,obj);return id
      }
      if(name==='get_signal_list')return Object.keys(obj).filter(k=>(obj as any)[k] instanceof Signal)
        .map(key=>new Dictionary(['name',key]))
      if(name==='duplicate'&&this.scriptOf.has(obj)&&obj instanceof DataObject){
        const copy=this.scriptOf.get(obj)!.new()
        for(const [key,v] of Object.entries(obj.$fields))copy.$fields[key]=args[0]?copyContainer(v):v
        return copy
      }
      if(name==='free'&&!(obj instanceof Node)){obj[dispose]();return null}
      if(obj instanceof CanvasNode&&name.startsWith('draw_')){obj.$ops.push({name,args});return null}
    }
    const fn=obj[checked(name)]
    if(typeof fn!=='function')throw TypeError('Unknown method '+(obj.$kind??valueType(obj)??'object')+'.'+name)
    return fn.apply(obj,args)??null
  }
  inputLocal(node:SpatialNode,p:Vector2){
    return node instanceof CanvasNode?transformPoint(inverse(node.get_global_transform().affine),p):p
  }
  private gui(e:PointerEvent2D){
    const down=e instanceof InputEventMouseButton||e instanceof InputEventScreenTouch
    const id=e.index
    let hit=this.capture.get(id)
    if(hit&&!hit.is_inside_tree()){this.capture.delete(id);hit=undefined}
    if(down&&e.pressed){
      const found:{node:CanvasNode,layer:number,z:number}[]=[]
      const visit=(n:Node,layer:number,z:number)=>{
        if(n instanceof SpatialNode&&!n.visible)return
        if(n instanceof SpatialNode&&n.$kind==='CanvasLayer')layer=n.layer
        if(n instanceof CanvasNode){
          z=n.z_as_relative?z+n.z_index:n.z_index
          if(n.$control&&n.mouse_filter!==2&&n.can_process()&&n.size.x&&n.size.y&&n.scale.x&&n.scale.y&&
            new Rect2(new Vector2(),n.size).has_point(this.inputLocal(n,e.position)))found.push({node:n,layer,z})
        }
        for(const child of childrenOf(n))visit(child,layer,z)
      }
      visit(this.root,0,0)
      hit=found.sort((a,b)=>a.layer-b.layer||a.z-b.z).pop()?.node
      if(hit)this.capture.set(id,hit)
    }
    if(!hit)return false
    if(down&&!e.pressed)this.capture.delete(id)
    for(let n:CanvasNode|null=hit;n;n=n.get_parent_control()){
      if(n.mouse_filter===2)continue
      const local=n.make_input_local(e)
      n._gui_input?.(local);n.gui_input.emit(local)
      if(n.button_down&&e instanceof InputEventMouseButton&&e.button_index===1&&!n.disabled){
        if(e.pressed){n.$pressed=true;n.button_down.emit()}
        else if(n.$pressed){
          n.$pressed=false;n.button_up.emit()
          if(!e.canceled&&new Rect2(new Vector2(),n.size).has_point(local.position))n.pressed.emit()
        }
      }
      if(n.mouse_filter===0||this.viewport.is_input_handled())return true
    }
    return false
  }
}

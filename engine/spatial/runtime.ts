import {GDObject, Signal, alive, dispose, callableValid, methodCallable, trackCallable, callableReceiver,signalConnections,nameCallable,signalOwner} from '../object.js'
import {gdStart,recordBound} from '../async.js'
import {registerMemberInfo} from '../member-info.js'
declare const GDMINI_DECLARED_SIGNALS:boolean
declare const GDMINI_METHOD_COUNTS:boolean
declare const GDMINI_SIGNAL_LIST:boolean
import {Node,childrenOf} from '../tree.js'
import {Timer} from '../timer.js'
import {Engine} from '../engine-state.js'
import {GDJSON} from '../godot-json.js'
import {SceneChangeTree} from '../scene-change.js'
import {Tween,Tweener,TweenSystem} from '../tween.js'
import {RandomStream} from '../random.js'
import {TranslationServer,TranslationDomain} from '../translation.js'
declare const GDMINI_TRANSLATION_DOMAINS:boolean
import {Translation} from '../translation-data.js'
import {HTTPClient,HTTPRequest,WebSocketPeer} from '../network.js'
import {WebSocketMultiplayerPeer} from '../websocket-multiplayer.js'
import {OfflineMultiplayerPeer} from '../multiplayer-peer.js'
import {SceneMultiplayer,MultiplayerAPI} from '../scene-multiplayer.js'
import {MultiplayerSpawner} from '../multiplayer-spawner.js'
import {ResourcePreloader} from '../resource-preloader.js'
import {MultiplayerSynchronizer,SceneReplicationConfig} from '../multiplayer-synchronizer.js'
declare const GDMINI_SCENE_RPC:boolean
declare const GDMINI_SCENE_REPLICATION:boolean
declare const GDMINI_SCENE_SPAWN:boolean
declare const GDMINI_RESOURCE_PRELOADER:boolean
import {SceneState} from '../scene-state.js'
declare const GDMINI_SCENE_STATE:boolean
import {WebRTCPeerConnection} from '../webrtc.js'
import {WebRTCMultiplayerPeer} from '../webrtc-multiplayer.js'
import {PackageRequests} from '../packages.js'
import {Vector2,Vector2i,Rect2,Rect2i,Color,Quaternion} from '../value.js'
import {colorField} from '../color-math.js'
import {tagCollection} from '../collection-tags.js'
import {transformPoint,inverse} from '../affine.js'
import {Viewport2D,ViewportMapping} from '../viewport.js'
import {InputEvent,InputEventScreenDrag,InputEventScreenTouch,InputEventMouseButton,InputEventMouseMotion,
  InputEventWithModifiers,InputEventKey,InputEventJoypadMotion,InputEventJoypadButton,InputEventAction,
  InputEventMouse,InputEventFromWindow,InputEventShortcut,InputEventGesture,InputEventPanGesture,InputEventMagnifyGesture,InputEventMIDI,
  type GameInputEvent,type PointerEvent2D} from '../ports.js'
import {ActionState,InputMap} from '../actions.js'
import {Shortcut} from '../shortcut.js'
declare const GDMINI_SHORTCUT:boolean
declare const GDMINI_GESTURE_INPUT:boolean
declare const GDMINI_MIDI_INPUT:boolean
import type {World,SpatialHost,ProjectData,Program,ScriptInfo} from './contracts.js'
import {CanvasNode,layout} from './canvas.js'
import {AtlasTexture} from './atlas.js'
import {Sprite2D,Sprite3D} from './sprite-sheets.js'
import {AnimatedSprite2D,AnimatedSprite3D,SpatialSpriteFrames,loadFrames} from './sprite-animation.js'
import {RemoteTransform3D} from './remote-3d.js'
import {SpatialRemoteTransform2D} from './remote-2d.js'
import {VisibleOnScreenNotifier3D,finishSpatialVisibility} from './screen-notifier.js'
import {VisibleOnScreenEnabler3D} from './screen-enabler.js'
declare const GDMINI_SPATIAL_SCREEN:boolean
declare const GDMINI_SPATIAL_SCREEN_ENABLER:boolean
declare const GDMINI_SPATIAL_REMOTE_3D:boolean
declare const GDMINI_SPATIAL_REMOTE_2D:boolean
declare const GDMINI_INTERPOLATION:boolean
declare const GDMINI_SPATIAL_SHEETS:boolean
declare const GDMINI_SPATIAL_FRAMES:boolean
declare const GDMINI_SPATIAL_ATLAS:boolean
import {registerGroupMembers} from '../group-actions.js'
import {beforeDelete} from '../tree.js'
import {duplicateRoot} from '../deep-copy.js'
declare const GDMINI_DEEP_COPY:boolean
import {emptySignal,emptyCallable} from '../object.js'
declare const GDMINI_GROUP_ACTIONS:boolean
import {Node3D,Geometry3D,Camera3D,Light3D,SpatialNode,SpatialWindow} from './nodes.js'
import {AudioStreamPlayer3D,AudioListener3D,SoundPlayer} from './sound.js'
import {AudioServer} from '../audio-server.js'
import {audioTypes,isAudio,soundResource} from './audio.js'
import {moduleAudio} from './audio-clock.js'
declare const GDMINI_AUDIO:boolean
declare const GDMINI_SPATIAL_AUDIO_3D:boolean
declare const GDMINI_SPATIAL_AUDIO_FLAT:boolean
declare const GDMINI_SPATIAL_AUDIO_SERVER:boolean
import {Mesh,Material,Environment,DataObject,Texture,Font,Style,Theme,BitMap,
  RandomGenerator} from './resources.js'
import {SurfaceTool} from './surface-tool.js'
import {MultiMesh} from './multi-mesh.js'
import {meshChannel,unpackSurface} from './mesh-data.js'
import {axes,binary,unary,truth,makeValue,updated,isValue,valueType,rectCall,vectorCall,hsv} from './values.js'
import {Basis,Transform3D,AABB,Plane,RID} from './math.js'
import {basisColumn} from '../space-ops.js'
import {spaceCall} from './space-methods.js'
import {Projection,projectionColumn} from '../projection-math.js'
import {projectionCall} from './projection-methods.js'
declare const GDMINI_PROJECTION:boolean
import {ResourceParent,cloneResourceInfo} from '../resource.js'
import {array,asElement,arrayType,arrayCall,stringCall,Dictionary,indexOf} from './containers.js'
import {range,utilities,Services} from './services.js'
import {ConfigFile} from '../config-file.js'
import {ResourceSaver} from '../resource-saver.js'
declare const GDMINI_RESOURCE_SAVER:boolean
import {ZIPReader} from '../zip-reader.js'
import {ZIPPacker} from '../zip-packer.js'
import {makePhysics,PhysicsWorld} from './physics.js'
import {AStar3D,SpatialGraph,SpatialGrid} from './astar.js'
import {makeAnimation} from './animation.js'
import {makeRig} from './skeleton.js'
import {ShapeMesh,morphInstance} from './morph.js'
import {makeParticles} from './particles.js'
import {makeGrid} from './grid-map.js'
import {NavigationMesh} from './navigation-mesh.js'
import {NavigationServer3D,makeNavigation} from './navigation.js'
import {makePath,correctPosture} from './path.js'
import {BakedCSG} from './csg.js'
import {CollisionCSG} from './csg-collision.js'
import {makeRamp} from './ramps.js'
import {makeSky} from './sky.js'
import {HDRTexture} from './hdr.js'

type Instance=GDObject&Record<string,any>
declare const GDMINI_CONFIG_FILE:boolean
declare const GDMINI_ZIP_READER:boolean
declare const GDMINI_ZIP_PACKER:boolean
declare const GDMINI_ACTIONS:boolean
declare const GDMINI_PACKAGES:boolean
declare const GDMINI_SPATIAL_PHYSICS:boolean
declare const GDMINI_SPATIAL_ASTAR_3D:boolean
declare const GDMINI_SPATIAL_ASTAR_2D:boolean
declare const GDMINI_SPATIAL_ASTAR_GRID:boolean
declare const GDMINI_TRANSLATION:boolean
declare const GDMINI_TRANSLATION_DATA:boolean
declare const GDMINI_SPATIAL_ANIMATION:boolean
declare const GDMINI_SPATIAL_SKIN:boolean
declare const GDMINI_SPATIAL_MORPH:boolean
declare const GDMINI_SPATIAL_PARTICLES:boolean
declare const GDMINI_SPATIAL_GRID:boolean
declare const GDMINI_SPATIAL_NAV_MESH:boolean
declare const GDMINI_SPATIAL_NAVIGATION:boolean
declare const GDMINI_SPATIAL_PATH:boolean
declare const GDMINI_SPATIAL_CSG:boolean
declare const GDMINI_SPATIAL_CSG_RUNTIME:boolean
declare const GDMINI_SPATIAL_CSG_COLLISION:boolean
declare const GDMINI_SPATIAL_RAMPS:boolean
declare const GDMINI_SPATIAL_SKY:boolean
declare const GDMINI_SPATIAL_ENVIRONMENT:boolean
declare const GDMINI_SPATIAL_HDR:boolean
declare const GDMINI_SPATIAL_SURFACE_TOOL:boolean
declare const GDMINI_SPATIAL_INSTANCING:boolean
declare const GDMINI_SPATIAL_MESH_DATA:boolean
declare const GDMINI_HTTP:boolean
declare const GDMINI_SPATIAL_TIMER:boolean
declare const GDMINI_TWEEN:boolean
declare const GDMINI_SPATIAL_ENGINE:boolean
declare const GDMINI_JSON:boolean
declare const GDMINI_WEBSOCKET:boolean
declare const GDMINI_MULTIPLAYER_PEER:boolean
declare const GDMINI_WEBSOCKET_MULTIPLAYER:boolean
declare const GDMINI_SCENE_MULTIPLAYER:boolean
declare const GDMINI_WEBRTC:boolean
declare const GDMINI_WEBRTC_MULTIPLAYER:boolean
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
class Script extends ResourceParent {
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
  get_instance_base_type(){return this.$meta.base}
  get_rpc_config(){return new Dictionary()}
  get_base_script():Script|null{return this.$meta.parent===undefined?null:this.$runtime.scripts[this.$meta.parent]}
  is_tool(){return this.$meta.tool??false}
  is_abstract(){return this.$meta.abstract??false}
  can_instantiate(){return !this.is_abstract()}
  has_script_method(name:string){
    return !name.startsWith('@')&&this.$chain.some(meta=>own(meta.methods,name)||own(meta.static,name))
  }
  has_script_signal(name:string){return this.$chain.some(meta=>meta.signals.includes(name))}
  instance_has(value:unknown){
    if(!(value instanceof GDObject))return false
    const script:unknown=value.get_script()
    return script instanceof Script&&script.$runtime===this.$runtime&&script.$chain.includes(this.$meta)
  }
  get_script_method_list(){
    return Object.keys({...this.$meta.methods,...this.$meta.static}).map(name=>new Dictionary(['name',name]))
  }
  new(...args:any[]){return this.$runtime.instantiate(this,args)}
}
class GameTree extends SceneChangeTree<SpatialNode> {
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
  destroy(n:Node){beforeDelete(n);n.get_parent()?.remove_child(n);this.releaseSubtree(n)}
}
class Packed extends DataObject {
  constructor(world:World,readonly path:string){super(world,'PackedScene');this.resource_path=path}
  can_instantiate(){return true}
  private state?:SceneState
  get_state():SceneState{
    if(typeof GDMINI_SCENE_STATE==='undefined'||GDMINI_SCENE_STATE){
      const world=this.$world as SpatialGame,layout=world.project.sceneStates?.[this.path]
      if(layout)return this.state??=new SceneState(this.path,layout,key=>world.load(key),
        layout.values?(i,j)=>world.decode(layout.values![i][j]):undefined)
    }
    throw TypeError('SceneState not linked')
  }
  instantiate(){return (this.$world as SpatialGame).scene(this.path)}
}

export class SpatialGame implements World {
  readonly tree:GameTree
  readonly viewport:Viewport2D
  readonly scripts:Script[]
  readonly globals:Record<string,any>
  callableMethods?:Record<string,(fn:any,...args:any[])=>any>
  sceneHooks?:Map<Script,(proto:object,wrap:(entries:Map<unknown,unknown>)=>Dictionary)=>void>
  signalMethods?:Record<string,(signal:any)=>any>
  textMethods?:Record<string,(s:string,...args:any[])=>any>
  collectionMethods?:Record<string,(v:object,...args:any[])=>any>
  readonly services:Services
  readonly physics?:PhysicsWorld
  declare readonly navigation?:NavigationServer3D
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
  readonly audioViews?:Set<SpatialWindow>
  private readonly advanceSound?:(delta:number)=>void
  screen:Vector2i
  time=0
  frame=0
  readonly translation?:TranslationServer
  get locale(){return this.translation?.get_locale()??this.host.locale??'en'}
  set locale(value:string){this.translation?.set_locale(value)}
  private accumulator=0
  constructor(readonly project:ProjectData,readonly program:Program,readonly host:SpatialHost={}){
    const cfg=project.project
    this.screen=new Vector2i(cfg.width,cfg.height)
    this.viewport=new Viewport2D(cfg.width,cfg.height)
    if(typeof GDMINI_TRANSLATION==='undefined'||GDMINI_TRANSLATION)
      this.translation=new TranslationServer(cfg.locale_test??host.locale,cfg.locale_fallback,cfg.translations,cfg.pseudolocalization)
    if(typeof GDMINI_SPATIAL_AUDIO_3D==='undefined'||GDMINI_SPATIAL_AUDIO_3D)this.audioViews=new Set()
    let audio
    if(typeof GDMINI_AUDIO==='undefined'||GDMINI_AUDIO){
      if(host.audio&&typeof host.audio!=='function')audio=host.audio
      else{
        const mixer=moduleAudio(project,host.audio)
        audio=mixer.audio
        this.advanceSound=mixer.advance
      }
    }
    if(typeof GDMINI_AUDIO==='undefined'||GDMINI_AUDIO||typeof GDMINI_SPATIAL_AUDIO_SERVER==='undefined'||GDMINI_SPATIAL_AUDIO_SERVER)
      audioTypes()
    this.tree=new GameTree(cfg.fps,{viewport:this.viewport,audio,
      physicsInterpolation:(typeof GDMINI_INTERPOLATION==='undefined'||GDMINI_INTERPOLATION)&&!!cfg.physics_interpolation,
      audioServer:typeof GDMINI_SPATIAL_AUDIO_SERVER==='undefined'||GDMINI_SPATIAL_AUDIO_SERVER?
        new AudioServer(cfg.audio_buses,audio):undefined,
      tweens:typeof GDMINI_TWEEN==='undefined'||GDMINI_TWEEN?new TweenSystem():undefined,
      translation:this.translation,
      timing:typeof GDMINI_SPATIAL_ENGINE==='undefined'||GDMINI_SPATIAL_ENGINE?
        new Engine(cfg.jitter,cfg.engine_version):undefined,
      network:host.network,
      input:typeof GDMINI_ACTIONS==='undefined'||GDMINI_ACTIONS?new ActionState(new InputMap(project.actions,host.platformFeatures)):undefined,
      emulateMouseFromTouch:cfg.emulate_mouse_from_touch!==false,emulateTouchFromMouse:!!cfg.emulate_touch_from_mouse})
    this.viewport.guiInput=event=>this.gui(event)
    if(typeof GDMINI_GESTURE_INPUT==='undefined'||GDMINI_GESTURE_INPUT)this.viewport.guiGesture=event=>this.gui(event)
    if((typeof GDMINI_ACTIONS==='undefined'||GDMINI_ACTIONS)&&cfg.ignore_joypad_on_unfocused_application)
      (this.tree.input as ActionState).ignore_joypad_on_unfocused_application=true
    this.tree.input.vibration=ms=>host.vibrate?.(ms)
    this.root=new SpatialWindow(this,'Window')
    this.root.name='root'
    this.random=new RandomStream(cfg.seed)
    this.services=new Services(this)
    this.globals=this.services.globals
    if(typeof GDMINI_SPATIAL_PHYSICS==='undefined'||GDMINI_SPATIAL_PHYSICS)this.physics=new PhysicsWorld(this)
    if(typeof GDMINI_SPATIAL_NAVIGATION==='undefined'||GDMINI_SPATIAL_NAVIGATION)
      this.globals.NavigationServer3D=this.navigation=new NavigationServer3D(this,this.random)
    const loader=this.globals.ResourceLoader
    loader.get_cached_ref=(path:string)=>loader.has_cached(path)?this.cache.get(project.aliases[path]??path)??null:null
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
    if((typeof GDMINI_RESOURCE_SAVER==='undefined'||GDMINI_RESOURCE_SAVER)&&project.saveSlots){
      const saver=this.globals.ResourceSaver=new ResourceSaver(this.services.userFiles!,project.saveSlots,
        key=>this.cache.get(key),map=>new Dictionary([...map].flat()))
      for(const name of ['load','exists','get_cached_ref','has_cached','get_resource_type','get_dependencies'] as const){
        const linked=loader[name]
        const saved:Function=saver[name].bind(saver)
        loader[name]=(path:string,...args:unknown[])=>saver.handles(path)?saved(path,...args):linked(path,...args)
      }
    }
    this.methods=program.bind(this)
    for(const s of this.scripts){
      for(const meta of s.$chain){
        for(const [k,i] of Object.entries(meta.static))assignMethod(s,k,this.methods[i])
        for(const [k,i] of Object.entries(meta.refs))s[checked(k)]=this.scripts[i]
        for(const [key,raw] of Object.entries(meta.constants??{})){
          const value=this.decode(raw)
          Object.defineProperty(s,checked(key),{get:()=>value,set(){throw TypeError('Read-only script constant '+key)}})
        }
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
    this.advanceSound?.(delta)
    const scale=this.tree.services.timing?.time_scale??1
    this.time+=delta*scale;this.frame++
    this.accumulator+=delta
    const dt=this.tree.dt
    for(let n=0;this.accumulator>=dt&&n<8;n++){this.tree.physicsStep(delta,scale);this.accumulator-=dt}
    this.accumulator%=dt
    this.tree.process(delta,delta,scale)
    layout(this.root)
    this.globals.RenderingServer.frame_pre_draw.emit()
    draw?.(this)
    if(draw)this.tree.services.timing?.recordDraw?.()
    if(typeof GDMINI_SPATIAL_SCREEN==='undefined'||GDMINI_SPATIAL_SCREEN)finishSpatialVisibility(this.tree)
    this.globals.RenderingServer.frame_post_draw.emit()
    if(typeof GDMINI_PACKAGES==='undefined'||GDMINI_PACKAGES)
      this.host.packages?.endFrame(draw?this.project.prefetch:undefined)
  }
  dispatch(e:GameInputEvent){this.tree.inputEvent(e)}
  destroy(n:Node){this.tree.destroy(n)}
  tr(key:string,context=''){return this.translation?.translate(key,context)??key}
  private derives(kind:string,type:string){return kind===type||!!this.project.lineage[kind]?.includes(type)}
  makeNative(type:string):Instance{
    if((typeof GDMINI_SPATIAL_REMOTE_3D==='undefined'||GDMINI_SPATIAL_REMOTE_3D)&&type==='RemoteTransform3D')
      return new RemoteTransform3D(this,type)
    if((typeof GDMINI_SPATIAL_REMOTE_2D==='undefined'||GDMINI_SPATIAL_REMOTE_2D)&&type==='RemoteTransform2D')
      return new SpatialRemoteTransform2D(this,type)
    if((typeof GDMINI_SPATIAL_SCREEN==='undefined'||GDMINI_SPATIAL_SCREEN)&&type==='VisibleOnScreenNotifier3D')
      return new VisibleOnScreenNotifier3D(this,type)
    if((typeof GDMINI_SPATIAL_SCREEN_ENABLER==='undefined'||GDMINI_SPATIAL_SCREEN_ENABLER)&&type==='VisibleOnScreenEnabler3D')
      return new VisibleOnScreenEnabler3D(this,type)
    if((typeof GDMINI_SPATIAL_ATLAS==='undefined'||GDMINI_SPATIAL_ATLAS)&&type==='AtlasTexture')
      return new AtlasTexture(this)
    if(typeof GDMINI_SPATIAL_SHEETS==='undefined'||GDMINI_SPATIAL_SHEETS){
      if(type==='Sprite3D')return new Sprite3D(this,type)
      if(type==='Sprite2D')return new Sprite2D(this,type)
    }
    if(typeof GDMINI_SPATIAL_FRAMES==='undefined'||GDMINI_SPATIAL_FRAMES){
      if(type==='AnimatedSprite3D')return new AnimatedSprite3D(this,type)
      if(type==='AnimatedSprite2D')return new AnimatedSprite2D(this,type)
      if(type==='SpriteFrames')return new SpatialSpriteFrames(this)
    }
    if(typeof GDMINI_SPATIAL_AUDIO_3D==='undefined'||GDMINI_SPATIAL_AUDIO_3D){
      if(type==='AudioStreamPlayer3D')return new AudioStreamPlayer3D(this,type)
      if(type==='AudioListener3D')return new AudioListener3D(this,type)
    }
    if((typeof GDMINI_SPATIAL_AUDIO_FLAT==='undefined'||GDMINI_SPATIAL_AUDIO_FLAT)&&type==='AudioStreamPlayer')
      return new SoundPlayer(this,type)
    if((typeof GDMINI_AUDIO==='undefined'||GDMINI_AUDIO||typeof GDMINI_SPATIAL_AUDIO_SERVER==='undefined'||GDMINI_SPATIAL_AUDIO_SERVER)
        &&type.startsWith('Audio')){
      const resource=soundResource(this,type,this.random)
      if(resource)return resource
    }
    if((typeof GDMINI_SPATIAL_ASTAR_3D==='undefined'||GDMINI_SPATIAL_ASTAR_3D)&&type==='AStar3D')
      return new AStar3D()
    if((typeof GDMINI_SPATIAL_ASTAR_2D==='undefined'||GDMINI_SPATIAL_ASTAR_2D)&&type==='AStar2D')
      return new SpatialGraph()
    if((typeof GDMINI_SPATIAL_ASTAR_GRID==='undefined'||GDMINI_SPATIAL_ASTAR_GRID)&&type==='AStarGrid2D')
      return new SpatialGrid()
    if(typeof GDMINI_ACTIONS==='undefined'||GDMINI_ACTIONS){
      const map=(this.tree.input as ActionState).map
      if(typeof GDMINI_SHORTCUT==='undefined'||GDMINI_SHORTCUT){
        if(type==='Shortcut')return new Shortcut()
        if(type==='InputEventShortcut')return map.attach(new InputEventShortcut())
      }
      if((typeof GDMINI_MIDI_INPUT==='undefined'||GDMINI_MIDI_INPUT)&&type==='InputEventMIDI')return map.attach(new InputEventMIDI())
      if(type==='InputEventKey')return map.attach(new InputEventKey())
      if(type==='InputEventMouseButton')return map.attach(new InputEventMouseButton())
      if(type==='InputEventMouseMotion')return map.attach(new InputEventMouseMotion())
      if(type==='InputEventScreenTouch')return map.attach(new InputEventScreenTouch())
      if(type==='InputEventScreenDrag')return map.attach(new InputEventScreenDrag())
      if(typeof GDMINI_GESTURE_INPUT==='undefined'||GDMINI_GESTURE_INPUT){
        if(type==='InputEventPanGesture')return map.attach(new InputEventPanGesture())
        if(type==='InputEventMagnifyGesture')return map.attach(new InputEventMagnifyGesture())
      }
      if(type==='InputEventAction')return map.attach(new InputEventAction())
      if(type==='InputEventJoypadMotion')return map.attach(new InputEventJoypadMotion())
      if(type==='InputEventJoypadButton')return map.attach(new InputEventJoypadButton())
    }
    if((typeof GDMINI_SPATIAL_TIMER==='undefined'||GDMINI_SPATIAL_TIMER)&&type==='Timer')
      return Object.assign(new Timer(),{$kind:type})
    if((typeof GDMINI_TRANSLATION_DOMAINS==='undefined'||GDMINI_TRANSLATION_DOMAINS)&&type==='TranslationDomain')
      return new TranslationDomain(this.translation!)
    if((typeof GDMINI_TRANSLATION_DATA==='undefined'||GDMINI_TRANSLATION_DATA)&&type==='Translation')
      return new Translation()
    if((typeof GDMINI_CONFIG_FILE==='undefined'||GDMINI_CONFIG_FILE)&&type==='ConfigFile')
      return new ConfigFile(this.services.userFiles,map=>new Dictionary([...map].flat()))
    if((typeof GDMINI_ZIP_READER==='undefined'||GDMINI_ZIP_READER)&&type==='ZIPReader')
      return new ZIPReader(this.services.userFiles)
    if((typeof GDMINI_ZIP_PACKER==='undefined'||GDMINI_ZIP_PACKER)&&type==='ZIPPacker')
      return new ZIPPacker(this.services.userFiles)
    if(typeof GDMINI_HTTP==='undefined'||GDMINI_HTTP){
      if(type==='HTTPRequest')return new HTTPRequest()
      if(type==='HTTPClient')return new HTTPClient(this.host.network,map=>new Dictionary([...map].flat()))
    }
    if((typeof GDMINI_WEBSOCKET==='undefined'||GDMINI_WEBSOCKET)&&type==='WebSocketPeer')
      return new WebSocketPeer(this.host.network,map=>new Dictionary([...map].flat()))
    if((typeof GDMINI_WEBSOCKET_MULTIPLAYER==='undefined'||GDMINI_WEBSOCKET_MULTIPLAYER)&&type==='WebSocketMultiplayerPeer')
      return new WebSocketMultiplayerPeer(this.host.network,map=>new Dictionary([...map].flat()))
    if((typeof GDMINI_MULTIPLAYER_PEER==='undefined'||GDMINI_MULTIPLAYER_PEER)&&type==='OfflineMultiplayerPeer')
      return new OfflineMultiplayerPeer()
    if((typeof GDMINI_SCENE_MULTIPLAYER==='undefined'||GDMINI_SCENE_MULTIPLAYER)&&type==='SceneMultiplayer')
      return new SceneMultiplayer()
    if((typeof GDMINI_RESOURCE_PRELOADER==='undefined'||GDMINI_RESOURCE_PRELOADER)&&type==='ResourcePreloader')
      return new ResourcePreloader()
    if((typeof GDMINI_SCENE_SPAWN==='undefined'||GDMINI_SCENE_SPAWN)&&type==='MultiplayerSpawner')
      return new MultiplayerSpawner(path=>this.globals.ResourceLoader.exists(path,'PackedScene')?
        this.load(path).instantiate():null,map=>new Dictionary([...map].flat()))
    if(typeof GDMINI_SCENE_REPLICATION==='undefined'||GDMINI_SCENE_REPLICATION){
      if(type==='SceneReplicationConfig')return new SceneReplicationConfig()
      if(type==='MultiplayerSynchronizer')return new MultiplayerSynchronizer(map=>new Dictionary([...map].flat()))
    }
    if((typeof GDMINI_WEBRTC==='undefined'||GDMINI_WEBRTC)&&type==='WebRTCPeerConnection')
      return new WebRTCPeerConnection(this.host.network,map=>new Dictionary([...map].flat()))
    if((typeof GDMINI_WEBRTC_MULTIPLAYER==='undefined'||GDMINI_WEBRTC_MULTIPLAYER)&&type==='WebRTCMultiplayerPeer')
      return new WebRTCMultiplayerPeer(map=>new Dictionary([...map].flat()))
    if(typeof GDMINI_SPATIAL_SKIN==='undefined'||GDMINI_SPATIAL_SKIN){
      const rig=makeRig(this,type)
      if((typeof GDMINI_SPATIAL_MORPH==='undefined'||GDMINI_SPATIAL_MORPH)&&rig instanceof Geometry3D)
        return morphInstance(rig)
      if(rig)return rig
    }
    if(typeof GDMINI_SPATIAL_MORPH==='undefined'||GDMINI_SPATIAL_MORPH){
      if(type==='ArrayMesh')return new ShapeMesh(this,type)
      if(type==='MeshInstance3D')return morphInstance(new Geometry3D(this,type))
    }
    if(typeof GDMINI_SPATIAL_SKY==='undefined'||GDMINI_SPATIAL_SKY){
      const sky=makeSky(this,type)
      if(sky)return sky
    }
    switch(type){
      case 'Camera3D':return new Camera3D(this,type)
      case 'DirectionalLight3D':case 'OmniLight3D':case 'SpotLight3D':return new Light3D(this,type)
      case 'Node3D':case 'Marker3D':return new Node3D(this,type)
      case 'MeshInstance3D':case 'MultiMeshInstance3D':case 'Label3D':case 'Trail3D':
        return new Geometry3D(this,type)
      case 'Node':case 'WorldEnvironment':case 'CanvasLayer':{
        const n=new SpatialNode(this,type)
        if(type==='CanvasLayer')n.layer=1
        if((typeof GDMINI_SPATIAL_ENVIRONMENT==='undefined'||GDMINI_SPATIAL_ENVIRONMENT)&&type==='WorldEnvironment'){
          n.environment=null
          n.get_environment=()=>n.environment
          n.set_environment=(env:Environment|null)=>{n.environment=env}
        }
        return n
      }
      case 'SubViewport':return new SpatialWindow(this,type)
      case 'CylinderMesh':case 'CapsuleMesh':case 'TorusMesh':case 'PrismMesh':
      case 'ArrayMesh':case 'PlaneMesh':case 'QuadMesh':case 'SphereMesh':case 'BoxMesh':return new Mesh(this,type)
      case 'ShaderMaterial':case 'StandardMaterial3D':case 'ORMMaterial3D':return new Material(this,type)
      case 'BitMap':return new BitMap(this,type)
      case 'StyleBoxTexture':case 'StyleBoxFlat':case 'StyleBoxEmpty':return new Style(this,type)
      case 'Theme':return new Theme(this,type)
      case 'FontFile':return new Font(this,type)
      case 'Texture2D':case 'ViewportTexture':case 'ImageTexture':return new Texture(this,type)
      case 'RandomNumberGenerator':return new RandomGenerator(this,type)
      case 'JSON':
        if(typeof GDMINI_JSON==='undefined'||GDMINI_JSON)
          return Object.assign(new GDJSON(map=>new Dictionary([...map].flat())),{$kind:type})
        throw TypeError('JSON was not linked')
      case 'Resource':case 'RefCounted':case 'Shader':return new DataObject(this,type)
      default:
        if((typeof GDMINI_SPATIAL_ENVIRONMENT==='undefined'||GDMINI_SPATIAL_ENVIRONMENT)&&type==='Environment')
          return new Environment(this,type)
        if((typeof GDMINI_SPATIAL_SURFACE_TOOL==='undefined'||GDMINI_SPATIAL_SURFACE_TOOL)&&type==='SurfaceTool')
          return new SurfaceTool(this,type)
        if((typeof GDMINI_SPATIAL_INSTANCING==='undefined'||GDMINI_SPATIAL_INSTANCING)&&type==='MultiMesh')
          return new MultiMesh(this,type)
        if((typeof GDMINI_SPATIAL_CSG==='undefined'||GDMINI_SPATIAL_CSG)&&type.startsWith('CSG')){
          if(typeof GDMINI_SPATIAL_CSG_COLLISION==='undefined'||GDMINI_SPATIAL_CSG_COLLISION)
            return new CollisionCSG(this,type)
          return new BakedCSG(this,type)
        }
        if(typeof GDMINI_SPATIAL_PATH==='undefined'||GDMINI_SPATIAL_PATH){
          const path=makePath(this,type)
          if(path)return path
        }
        if(typeof GDMINI_SPATIAL_GRID==='undefined'||GDMINI_SPATIAL_GRID){
          const grid=makeGrid(this,type)
          if(grid)return grid
        }
        if((typeof GDMINI_SPATIAL_NAV_MESH==='undefined'||GDMINI_SPATIAL_NAV_MESH)&&type==='NavigationMesh')
          return new NavigationMesh(this)
        if(typeof GDMINI_SPATIAL_NAVIGATION==='undefined'||GDMINI_SPATIAL_NAVIGATION){
          const nav=makeNavigation(this,type)
          if(nav)return nav
        }
        if(typeof GDMINI_SPATIAL_PARTICLES==='undefined'||GDMINI_SPATIAL_PARTICLES){
          const particles=makeParticles(this,type)
          if(particles)return particles
        }
        if(typeof GDMINI_SPATIAL_RAMPS==='undefined'||GDMINI_SPATIAL_RAMPS){
          const ramp=makeRamp(this,type)
          if(ramp)return ramp
        }
        if(typeof GDMINI_SPATIAL_ANIMATION==='undefined'||GDMINI_SPATIAL_ANIMATION){
          const animation=makeAnimation(this,type)
          if(animation)return animation
        }
        if(typeof GDMINI_SPATIAL_PHYSICS==='undefined'||GDMINI_SPATIAL_PHYSICS){
          const physics=makePhysics(this,type)
          if(physics)return physics
        }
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
        // Dynamic reads use the actual script's prototype. Share each
        // session's decoded values and read-only accessors across instances.
        for(const key of Object.keys(meta.constants??{}))
          Object.defineProperty(p,key,Object.getOwnPropertyDescriptor(script,key)!)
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
      if(typeof GDMINI_GROUP_ACTIONS==='undefined'||GDMINI_GROUP_ACTIONS)
        registerGroupMembers(p,script.$chain.flatMap(row=>Object.keys(row.methods)),script.$chain.flatMap(row=>row.fields))
      p.get_script=()=>script
      if(typeof GDMINI_SCENE_RPC==='undefined'||GDMINI_SCENE_RPC)
        this.sceneHooks?.get(script)?.(p,map=>new Dictionary([...map].flat()))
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
    if(v.k==='Array'||v.k==='Vector2[]'||v.k.startsWith('Packed'))return array(v.packed??v.k,v.v.map((x:any)=>this.decode(x)))
    const args=v.v.map((x:any)=>x==='+inf'?Infinity:x==='-inf'?-Infinity:x==='nan'?NaN:x)
    return this.make(v.k,...args)
  }
  load(path:string):any{
    if((typeof GDMINI_RESOURCE_SAVER==='undefined'||GDMINI_RESOURCE_SAVER)&&this.globals.ResourceSaver?.handles(path))
      return this.globals.ResourceSaver.load(path)
    const key=this.requests?.check(path)??this.project.aliases[path]??path
    if(this.cache.has(key))return this.cache.get(key)
    if(own(this.project.scenes,key)){
      const packed=new Packed(this,key);this.cache.set(key,packed);return packed
    }
    const tex=this.project.textures[key]
    if(tex){
      const result=(typeof GDMINI_SPATIAL_HDR==='undefined'||GDMINI_SPATIAL_HDR)&&tex.rgb9e5_height?
        Object.assign(new HDRTexture(this,'Texture2D'),tex,{height:tex.rgb9e5_height,resource_path:key}):
        Object.assign(new Texture(this,'Texture2D'),tex,{resource_path:key})
      this.cache.set(key,result);return result
    }
    const spec=this.project.catalog[key]
    if(!spec)return null
    if((typeof GDMINI_SPATIAL_FRAMES==='undefined'||GDMINI_SPATIAL_FRAMES)&&spec.kind==='SpriteFrames'){
      const frames=loadFrames(this,key,spec.animations)
      this.cache.set(key,frames)
      return frames
    }
    if((typeof GDMINI_AUDIO==='undefined'||GDMINI_AUDIO||typeof GDMINI_SPATIAL_AUDIO_SERVER==='undefined'||GDMINI_SPATIAL_AUDIO_SERVER)
        &&spec.kind.startsWith('Audio')){
      const stream=soundResource(this,spec.kind,this.random,key,spec)
      if(!stream)throw TypeError('Unsupported audio resource '+spec.kind)
      this.cache.set(key,stream)
      return stream
    }
    const obj=(typeof GDMINI_SCENE_REPLICATION==='undefined'||GDMINI_SCENE_REPLICATION)&&spec.kind==='SceneReplicationConfig'?
      new SceneReplicationConfig(key,spec.replication):spec.script?this.load(spec.script).new():this.makeNative(spec.kind)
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
          const surface:Record<string,unknown>={material,primitive:s.primitive,name:s.name}
          for(let i=0;i<data.length;i++){
            const values=data[i]
            if((typeof GDMINI_SPATIAL_MESH_DATA==='undefined'||GDMINI_SPATIAL_MESH_DATA)&&typeof values==='string'){
              surface[s.channels[i]]=meshChannel(values,key)
              continue
            }
            if(!Array.isArray(values)||!values.every(Number.isFinite))throw TypeError('Invalid mesh channel '+key)
            surface[s.channels[i]]=values
          }
          return surface
        }
        const surface={...s,material}
        if(typeof GDMINI_SPATIAL_MESH_DATA==='undefined'||GDMINI_SPATIAL_MESH_DATA)unpackSurface(surface,key)
        return surface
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
    if(typeof GDMINI_SPATIAL_CSG_RUNTIME==='undefined'||GDMINI_SPATIAL_CSG_RUNTIME)
      for(const node of nodes.values())node.$csg?.seal()
    for(const edge of spec.connections)nodes.get(edge.from)![edge.signal].connect(
      methodCallable(nodes.get(edge.to)!,edge.method),(edge.flags??0)&15)
    const root=nodes.get('.')! as SpatialNode
    this.requests?.holdInstance(path,root)
    return root
  }
  is(v:any,type:string):boolean{
    if(type==='Variant')return true
    if(v==null)return type==='Nil'
    if(type.startsWith('Packed')&&type.endsWith('Array'))return Array.isArray(v)&&arrayType(v)===type
    if(type==='Array'||type.startsWith('Array['))return Array.isArray(v)&&!arrayType(v).startsWith('Packed')
    if(type==='Dictionary'||type.startsWith('Dictionary['))return v instanceof Dictionary
    if(type==='Callable')return typeof v==='function'
    if(type==='String'||type==='StringName')return typeof v==='string'
    if(type==='int'&&typeof v==='bigint')return true
    if(type==='int'||type==='float')return typeof v==='number'
    if(type==='bool')return typeof v==='boolean'
    if(typeof GDMINI_TWEEN==='undefined'||GDMINI_TWEEN){
      if(v instanceof Tween||v instanceof Tweener)return type===v.get_class()||type==='RefCounted'||type==='Object'||
        type==='Tweener'&&v instanceof Tweener
    }
    if(type==='SceneTree')return v===this.tree
    if(type==='InputEvent')return v instanceof InputEvent
    if(type==='InputEventFromWindow')return v instanceof InputEventFromWindow
    if(type==='InputEventMouse')return v instanceof InputEventMouse
    if(typeof GDMINI_ACTIONS==='undefined'||GDMINI_ACTIONS){
      if(type==='InputEventAction')return v instanceof InputEventAction
      if(type==='InputEventWithModifiers')return v instanceof InputEventWithModifiers
      if(typeof GDMINI_GESTURE_INPUT==='undefined'||GDMINI_GESTURE_INPUT){
        if(type==='InputEventGesture')return v instanceof InputEventGesture
        if(type==='InputEventPanGesture')return v instanceof InputEventPanGesture
        if(type==='InputEventMagnifyGesture')return v instanceof InputEventMagnifyGesture
      }
      if(typeof GDMINI_SHORTCUT==='undefined'||GDMINI_SHORTCUT){
        if(type==='Shortcut')return v instanceof Shortcut
        if(type==='InputEventShortcut')return v instanceof InputEventShortcut
      }
      if((typeof GDMINI_MIDI_INPUT==='undefined'||GDMINI_MIDI_INPUT)&&type==='InputEventMIDI')return v instanceof InputEventMIDI
      if(type==='InputEventKey')return v instanceof InputEventKey
      if(type==='InputEventJoypadButton')return v instanceof InputEventJoypadButton
      if(type==='InputEventJoypadMotion')return v instanceof InputEventJoypadMotion
    }
    if(type==='InputEventMouseButton')return v instanceof InputEventMouseButton
    if(type==='InputEventMouseMotion')return v instanceof InputEventMouseMotion
    if(type==='InputEventScreenTouch')return v instanceof InputEventScreenTouch
    if(type==='InputEventScreenDrag')return v instanceof InputEventScreenDrag
    if(v.$kind&&this.derives(v.$kind,type))return true
    if((typeof GDMINI_AUDIO==='undefined'||GDMINI_AUDIO||typeof GDMINI_SPATIAL_AUDIO_SERVER==='undefined'||GDMINI_SPATIAL_AUDIO_SERVER)
        &&isAudio(v,type))return true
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
  typedDict(type:string,...args:any[]){return tagCollection(new Dictionary(args),type)}
  range=range
  iterate(v:any):Iterable<any>{return typeof v==='number'?range(v):v}
  make(type:string,...args:any[]):any{
    const [a,b]=args
    switch(type){
      case 'int':return Math.trunc(Number(a??0))||0
      case 'float':return Number(a??0)
      case 'bool':return this.truth(a)
      case 'String':case 'StringName':case 'NodePath':return String(a??'')
      case 'Callable':case 'Signal':return args.length===2?this.get(a,checked(b)):a??(type==='Signal'?emptySignal:emptyCallable)
      case 'Dictionary':return a??new Dictionary()
      case 'Array':return a?Array.from(a):[]
    }
    if(type.startsWith('Packed')||type.startsWith('Array['))return array(type,a?Array.from(a):[])
    if(type.startsWith('Dictionary['))return new Dictionary()
    return makeValue(type,...args)
  }
  lambda(owner:GDObject|null,fn:Function,name:string,...args:any[]){
    return nameCallable(trackCallable(fn.bind(owner,...args),owner),name)
  }
  start(owner:GDObject|null,body:Generator){return gdStart(owner,body)}
  utility(name:string,...args:any[]){
    if(!this.util[name])throw TypeError('Unknown utility '+name)
    return this.util[name](...args)
  }
  staticCall(type:string,name:string,...args:any[]){
    if((typeof GDMINI_SPATIAL_PATH==='undefined'||GDMINI_SPATIAL_PATH)&&
       type==='PathFollow3D'&&name==='correct_posture')return correctPosture(args[0],args[1])
    if((typeof GDMINI_SCENE_MULTIPLAYER==='undefined'||GDMINI_SCENE_MULTIPLAYER)&&type==='MultiplayerAPI'){
      if(name==='create_default_interface')return MultiplayerAPI.create_default_interface()
      if(name==='get_default_interface')return MultiplayerAPI.get_default_interface()
    }
    if(type==='Callable'&&name==='create'){
      const [owner,key]=args
      if(!(owner instanceof GDObject)||!owner.has_method(checked(key)))throw TypeError('Expected a linked method')
      return methodCallable(owner,key)
    }
    if((typeof GDMINI_SPATIAL_PHYSICS==='undefined'||GDMINI_SPATIAL_PHYSICS)&&
       type==='PhysicsRayQueryParameters3D'&&name==='create'){
      const [from,to,collision_mask=0xffffffff,exclude=[]]=args
      return Object.assign(this.makeNative(type),{from,to,collision_mask,exclude})
    }
    return this.services.staticCall(type,name,...args)
  }
  get(obj:any,key:any):any{
    if(obj==null)throw TypeError('Cannot read '+key+' on null')
    if(obj instanceof RID)throw TypeError('RID has no readable fields')
    if(obj instanceof Dictionary)return obj.get(key)
    if(Array.isArray(obj)||typeof obj==='string'){
      if(typeof key==='string')return (...args:any[])=>this.call(obj,key,...args)
      return obj[indexOf(obj,key)]
    }
    if(typeof key==='number'&&obj instanceof Basis)return basisColumn(obj,key)
    if((typeof GDMINI_PROJECTION==='undefined'||GDMINI_PROJECTION)&&obj instanceof Projection)
      return projectionColumn(obj,key)
    if(typeof key==='number'&&axes(obj))key=axes(obj)![key]
    if(obj instanceof Color&&(key==='r8'||key==='g8'||key==='b8'||key==='a8'))return colorField(obj,key)
    if(obj instanceof Color&&(key==='h'||key==='s'||key==='v'))return hsv(obj)[key as 'h'|'s'|'v']
    checked(key)
    if(obj instanceof Material&&key.startsWith('shader_parameter/'))return obj.get_shader_parameter(key.slice(17))
    if((typeof GDMINI_SPATIAL_MORPH==='undefined'||GDMINI_SPATIAL_MORPH)&&obj.$morph&&key.startsWith('blend_shapes/'))
      return obj.$morph.get(obj.$morph.find(key.slice(13)))
    if(obj instanceof Geometry3D&&key.startsWith('surface_material_override/'))return obj.get_surface_override_material(+key.split('/')[1])
    if(key==='size'&&obj===this.root)return this.screen
    const v=obj[key]
    if(typeof v==='function'){
      if(obj instanceof Quaternion||obj instanceof Basis||obj instanceof Transform3D||obj instanceof Plane||obj instanceof AABB)
        throw TypeError('Unknown spatial value property '+key)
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
    else if((typeof GDMINI_SPATIAL_MORPH==='undefined'||GDMINI_SPATIAL_MORPH)&&obj.$morph&&key.startsWith('blend_shapes/'))
      obj.$morph.set(obj.$morph.find(key.slice(13)),v)
    else if(obj instanceof Geometry3D&&key.startsWith('surface_material_override/'))obj.set_surface_override_material(+key.split('/')[1],v)
    else if(obj instanceof CanvasNode&&key==='anchors_preset')obj.set_anchors_preset(v)
    else obj[checked(key)]=v
    return obj
  }
  call(obj:any,name:string,...args:any[]):any{
    if(obj instanceof RID){
      if(!args.length&&name==='get_id')return obj.get_id()
      if(!args.length&&name==='is_valid')return obj.is_valid()
      throw TypeError('Invalid RID method or arguments')
    }
    if(name==='get_version_info'&&obj===this.globals.Engine)return new Dictionary([...obj.get_version_info()].flat())
    if(name==='is_valid'&&obj==null)return false
    if(name==='is_null'&&obj==null)return true
    if(name==='get_argument_count'&&obj==null)return 0
    const inspect=obj instanceof Signal?this.signalMethods?.[name]:
      typeof obj==='function'?this.callableMethods?.[name]:
      obj==null?this.callableMethods?.[name]??this.signalMethods?.[name]:undefined
    if(inspect){
      const value=name==='rpc'||name==='rpc_id'?inspect(obj,...args):inspect(obj)
      if(name==='get_object_id'&&value){
        const target=obj instanceof Signal?obj[signalOwner]():callableReceiver(obj)
        if(target?.[alive])this.globals.$ids.set(value,target)
      }
      return value
    }
    if(obj==null)throw TypeError('Cannot call '+name+' on null')
    if(typeof obj==='function'){
      if(name==='is_valid')return callableValid(obj)
      if(name==='is_null')return false
      if(name==='call')return obj(...args)
      if(name==='callv')return obj(...args[0])
      if(name==='get_argument_count')return obj.length
      if(name==='call_deferred'){this.tree.defer(()=>{if(callableValid(obj))obj(...args)});return null}
      if(name==='bind'||name==='unbind'||name==='bindv'){
        const skip=name==='unbind'?args[0]:0
        if(!Number.isSafeInteger(skip)||skip<0)throw RangeError('Invalid unbind count')
        if(name==='unbind'&&!skip)return obj
        const tail=skip?[]:name==='bindv'?args[0].slice():args
        const fn=(...params:any[])=>skip?obj(...params.slice(0,params.length-skip)):obj(...params,...tail)
        Object.defineProperty(fn,'length',{value:obj.length+skip-tail.length})
        return recordBound(trackCallable(fn,callableReceiver(obj)??null,obj),obj,tail,skip)
      }
      throw TypeError('Invalid callable method '+name)
    }
    if(this.collectionMethods?.[name]&&(Array.isArray(obj)||obj instanceof Dictionary))
      return this.collectionMethods[name](obj,...args)
    if(Array.isArray(obj))return arrayCall(obj,name,args,this.random)
    if(typeof obj==='string'){
      const helper=this.textMethods?.[name]
      if(!helper)return stringCall(obj,name,args)
      if(name==='format'&&args[0] instanceof Dictionary)args[0]=args[0].entries
      return helper(obj,...args)
    }
    if(axes(obj))return vectorCall(obj,name,args)
    if((typeof GDMINI_PROJECTION==='undefined'||GDMINI_PROJECTION)&&obj instanceof Projection)
      return projectionCall(obj,name,args)
    if(obj instanceof Basis||obj instanceof Transform3D||obj instanceof Plane||obj instanceof AABB)
      return spaceCall(obj,name,args)
    if(obj instanceof Rect2||obj instanceof Rect2i)return rectCall(obj,name,args)
    if(obj instanceof Signal&&name==='get_connections')return obj[signalConnections]().map(
      ({fn,flags})=>new Dictionary(['signal',obj,'callable',fn,'flags',flags]))
    if(obj instanceof GDObject){
      if(name==='get')return this.get(obj,args[0])
      if(name==='set'){this.set(obj,args[0],args[1]);return null}
      if(name==='call'||name==='callv')return this.call(obj,checked(args[0]),...(name==='callv'?args[1]:args.slice(1)))
      if(name==='get_instance_id'){
        const id=obj.get_instance_id();this.globals.$ids.set(id,obj);return id
      }
      if(name==='get_signal_connection_list'||name==='get_incoming_connections')
        return (name==='get_incoming_connections'?obj.get_incoming_connections():obj.get_signal_connection_list(args[0]))
          .map(row=>new Dictionary([...row].flat()))
      if((typeof GDMINI_DECLARED_SIGNALS==='undefined'||GDMINI_DECLARED_SIGNALS||
          typeof GDMINI_METHOD_COUNTS==='undefined'||GDMINI_METHOD_COUNTS)&&this.project.memberInfo&&
          (name==='get_signal_list'||name==='has_signal'||name==='add_user_signal'||name==='get_method_argument_count')){
        const key=this.scriptOf.get(obj)?.resource_path??obj.get_class()
        const fields=this.project.memberInfo[key]
        if(fields)registerMemberInfo(obj,fields)
      }
      if((typeof GDMINI_SIGNAL_LIST==='undefined'||GDMINI_SIGNAL_LIST)&&name==='get_signal_list')
        return obj.get_signal_list(entries=>new Dictionary([...entries].flat()))
      if((typeof GDMINI_DEEP_COPY==='undefined'||GDMINI_DEEP_COPY)&&obj instanceof DataObject&&
          (name==='duplicate_deep'||name==='duplicate'&&args[0]&&this.scriptOf.has(obj)))
        return duplicateRoot(obj,name==='duplicate'?1:args[0])
      if(name==='duplicate'&&this.scriptOf.has(obj)&&obj instanceof DataObject){
        const copy=this.scriptOf.get(obj)!.new()
        if(copy instanceof DataObject)cloneResourceInfo(obj,copy)
        for(const meta of this.scriptOf.get(obj)!.$chain)for(const key of meta.storage??[])copy.$fields[key]=obj.$fields[key]
        return copy
      }
      if(name==='free'&&!(obj instanceof Node)){obj[dispose]();return null}
      if(obj instanceof CanvasNode&&name.startsWith('draw_')){
        // Drawing is deferred until _draw has finished. Flat paint fields are
        // scalars and immutable Color/Vector2 values, so capture them now.
        if(name==='draw_style_box'&&args[0]?.$kind==='StyleBoxFlat')args[0]={...args[0]}
        obj.$ops.push({name,args})
        return null
      }
    }
    const fn=obj[checked(name)]
    if(typeof fn!=='function')throw TypeError('Unknown method '+(obj.$kind??valueType(obj)??'object')+'.'+name)
    return fn.apply(obj,args)??null
  }
  inputLocal(node:SpatialNode,p:Vector2){
    return node instanceof CanvasNode?transformPoint(inverse(node.get_global_transform().affine),p):p
  }
  private gui(e:PointerEvent2D|InputEventGesture){
    const gesture=(typeof GDMINI_GESTURE_INPUT==='undefined'||GDMINI_GESTURE_INPUT)&&e instanceof InputEventGesture
    const down=e instanceof InputEventMouseButton||e instanceof InputEventScreenTouch
    const id='index' in e?e.index:0
    let hit=gesture?undefined:this.capture.get(id)
    if(hit&&!hit.is_inside_tree()){this.capture.delete(id);hit=undefined}
    if(gesture||down&&e.pressed){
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
      if(hit&&!gesture)this.capture.set(id,hit)
    }
    if(!hit)return false
    if(down&&!e.pressed)this.capture.delete(id)
    for(let n:CanvasNode|null=hit;n;n=n.get_parent_control()){
      if(n.mouse_filter===2)continue
      const local=n.make_input_local(e)
      if((typeof GDMINI_GESTURE_INPUT==='undefined'||GDMINI_GESTURE_INPUT)&&gesture){
        n.gui_input.emit(local)
        if(!n.is_inside_tree()||this.viewport.is_input_handled())return true
        n._gui_input?.(local)
        if(!n.is_inside_tree()||this.viewport.is_input_handled())return true
        if(n.top_level)break
        continue
      }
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

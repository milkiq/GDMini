import type {Vector2,Vector2i} from '../value.js'
import type {Viewport2D} from '../viewport.js'
import type {Node,SceneTree} from '../tree.js'
import type {ActionConfig} from '../actions.js'
import type {SaveStorage,WindowState} from '../ports.js'
import type {DataFiles} from '../files.js'
import type {NetworkPort} from '../network-port.js'
import type {MidiInputPort} from '../platform.js'
import type {LocaleCatalog,TranslationServer} from '../translation.js'
import type {PackageManager,PackageManifest} from '../packages.js'
import type {Camera3D,SpatialNode,SpatialWindow} from './nodes.js'
import type {AudioBackend} from '../audio-port.js'
import type {AudioBusConfig} from '../audio-server.js'
import type {PhysicsWorld} from './physics.js'
import type {NavigationServer3D,NavigationSettings} from './navigation.js'

export interface SpatialHost {
  network?:NetworkPort
  now?:()=>number
  packages?:PackageManager
  fontFamily?:string
  locale?:string
  args?:string[]
  mobile?:boolean
  platformFeatures?:readonly string[]
  midi?:MidiInputPort
  windowState?:WindowState
  touchscreen?:boolean
  dpi?:number
  safeArea?:{left:number,top:number,width:number,height:number}
  storage?:SaveStorage|{read:(key:string)=>string|null,write:(key:string,value:string|null)=>void,keys?:()=>readonly string[]}
  measure?:(text:string,size:number)=>number
  image?:(file:string,alphaFile?:string)=>any
  surface?:(width:number,height:number)=>any
  audio?:AudioBackend|((file:string,loop:boolean,pitch:number,gain:number,done:()=>void,
    pan:number,offset:number)=>{stop:()=>void,volume:(gain:number)=>void,mix?:(gain:number,pan:number,pitch:number)=>void,
    position?:()=>number})
  vibrate?:(ms:number)=>void
  log?:(level:'log'|'warn'|'error',...args:any[])=>void
}
export interface World {
  physics?:PhysicsWorld
  navigation?:NavigationServer3D
  host:SpatialHost
  tree:SceneTree
  viewport:Viewport2D
  camera:Camera3D|null
  readonly audioViews?:Set<SpatialWindow>
  screen:Vector2i
  time:number
  frame:number
  readonly translation?:TranslationServer
  globals:Record<string,any>
  project:ProjectData
  load:(path:string)=>any
  is:(value:any,type:string)=>boolean
  tr:(key:string,context?:string)=>string
  makeNative:(type:string)=>any
  destroy:(node:Node)=>void
  inputLocal:(node:SpatialNode,pos:Vector2)=>Vector2
}
export interface ScriptInfo {
  path:string
  name?:string
  base:string
  parent?:number
  methods:Record<string,number>
  static:Record<string,number>
  signals:string[]
  fields:string[]
  storage?:string[]
  tool?:boolean
  abstract?:boolean
  refs:Record<string,number>
  constants?:Record<string,unknown>
  variables:[string,string][]
  access:Record<string,{get?:string,set?:string}>
}
export interface SceneSpec {
  nodes:{path:string,name:string,type:string,script?:string,props:[string,any][],groups?:string[],owner?:string,
    unique_name_in_owner?:boolean}[]
  connections:{from:string,to:string,signal:string,method:string,flags?:number}[]
}
export interface ProjectData {
  startup?:string[]
  package_manifest?:PackageManifest
  prefetch?:string[]
  project:{width:number,height:number,fps:number,entry:string,aspect:'keep'|'ignore'|'expand',background:any,
    engine_version?:readonly (readonly [string,string|number])[],jitter?:number,physics_interpolation?:boolean,
    public_settings?:import('../project-values.js').PublicSettings,
    physics3d?:{engine?:string,gravity:number,direction:[number,number,number],linear_damp:number,angular_damp:number},
    animation3d?:boolean,
    sprites3d?:boolean,
    panning_strength_3d?:number,
    audio_buses?:readonly AudioBusConfig[],
    sync_looping_audio?:boolean,
    skin3d?:boolean,
    morph3d?:boolean,
    particles3d?:boolean,
    grid3d?:boolean,
    navigation3d?:NavigationSettings,
    path3d?:boolean,
    csg3d?:boolean,
    csg_runtime?:boolean,
    csg_collision?:boolean,
    ramps3d?:boolean,
      sky3d?:boolean,
    translations?:readonly LocaleCatalog[],locale_fallback?:string,locale_test?:string,
    pseudolocalization?:import('../pseudolocalization.js').PseudoConfig,
    name?:string,seed?:number,emulate_touch_from_mouse?:boolean,emulate_mouse_from_touch?:boolean,
    ignore_joypad_on_unfocused_application?:boolean}
  autoloads:{name:string,path:string,script?:string,singleton:boolean}[]
  scenes:Record<string,SceneSpec>
  catalog:Record<string,any>
  textures:Record<string,{width:number,height:number,file:string,alpha_file?:string,rgb9e5_height?:number}>
  aliases:Record<string,string>
  resourceUIDs?:Record<string,string>
  dataFiles:DataFiles
  resourceIndex?:import('../resource-index.js').ResourceInfo
  sceneStates?:Record<string,import('../scene-state.js').StateLayout>
  classDB?:import('../class-database.js').ClassTable
  singletons?:readonly string[]
  saveSlots?:readonly import('../resource-saver.js').ResourceSlot[]
  fileProbes?:string[]
  actions?:ActionConfig
  memberInfo?:Record<string,import('../member-info.js').MemberInfo>
  lineage:Record<string,string[]>
}
export interface Program {
  classes:ScriptInfo[]
  bind:(runtime:any)=>Function[]
}

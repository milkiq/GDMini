import type {Vector2,Vector2i} from '../value.js'
import type {Viewport2D} from '../viewport.js'
import type {Node,SceneTree} from '../tree.js'
import type {PackageManager,PackageManifest} from '../packages.js'
import type {Camera3D,SpatialNode} from './nodes.js'

export interface SpatialHost {
  packages?:PackageManager
  fontFamily?:string
  locale?:string
  args?:string[]
  mobile?:boolean
  safeArea?:{left:number,top:number,width:number,height:number}
  storage?:{read:(key:string)=>string|null,write:(key:string,value:string|null)=>void}
  measure?:(text:string,size:number)=>number
  image?:(file:string,alphaFile?:string)=>any
  surface?:(width:number,height:number)=>any
  audio?:(file:string,loop:boolean,pitch:number,gain:number,done:()=>void)=>{stop:()=>void,volume:(gain:number)=>void}
  vibrate?:(ms:number)=>void
  log?:(level:'log'|'warn'|'error',...args:any[])=>void
}
export interface World {
  host:SpatialHost
  tree:SceneTree
  viewport:Viewport2D
  camera:Camera3D|null
  screen:Vector2i
  time:number
  frame:number
  locale:string
  globals:Record<string,any>
  project:ProjectData
  load:(path:string)=>any
  is:(value:any,type:string)=>boolean
  tr:(key:string)=>string
  makeNative:(type:string)=>any
  destroy:(node:Node)=>void
  mix:(player:any)=>void
  updateMix:()=>void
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
  refs:Record<string,number>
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
    name?:string,seed?:number,emulate_touch_from_mouse?:boolean,emulate_mouse_from_touch?:boolean}
  autoloads:{name:string,path:string,script?:string,singleton:boolean}[]
  scenes:Record<string,SceneSpec>
  catalog:Record<string,any>
  textures:Record<string,{width:number,height:number,file:string,alpha_file?:string}>
  aliases:Record<string,string>
  translations:Record<string,Record<string,string>>
  dataFiles:Record<string,string>
  lineage:Record<string,string[]>
}
export interface Program {
  classes:ScriptInfo[]
  bind:(runtime:any)=>Function[]
}

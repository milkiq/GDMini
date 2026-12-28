import {GDObject,alive,callableMethodName,callableReceiver,callableValid} from './object.js'
import {gdBound,gdUnboundCount} from './async.js'
import type {DictionaryFactory} from './variant-binary.js'
import type {Node} from './tree.js'

type Config={rpc_mode:number,transfer_mode?:number,channel?:number,call_local?:boolean}
type Declaration={name:string,types:string[],minimum:number,config?:Config,choices?:Config[]}
type Handler=(this:Node,...args:unknown[])=>unknown
type Schema={methods:Declaration[],checksums:string[]}
type Binding={schema:Schema,handlers:Handler[],wrap:DictionaryFactory}
export type Endpoint=Declaration&{config:Config,id:number,invoke:Handler}
type Table={checksum:string,byId:Map<number,Endpoint>,byName:Map<string,Endpoint>,wrap:DictionaryFactory}
const linked=/* @__PURE__ */Symbol('linked RPC endpoints')
const configured=/* @__PURE__ */new WeakMap<object,Map<string,Config>>()
const tables=/* @__PURE__ */new WeakMap<object,Table>()
function binding(node:object):Binding|undefined{return (node as {[linked]?:Binding})[linked]}

// Generated classes pass fixed function references. The wire never supplies
// a JavaScript property name, and a reconfigured node cannot add a handler.
export function registerSceneRPC(proto:object,schema:Schema,handlers:Handler[],wrap:DictionaryFactory=m=>m){
  Object.defineProperty(proto,linked,{value:{schema,handlers,wrap}})
}
function asMap(input:unknown){
  if(input instanceof Map)return input
  if(input&&typeof input==='object'&&'entries' in input&&input.entries instanceof Map)return input.entries
}
export function configureRPC(node:object,name:string,config:unknown){
  const choices=binding(node)?.schema.methods.find(m=>m.name===name)?.choices
  if(!choices)return
  const settings=configured.get(node)??new Map<string,Config>()
  if(config===null)settings.delete(name)
  else{
    const map=asMap(config)
    const choice=map&&choices.find(c=>Object.keys(c).length===map.size&&
      Object.entries(c).every(([k,v])=>map.get(k)===v))
    if(!choice)return
    settings.set(name,choice)
  }
  configured.set(node,settings)
  tables.delete(node)
}
export function rpcConfig(node:object,script=false){
  const data=binding(node)
  const config=script?data?.schema.methods.filter(m=>m.config).map(m=>[m.name,m.config!] as const):configured.get(node)
  if(!data||!config)return null
  const copy=new Map()
  for(const [name,cfg] of config)copy.set(name,data.wrap(new Map(Object.entries(cfg))))
  return data.wrap(copy)
}
export function rpcTable(node:object){
  const cached=tables.get(node)
  if(cached)return cached
  const data=binding(node)
  if(!data)return
  const {schema,handlers,wrap}=data
  const byId=new Map<number,Endpoint>(),byName=new Map<string,Endpoint>()
  let scriptId=0,nativeId=0x8000,mask=0,bit=1
  for(let i=0;i<schema.methods.length;i++){
    const method=schema.methods[i]
    const config=method.config??configured.get(node)?.get(method.name)
    if(!method.config){
      if(config)mask|=bit
      bit<<=1
    }
    if(!config)continue
    const id=method.config?scriptId++:nativeId++
    const endpoint={...method,id,config,invoke:handlers[i]}
    byId.set(id,endpoint)
    byName.set(method.name,endpoint)
  }
  const result={byId,byName,wrap,checksum:schema.checksums[mask]}
  tables.set(node,result)
  return result
}
export function rpcTarget(value:unknown):value is Node{
  return value instanceof GDObject&&value[alive]&&!!binding(value)
}
type Named=Parameters<typeof callableReceiver>[0]
export function callableRPCId(fn:Named,id:number,...args:unknown[]){
  if(!callableValid(fn))return
  const node=callableReceiver(fn),name=callableMethodName(fn),skip=gdUnboundCount(fn)
  if(!rpcTarget(node)||skip>args.length||!rpcTable(node)?.byName.has(name))return
  node.get_multiplayer()?.rpc(id,node,name,[...args.slice(0,args.length-skip),...gdBound(fn)])
}
export function callableRPC(fn:Named,...args:unknown[]){callableRPCId(fn,0,...args)}

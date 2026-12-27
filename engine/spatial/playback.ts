import {alive} from '../object.js'
import {Quaternion,Vector3} from '../value.js'
import type {Node} from '../tree.js'
import {clamp} from './values.js'
import {AUDIO,METHOD,NESTED,POSITION,ROTATION,SCALE,SHAPE,VALUE,
  epsilon,interpolate,keyAt,mod,sample,type Key,type Track} from './tracks.js'
import type {Animation} from './clips.js'
import type {SpatialGame} from './runtime.js'
import type {Skeleton3D} from './skeleton.js'
import {times} from './math.js'

export type Cursor={name:string,clip:Animation,pos:number,speed:number,begin:number,end:number,
  start:boolean,seek:boolean,capture?:{duration:number,elapsed:number,values:Map<Track,any>}}
type Step={from:number,to:number,back:boolean,edge:number,initial:boolean,seek:boolean}
export type Blend={cursor:Cursor,left:number,duration:number}
type Binding={path:string,props:string[],id:string,channel:string,bone?:string}
type Entry={target:Node,props:string[],value:any,total:number,bone?:number}
const rest=[null,/* @__PURE__ */new Vector3(),/* @__PURE__ */new Quaternion(),/* @__PURE__ */new Vector3(1,1,1)]
const properties=['','position','quaternion','scale']

// Animation length may change while a player still references the resource.
export const begin=(c:Cursor)=>clamp(c.begin,0,c.clip.length)
export const end=(c:Cursor)=>c.end<0?c.clip.length:Math.min(c.end,c.clip.length)
export function move(c:Cursor,dt:number):Step{
  const lo=begin(c),hi=end(c),width=hi-lo
  const from=c.pos,raw=from+c.speed*dt,back=dt<0?c.speed>0:c.speed<0
  const edge=raw<lo-epsilon?-1:raw>hi+epsilon?1:0
  const {start:initial,seek}=c
  if(width<=0)c.pos=lo
  else if(c.clip.loop_mode===1)c.pos=mod(raw-lo,width)+lo
  else if(c.clip.loop_mode===2){
    c.pos=hi-Math.abs(mod(raw-lo,width*2)-width)
    if(edge)c.speed=-c.speed
  }else c.pos=clamp(raw,lo,hi)
  c.start=c.seek=false
  if(c.capture)c.capture.elapsed+=Math.abs(dt)
  return {from,to:c.pos,back,edge,initial,seek}
}

function visit(t:Track,c:Cursor,s:Step,emit:(key:Key)=>void){
  const keys=t.keys
  if(s.initial||s.seek){
    let i=keyAt(keys,s.to)
    if(s.back&&(i<0||keys[i].time<s.to-epsilon))i++
    const key=keys[i]
    if(key&&(Math.abs(key.time-s.to)<epsilon||s.seek&&t.type!==VALUE))emit(key)
    return
  }
  if(Math.abs(s.from-s.to)<epsilon&&!s.edge)return
  const range=(from:number,to:number,back:boolean,include=false)=>{
    if(back){
      let i=keyAt(keys,from-(include?0:2*epsilon))
      for(;i>=0&&keys[i].time>=to-epsilon;i--)emit(keys[i])
    }else{
      let i=keyAt(keys,from-(include?2*epsilon:0))+1
      for(;i<keys.length&&keys[i].time<=to+epsilon;i++)emit(keys[i])
    }
  }
  if(c.clip.loop_mode===2&&s.edge){
    const turn=s.back?begin(c):end(c)
    range(s.from,turn,s.back);range(turn,s.to,!s.back)
  }else if(c.clip.loop_mode===1&&(s.back?s.to>s.from:s.to<s.from)){
    range(s.from,s.back?begin(c):end(c),s.back)
    range(s.back?end(c):begin(c),s.to,s.back,true)
  }else range(s.from,s.to,s.back)
}

// Keep parsed paths, never stale object references. Replacing a node, a
// material or a script-owned resource between two frames must rebind it.
function parse(t:Track):Binding{
  const [path,...parts]=t.path.split(':')
  const props=t.type===POSITION?['position']:t.type===ROTATION?['quaternion']:t.type===SCALE?['scale']:
    t.type===SHAPE?['blend_shapes/'+parts[0]]:parts
  const bone=t.type>=POSITION&&t.type<=SCALE?parts[0]:undefined
  const channel=(path||'.')+(bone?':'+bone:'')
  return {path:path||'.',props,id:[channel,...props].join(':'),channel,bone}
}
function assign(game:SpatialGame,target:any,parts:string[],index:number,value:any):any{
  const key=parts[index]
  if(index===parts.length-1)return game.set(target,key,value)
  const nested=game.get(target,key)
  if(nested==null)return target
  const result=assign(game,nested,parts,index+1,value)
  return nested===result?target:game.set(target,key,result)
}
export class Pose {
  private readonly paths=new Map<Track,{source:string,binding:Binding}>()
  private readonly channels=new Map<string,number>()
  private readonly values=new Map<string,Entry>()
  private readonly playing=new Set<Node>()
  constructor(readonly game:SpatialGame){}
  // Godot shares a transform cache across clips on the same player. If a
  // position-only clip follows a full transform, the unused rotation/scale
  // channels return to identity. Channels never animated stay authored.
  configure(clips:Animation[]){
    this.paths.clear();this.channels.clear()
    for(const clip of clips)for(const track of clip.$tracks){
      if(!track.enabled||!track.keys.length||track.type<POSITION||track.type>SCALE)continue
      const {channel}=this.binding(track)
      this.channels.set(channel,(this.channels.get(channel)??0)|(1<<track.type))
    }
  }
  private binding(t:Track){
    const old=this.paths.get(t)
    if(old?.source===t.path)return old.binding
    const binding=parse(t)
    this.paths.set(t,{source:t.path,binding})
    return binding
  }
  clear(){
    this.paths.clear()
    for(const n of this.playing)if(n[alive])this.game.call(n,'stop')
    this.playing.clear()
    this.values.clear()
  }
  capture(root:Node,c:Cursor,duration:number){
    const values=new Map<Track,any>()
    let automatic=0
    for(const track of c.clip.$tracks){
      if(track.type!==VALUE||track.mode!==2||!track.enabled||!track.keys.length)continue
      const {path,props}=this.binding(track)
      let current:any=root.get_node_or_null(path)
      if(!current||!props.length)continue
      for(const prop of props)current=this.game.get(current,prop)
      values.set(track,current)
      const key=c.speed<0?track.keys[track.keys.length-1]:track.keys[0]
      automatic=Math.max(automatic,Math.abs(key.time-c.pos))
    }
    if(duration<0)duration=automatic
    if(values.size&&duration>0)c.capture={duration,elapsed:0,values}
  }
  read(root:Node,c:Cursor,step:Step,weight:number,events:boolean,immediate:boolean,continuous:boolean){
    const {game}=this
    const transforms=new Map<string,{target:Node,mask:number,bone?:number}>()
    // An imported rig can have hundreds of consecutive tracks targeting
    // one Skeleton3D. Reuse that lookup only within an uninterrupted sample.
    let lastPath:string|undefined,lastTarget:Node|null=null
    for(const t of c.clip.$tracks){
      if(!t.enabled||!t.keys.length)continue
      const {path,props,id,channel,bone}=this.binding(t)
      if(lastPath!==path){
        lastTarget=root.get_node_or_null(path)
        lastPath=path
      }
      const target=lastTarget
      if(!target)continue
      const discrete=t.type===VALUE&&t.mode===1&&!continuous
      if(discrete||t.type===METHOD||t.type===NESTED||t.type===AUDIO){
        lastPath=undefined
        if(events||discrete)visit(t,c,step,key=>{
          if(discrete){
            if(props.length)assign(game,target,props,0,key.value)
          }else if(t.type===METHOD){
            const method=key.value.get('method'),args=key.value.get('args')??[]
            const invoke=()=>{if(target[alive])game.call(target,method,...args)}
            if(immediate)invoke()
            else game.tree.defer(invoke)
          }else if(t.type===NESTED){
            if(key.value==='[stop]'){game.call(target,'stop');this.playing.delete(target)}
            else if(game.call(target,'has_animation',key.value)){
              game.call(target,'play',key.value);this.playing.add(target)
              if(step.seek)game.call(target,'seek',step.to-key.time,true)
            }
          }else{
            game.set(target,'stream',key.value.get('stream'))
            game.call(target,'play');this.playing.add(target)
          }
        })
        continue
      }
      if(!props.length||weight<=0)continue
      const index=bone?(target as Skeleton3D).find_bone?.(bone):undefined
      if(bone&&(index===undefined||index<0))continue
      if(t.type>=POSITION&&t.type<=SCALE){
        const mask=(transforms.get(channel)?.mask??this.channels.get(channel)??0)&~(1<<t.type)
        transforms.set(channel,{target,mask,bone:index})
      }
      let value=sample(t,step.to,c.clip.length,c.clip.loop_mode,step.back)
      if(index!==undefined&&t.type===POSITION)value=times(value,(target as Skeleton3D).motion_scale)
      if(c.capture?.values.has(t)&&c.capture.elapsed<c.capture.duration)
        value=interpolate(c.capture.values.get(t),value,c.capture.elapsed/c.capture.duration)
      this.add(id,target,props,value,weight,index)
    }
    for(const [path,{target,mask,bone}] of transforms)for(let i=POSITION;i<=SCALE;i++){
      if(!(mask&(1<<i)))continue
      const bind=bone===undefined?undefined:(target as Skeleton3D).get_bone_rest(bone)
      const value=bind?(i===POSITION?bind.origin:i===ROTATION?bind.basis.get_rotation_quaternion():bind.basis.get_scale()):rest[i]
      this.add(path+':'+properties[i],target,[properties[i]],value,weight,bone)
    }
  }
  private add(id:string,target:Node,props:string[],value:any,weight:number,bone?:number){
    const old=this.values.get(id)
    if(old){
      old.total+=weight
      old.value=interpolate(old.value,value,weight/old.total)
    }else this.values.set(id,{target,props,value,total:weight,bone})
  }
  apply(){
    for(const {target,props,value,bone} of this.values.values())if(target[alive]){
      if(bone===undefined)assign(this.game,target,props,0,value)
      else{
        const skeleton=target as Skeleton3D
        if(props[0]==='position')skeleton.set_bone_pose_position(bone,value)
        else if(props[0]==='quaternion')skeleton.set_bone_pose_rotation(bone,value)
        else skeleton.set_bone_pose_scale(bone,value)
      }
    }
    this.values.clear()
  }
}

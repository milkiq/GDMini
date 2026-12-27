import {Signal,alive} from '../object.js'
import {entered,leaving,internalActive,internalStep} from '../tree.js'
import {Quaternion,Vector3} from '../value.js'
import {array} from './containers.js'
import {accessors} from './accessors.js'
import {Basis,RID,Transform3D,one,normalized,lerp} from './math.js'
import {Node3D,Geometry3D} from './nodes.js'
import {DataObject,Mesh,type Surface} from './resources.js'
import type {World} from './contracts.js'

const identity=/* @__PURE__ */new Transform3D()
type Bind={name:string,bone:number,pose:Transform3D}
export class Skin extends DataObject {
  private $binds:Bind[]=[]
  $revision=0
  readonly changed=new Signal(this)
  private $mark(){this.$revision++;this.changed.emit()}
  set gdmini_binds(entries:[string,number,Transform3D][]){
    this.$binds=entries.map(([name,bone,pose])=>({name,bone,pose}))
    this.$mark()
  }
  duplicate(){
    const copy=new Skin(this.$world,this.$kind)
    copy.$binds=this.$binds.map(b=>({...b}))
    return copy
  }
  get_bind_count(){return this.$binds.length}
  set_bind_count(n:number){
    if(!Number.isInteger(n)||n<0)throw RangeError('Invalid Skin bind count')
    while(this.$binds.length<n)this.$binds.push({name:'',bone:-1,pose:identity})
    this.$binds.length=n;this.$mark()
  }
  clear_binds(){this.set_bind_count(0)}
  add_bind(bone:number,pose:Transform3D){this.$binds.push({name:'',bone,pose});this.$mark()}
  add_named_bind(name:string,pose:Transform3D){this.$binds.push({name,bone:-1,pose});this.$mark()}
  get_bind_pose(i:number){return this.$binds[i].pose}
  get_bind_bone(i:number){return this.$binds[i].bone}
  get_bind_name(i:number){return this.$binds[i].name}
  set_bind_pose(i:number,pose:Transform3D){this.$binds[i].pose=pose;this.$mark()}
  set_bind_bone(i:number,bone:number){this.$binds[i].bone=bone;this.$mark()}
  set_bind_name(i:number,name:string){this.$binds[i].name=name;this.$mark()}
}

class Bone {
  name=''
  parent=-1
  enabled=true
  rest=identity
  position=new Vector3()
  rotation=new Quaternion()
  scale=one
  skin_scale=one
  global=identity
  globalRest=identity
  override?:{pose:Transform3D,weight:number,persistent:boolean}
  readonly metadata=new Map<string,any>()
  set pose(t:Transform3D){
    this.position=t.origin;this.rotation=t.basis.get_rotation_quaternion();this.scale=t.basis.get_scale()
  }
  get pose(){
    return new Transform3D(Basis.fromQuaternion(this.rotation).compose(Basis.from_scale(this.scale)),this.position)
  }
}

export class Skeleton3D extends Node3D {
  readonly bone_list_changed=new Signal(this)
  readonly bone_enabled_changed=new Signal<[number]>(this)
  readonly pose_updated=new Signal(this)
  readonly rest_updated=new Signal(this)
  readonly skeleton_updated=new Signal(this)
  readonly show_rest_only_changed=new Signal(this)
  readonly $bones:Bone[]=[]
  private readonly $names=new Map<string,number>()
  private readonly $skins=new WeakMap<Skin,SkinReference>()
  private $version=1
  private $dirty=false
  private $restDirty=false
  private $pending=false
  private $showRest=false
  private $orderCache?:number[]
  private $automatic?:Skin
  $revision=0
  motion_scale=1
  get show_rest_only(){return this.$showRest}
  set show_rest_only(value:boolean){
    if(this.$showRest===value)return
    this.$showRest=value;this.$mark();this.show_rest_only_changed.emit()
  }
  set gdmini_bone([i,key,v]:[number,string,any]){
    while(this.$bones.length<=i){this.$bones.push(new Bone());this.$version++}
    const b=this.$bones[i]
    switch(key){
      case 'name':this.set_bone_name(i,v);break
      case 'parent':b.parent=v;this.$orderCache=undefined;break
      case 'rest':b.rest=v;break
      case 'rotation':b.rotation=v;break
      case 'position':b.position=v;break
      case 'scale':b.scale=v;break
      case 'skin_scale':b.skin_scale=v;break
      case 'enabled':b.enabled=v;break
      default:if(key.startsWith('metadata/'))b.metadata.set(key.slice(9),v)
    }
    this.$mark(true)
  }
  [entered](){this.$mark(true)}
  private $mark(rest=false){
    this.$revision++;this.$dirty=true
    if(rest){this.$restDirty=true;this.$automatic=undefined}
    if(!this.$pending&&this.is_inside_tree()){
      this.$pending=true
      this.$world.tree.defer(()=>{
        if(this[alive]&&this.$pending&&this.is_inside_tree())this.force_update_all_bone_transforms()
        else this.$pending=false
      })
    }
  }
  private $boneOrder(){
    if(this.$orderCache)return this.$orderCache
    const order:number[]=[],seen=new Uint8Array(this.$bones.length)
    const visit=(i:number)=>{
      if(seen[i]===2)return
      if(seen[i]===1||!this.$bones[i])throw Error('Invalid Skeleton3D hierarchy at bone '+i)
      seen[i]=1
      const parent=this.$bones[i].parent
      if(parent>=0)visit(parent)
      seen[i]=2;order.push(i)
    }
    for(let i=0;i<this.$bones.length;i++)visit(i)
    return this.$orderCache=order
  }
  private $update(){
    if(!this.$dirty)return
    for(const i of this.$boneOrder()){
      const b=this.$bones[i],parent=this.$bones[b.parent],local=this.show_rest_only||!b.enabled?b.rest:b.pose
      if(this.$restDirty)b.globalRest=parent?parent.globalRest.compose(b.rest):b.rest
      b.global=parent?parent.global.compose(local):local
      if(b.override){
        const {pose,weight}=b.override
        b.global=weight>=1?pose:new Transform3D(b.global.basis.slerp(pose.basis,weight),lerp(b.global.origin,pose.origin,weight))
      }
    }
    this.$dirty=false
  }
  force_update_all_bone_transforms(){
    this.$pending=false
    this.$update()
    if(this.$restDirty){this.$restDirty=false;this.rest_updated.emit()}
    this.pose_updated.emit();this.skeleton_updated.emit()
    for(const b of this.$bones)if(b.override&&!b.override.persistent)b.override=undefined
  }
  force_update_bone_child_transform(_i:number){this.force_update_all_bone_transforms()}
  advance(_delta:number){this.force_update_all_bone_transforms()}
  get_version(){return this.$version}
  find_bone(name:string){return this.$names.get(name)??-1}
  get_bone_count(){return this.$bones.length}
  add_bone(name:string){
    if(!name||/[:/]/.test(name)||this.$names.has(name))return -1
    const index=this.$bones.length,b=new Bone()
    b.name=name;this.$names.set(name,index);this.$bones.push(b)
    this.$orderCache=undefined;this.$version++;this.$mark(true);this.bone_list_changed.emit()
    return index
  }
  clear_bones(){
    this.$names.clear();this.$bones.length=0
    this.$orderCache=undefined;this.$version++;this.$mark(true);this.bone_list_changed.emit()
  }
  get_bone_name(i:number){return this.$bones[i].name}
  set_bone_name(i:number,name:string){
    const b=this.$bones[i]
    if(!name||/[:/]/.test(name)||this.$names.has(name))return
    this.$names.delete(b.name);this.$names.set(name,i);b.name=name
    this.$mark(true);this.bone_list_changed.emit()
  }
  get_concatenated_bone_names(){return this.$bones.map(b=>b.name).join(',')}
  get_bone_meta(i:number,key:string){return this.$bones[i].metadata.get(key)??null}
  has_bone_meta(i:number,key:string){return this.$bones[i].metadata.has(key)}
  get_bone_meta_list(i:number){return [...this.$bones[i].metadata.keys()]}
  set_bone_meta(i:number,key:string,value:any){
    const m=this.$bones[i].metadata
    if(value==null)m.delete(key)
    else m.set(key,value)
  }
  get_bone_parent(i:number){return this.$bones[i].parent}
  set_bone_parent(i:number,parent:number){
    if(parent< -1||parent>=this.$bones.length)throw RangeError('Invalid bone parent')
    for(let p=parent;p>=0;p=this.$bones[p].parent)if(p===i)throw Error('Cyclic bone parent')
    this.$bones[i].parent=parent
    this.$orderCache=undefined;this.$mark(true);this.bone_list_changed.emit()
  }
  unparent_bone_and_rest(i:number){
    const before=this.get_bone_global_rest(i)
    this.set_bone_parent(i,-1);this.set_bone_rest(i,before)
  }
  get_bone_children(i:number){
    const indices:number[]=[]
    this.$bones.forEach((b,j)=>{if(b.parent===i)indices.push(j)})
    return array('PackedInt32Array',indices)
  }
  get_parentless_bones(){return this.get_bone_children(-1)}
  is_bone_enabled(i:number){return this.$bones[i].enabled}
  set_bone_enabled(i:number,value:boolean){
    this.$bones[i].enabled=value;this.$mark();this.bone_enabled_changed.emit(i)
  }
  get_bone_rest(i:number){return this.$bones[i].rest}
  set_bone_rest(i:number,t:Transform3D){this.$bones[i].rest=t;this.$mark(true)}
  get_bone_global_rest(i:number){this.$update();return this.$bones[i].globalRest}
  localize_rests(){
    const poses=this.$bones.map(b=>b.rest)
    for(const b of this.$bones)if(b.parent>=0)b.rest=poses[b.parent].affine_inverse().compose(b.rest)
    this.$mark(true)
  }
  get_bone_pose(i:number){return this.$bones[i].pose}
  set_bone_pose(i:number,t:Transform3D){this.$bones[i].pose=t;this.$mark()}
  get_bone_pose_position(i:number){return this.$bones[i].position}
  get_bone_pose_rotation(i:number){return this.$bones[i].rotation}
  get_bone_pose_scale(i:number){return this.$bones[i].scale}
  get_bone_skin_scale(i:number){return this.$bones[i].skin_scale}
  set_bone_pose_position(i:number,v:Vector3){this.$bones[i].position=v;this.$mark()}
  set_bone_pose_rotation(i:number,q:Quaternion){this.$bones[i].rotation=q;this.$mark()}
  set_bone_pose_scale(i:number,v:Vector3){this.$bones[i].scale=v;this.$mark()}
  set_bone_skin_scale(i:number,v:Vector3){this.$bones[i].skin_scale=v;this.$mark()}
  reset_bone_pose(i:number){this.set_bone_pose(i,this.get_bone_rest(i))}
  reset_bone_poses(){for(const b of this.$bones)b.pose=b.rest;this.$mark()}
  get_bone_global_pose(i:number){this.$update();return this.$bones[i].global}
  set_bone_global_pose(i:number,t:Transform3D){
    const parent=this.$bones[i].parent
    this.set_bone_pose(i,parent<0?t:this.get_bone_global_pose(parent).affine_inverse().compose(t))
  }
  set_bone_global_pose_override(i:number,pose:Transform3D,weight:number,persistent=false){
    this.$bones[i].override=weight>0?{pose,weight,persistent}:undefined;this.$mark()
  }
  get_bone_global_pose_override(i:number){return this.$bones[i].override?.pose??identity}
  clear_bones_global_pose_override(){for(const b of this.$bones)b.override=undefined;this.$mark()}
  create_skin_from_rest_transforms(){
    const skin=new Skin(this.$world,'Skin')
    for(let i=0;i<this.get_bone_count();i++)skin.add_bind(i,this.get_bone_global_rest(i).affine_inverse())
    return skin
  }
  register_skin(skin:Skin){
    let reference=this.$skins.get(skin)
    if(!reference){
      reference=new SkinReference(this,skin)
      this.$skins.set(skin,reference)
    }
    return reference
  }
  $defaultSkin(){return this.$automatic??=this.create_skin_from_rest_transforms()}
}

// The same three affine rows feed the CPU bake API and the WebGL palette.
// Sharing a SkinReference lets all surfaces and instances reuse one upload.
export interface Palette {version:number,data:Float32Array}
class SkinReference extends DataObject {
  private readonly $palette:Palette={version:0,data:new Float32Array(0)}
  private $skeletonRevision=-1
  private $skinRevision=-1
  constructor(private readonly $skeleton:Skeleton3D,private readonly $skin:Skin){
    super($skeleton.$world,'SkinReference')
  }
  get_skeleton(){return new RID(this.get_instance_id())}
  get_skin(){return this.$skin}
  $resolve(){
    const s=this.$skeleton,skin=this.$skin,palette=this.$palette
    if(this.$skeletonRevision===s.$revision&&this.$skinRevision===skin.$revision)return palette
    const n=skin.get_bind_count()
    if(n*12!==palette.data.length)palette.data=new Float32Array(n*12)
    for(let i=0;i<n;i++){
      const name=skin.get_bind_name(i),idx=name?s.find_bone(name):skin.get_bind_bone(i)
      let t=identity
      if(idx>=0&&idx<s.get_bone_count()){
        const current=s.get_bone_global_pose(idx),scale=s.get_bone_skin_scale(idx)
        const basis=scale.equals(one)?current.basis:current.basis.compose(Basis.from_scale(scale))
        t=new Transform3D(basis,current.origin).compose(skin.get_bind_pose(i))
      }
      const {x,y,z}=t.basis,o=t.origin
      palette.data.set([x.x,y.x,z.x,o.x,x.y,y.y,z.y,o.y,x.z,y.z,z.z,o.z],i*12)
    }
    this.$skeletonRevision=s.$revision;this.$skinRevision=skin.$revision;palette.version++
    return palette
  }
}

export function influences(surface:Surface){
  if(!surface[10]?.length&&!surface[11]?.length)return 0
  const width=(surface[10]?.length??0)*3/surface[0].length
  if((width!==4&&width!==8)||surface[11]?.length!==surface[10]?.length)
    throw RangeError('Expected four or eight skin influences per vertex')
  return width
}
function bake(surface:Surface,palette:Palette){
  const result:Surface={...surface}
  delete result.material
  delete result.morph0;delete result.morph1;delete result.morph2
  const stride=influences(surface)
  if(!stride)return result
  const data=palette.data,bones=surface[10]!,weights=surface[11]!
  for(const slot of [0,1,2] as const){
    const src=surface[slot]
    if(!src)continue
    const out=src.slice(),width=slot===2?4:3
    const point=slot===0?1:0
    for(let i=0,j=0;i<out.length;i+=width,j+=stride){
      let x=0,y=0,z=0,sum=0
      for(let k=j;k<j+stride;k++){
        const w=weights[k],b=bones[k]*12
        if(w<=0||b<0||b>=data.length)continue
        x+=w*(data[b]*src[i]+data[b+1]*src[i+1]+data[b+2]*src[i+2]+data[b+3]*point)
        y+=w*(data[b+4]*src[i]+data[b+5]*src[i+1]+data[b+6]*src[i+2]+data[b+7]*point)
        z+=w*(data[b+8]*src[i]+data[b+9]*src[i+1]+data[b+10]*src[i+2]+data[b+11]*point)
        sum+=w
      }
      if(!sum)continue
      const v=point?new Vector3(x/sum,y/sum,z/sum):normalized(new Vector3(x,y,z))
      out[i]=v.x;out[i+1]=v.y;out[i+2]=v.z
    }
    result[slot]=out
  }
  delete result[10];delete result[11]
  return result
}

class RiggedMesh extends Geometry3D {
  skin:Skin|null=null
  skeleton='..'
  get_skin_reference():SkinReference|null{
    const s=this.skeleton==='..'?this.get_parent():this.skeleton?this.get_node_or_null(this.skeleton):null
    return s instanceof Skeleton3D?s.register_skin(this.skin??s.$defaultSkin()):null
  }
  $skinPalette(){return this.get_skin_reference()?.$resolve()}
  bake_mesh_from_current_skeleton_pose(existing?:Mesh){
    const palette=this.$skinPalette()
    if(!this.mesh||!palette||existing===this.mesh)return null
    const out=existing??new Mesh(this.$world,'ArrayMesh')
    out.loadSurfaces(this.mesh.get_surfaces().map((surface:Surface)=>bake(surface,palette)))
    return out
  }
}

class BoneAttachment3D extends Node3D {
  private $index=-1
  private $name=''
  private $external=false
  private $path=''
  private $skeleton:Skeleton3D|null=null
  private $writing=false
  override_pose=false
  get bone_idx(){return this.$index}
  set bone_idx(i:number){
    this.$index=i
    const s=this.get_skeleton()
    this.$name=s&&i>=0&&i<s.get_bone_count()?s.get_bone_name(i):''
    this.on_skeleton_update()
  }
  get bone_name(){return this.$name}
  set bone_name(name:string){this.$name=name;this.$index=-1;this.on_skeleton_update()}
  get use_external_skeleton(){return this.$external}
  set use_external_skeleton(value:boolean){this.$external=value;this.$bind()}
  get external_skeleton(){return this.$path}
  set external_skeleton(path:string){this.$path=path;this.$bind()}
  get_skeleton(){
    const s=this.$external?this.get_node_or_null(this.$path):this.get_parent()
    return s instanceof Skeleton3D?s:null
  }
  private readonly $callback=()=>this.on_skeleton_update()
  private $unbind(){
    this.$skeleton?.skeleton_updated.disconnect(this.$callback)
    this.$skeleton=null
  }
  private $bind(){
    this.$unbind()
    if(!this.is_inside_tree())return
    this.$skeleton=this.get_skeleton()
    this.$skeleton?.skeleton_updated.connect(this.$callback)
    this.on_skeleton_update()
  }
  [entered](){this.$bind()}
  [leaving](){this.$unbind()}
  [internalActive](physics:boolean){return !physics&&this.override_pose}
  [internalStep](){this.on_skeleton_update()}
  on_skeleton_update(){
    const s=this.$skeleton
    if(!s||this.$writing)return
    if(this.$name)this.$index=s.find_bone(this.$name)
    if(this.$index<0||this.$index>=s.get_bone_count())return
    this.$name=s.get_bone_name(this.$index)
    const bone=s.get_bone_global_pose(this.$index)
    this.$writing=true
    try{
      if(this.override_pose){
        const local=this.$external?s.global_transform.affine_inverse().compose(this.global_transform):this.transform
        // Quaternion decomposition and re-composition can differ by a few
        // ulps. Avoid queuing another skeleton update for a stationary bone.
        const near=(a:Vector3,b:Vector3)=>Math.abs(a.x-b.x)<1e-6&&Math.abs(a.y-b.y)<1e-6&&Math.abs(a.z-b.z)<1e-6
        const a=local.basis,b=bone.basis
        if(!near(local.origin,bone.origin)||!near(a.x,b.x)||!near(a.y,b.y)||!near(a.z,b.z))
          s.set_bone_global_pose(this.$index,local)
      }else if(this.$external)this.global_transform=s.global_transform.compose(bone)
      else this.transform=bone
    }finally{this.$writing=false}
  }
}

let ready=false
export function makeRig(world:World,type:string){
  if(!ready){
    ready=true
    accessors(Skeleton3D,'motion_scale show_rest_only:is_show_rest_only')
    accessors(RiggedMesh,'skin skeleton:get_skeleton_path:set_skeleton_path')
    accessors(BoneAttachment3D,'bone_idx bone_name override_pose use_external_skeleton external_skeleton')
  }
  switch(type){
    case 'Skin':return new Skin(world,type)
    case 'Skeleton3D':return new Skeleton3D(world,type)
    case 'BoneAttachment3D':return new BoneAttachment3D(world,type)
    case 'MeshInstance3D':return new RiggedMesh(world,type)
  }
}

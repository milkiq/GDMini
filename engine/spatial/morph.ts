import {Mesh,flat,unpack,type Surface} from './resources.js'
import type {Geometry3D} from './nodes.js'

const fields=['morph0','morph1','morph2'] as const
const slots=[0,1,2] as const

export class ShapeMesh extends Mesh {
  private $names:string[]=[]
  blend_shape_mode=1
  set gdmini_shapes(names:string[]){this.$names=names.slice()}
  get_blend_shape_count(){return this.$names.length}
  get_blend_shape_name(index:number){return this.$names[index]??''}
  set_blend_shape_name(index:number,name:string){this.$names[index]=name}
  get_blend_shape_mode(){return this.blend_shape_mode}
  set_blend_shape_mode(mode:number){this.blend_shape_mode=mode}
  add_blend_shape(name:string){
    if(this.surfaces.length)throw Error('Add blend shapes before mesh surfaces')
    const base=name
    for(let n=2;this.$names.includes(name);n++)name=base+' '+n
    this.$names.push(name)
  }
  clear_blend_shapes(){
    if(this.surfaces.length)throw Error('Remove mesh surfaces before clearing blend shapes')
    this.$names=[]
  }
  duplicate(deep=false){
    const out=super.duplicate(deep) as ShapeMesh
    out.$names=this.$names.slice()
    return out
  }
  add_surface_from_arrays(type:number,data:any[],targets:any[][]=[]){
    if(targets.length!==this.$names.length)throw RangeError('Missing blend shape arrays')
    const channels:Partial<Surface>={}
    for(const target of targets){
      for(const k of slots){
        const raw=target[k]??[]
        if(raw.length!==(data[k]?.length??0))throw RangeError('Blend shape channel length mismatch')
        if(!raw.length)continue
        const values=k===2?raw:flat(raw,'xyz')!,out=channels[fields[k]]??=[]
        for(const x of values)out.push(x)
      }
    }
    super.add_surface_from_arrays(type,data)
    Object.assign(this.surfaces[this.surfaces.length-1],channels)
  }
  surface_get_blend_shape_arrays(i:number){
    const surface=this.surfaces[i]
    return this.$names.map((_,j)=>{
      const shape:Surface={0:[]}
      for(const k of slots){
        const source=surface[fields[k]],width=surface[k]?.length
        if(source&&width)shape[k]=source.slice(width*j,width*(j+1))
      }
      return unpack(shape)
    })
  }
}

function mix(target:Surface,source:Surface,active:[number,number][],relative:boolean){
  for(const k of slots){
    const base=source[k],poses=source[fields[k]]
    if(!base||!poses)continue
    const out=target[k]===base?target[k]=base.slice():target[k]!
    for(let j=0;j<base.length;j++)out[j]=base[j]
    for(const [i,w] of active){
      const start=i*base.length
      if(start+base.length>poses.length)throw RangeError('Invalid blend shape '+i)
      for(let j=0;j<base.length;j++)out[j]+=w*(relative?poses[start+j]:poses[start+j]-base[j])
    }
    if(k!==0){
      const stride=k===2?4:3
      for(let i=0;i<out.length;i+=stride){
        const length=Math.hypot(out[i],out[i+1],out[i+2])||1
        out[i]/=length;out[i+1]/=length;out[i+2]/=length
        if(k===2)out[i+3]=out[i+3]<0?-1:1
      }
    }
  }
}

// Per-instance weights and vertex streams. Shared ArrayMesh data remains
// immutable and the GPU reuses its vertex arrays when the weights change.
class ShapeMix {
  private mesh:ShapeMesh|null=null
  private weights:number[]=[]
  private version=0
  private mode=-1
  private cache=new WeakMap<Surface,Surface>()
  constructor(private readonly owner:Geometry3D){}
  count(){
    const mesh=this.owner.mesh instanceof ShapeMesh?this.owner.mesh:null
    if(this.mesh!==mesh){
      this.mesh=mesh;this.weights=[];this.cache=new WeakMap()
      this.version++
    }
    return mesh?.get_blend_shape_count()??0
  }
  find(name:string){
    const n=this.count()
    for(let i=0;i<n;i++)if(this.mesh!.get_blend_shape_name(i)===name)return i
    return -1
  }
  get(i:number){return i>=0&&i<this.count()?this.weights[i]??0:0}
  set(i:number,value:number){
    if(i<0||i>=this.count()||this.weights[i]===value)return
    this.weights[i]=value
    this.version++
  }
  surfaces():Surface[]{
    const count=this.count(),mesh=this.mesh
    if(!mesh||!count)return this.owner.mesh?.get_surfaces()??[]
    const original=mesh.get_surfaces(),active:[number,number][]=[]
    for(let i=0;i<count;i++)if(this.weights[i])active.push([i,this.weights[i]])
    if(!active.length)return original
    if(this.mode!==mesh.blend_shape_mode){this.mode=mesh.blend_shape_mode;this.version++}
    return original.map(surface=>{
      let target=this.cache.get(surface)
      if(!target){
        target={...surface};this.cache.set(surface,target)
      }
      if(target.streamVersion!==this.version){
        mix(target,surface,active,this.mode===1)
        target.streamVersion=this.version
      }
      return target
    })
  }
  bake(existing?:Mesh){
    if(!this.owner.mesh||existing===this.owner.mesh)return null
    const out=existing??new ShapeMesh(this.owner.$world,'ArrayMesh')
    out.loadSurfaces(this.surfaces().map(s=>{
      const result:Surface={...s}
      delete result.material
      delete result.streamVersion
      for(const k of slots){
        delete result[fields[k]]
        if(s[k])result[k]=s[k]!.slice()
      }
      return result
    }))
    return out
  }
}

export function morphInstance(node:Geometry3D){
  const mix=new ShapeMix(node)
  node.$morph=mix
  node.get_blend_shape_count=()=>mix.count()
  node.find_blend_shape_by_name=(name:string)=>mix.find(name)
  node.get_blend_shape_value=(i:number)=>mix.get(i)
  node.set_blend_shape_value=(i:number,value:number)=>mix.set(i,value)
  node.bake_mesh_from_current_blend_shape_mix=(existing?:Mesh)=>mix.bake(existing)
  return node
}

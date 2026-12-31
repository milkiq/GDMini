import {Vector3,Color} from '../value.js'
import {Transform2D} from '../affine.js'
import {AABB,Basis,Transform3D,times} from './math.js'
import {array} from './containers.js'
import {DataObject,white,type Mesh} from './resources.js'
import {accessors} from './accessors.js'
declare const GDMINI_SPATIAL_INSTANCING:boolean

const blockSize=32
export class MultiMesh extends DataObject {
  transform_format=0
  visible_instance_count=-1
  use_colors=false
  use_custom_data=false
  custom_aabb=new AABB()
  mesh:Mesh|null=null
  $poses:(Transform2D|Transform3D)[]=[]
  $colors:Color[]=[]
  $custom:Color[]=[]
  $version=0
  private $blocks=new Float64Array(0)
  $changed(i?:number){
    const version=++this.$version
    if(i===undefined)this.$blocks.fill(version)
    else this.$blocks[Math.floor(i/blockSize)]=version
  }
  // Each device knows which prefix it has uploaded at its own revision.
  // Newly visible instances need uploading even if their block hasn't changed.
  $changes(version:number,uploaded:number,count:number,send:(start:number,end:number)=>void){
    let start=-1
    for(let i=0;i<count;i+=blockSize){
      const end=Math.min(i+blockSize,count)
      if(this.$blocks[i/blockSize]>version||end>uploaded){
        if(start<0)start=i
      }else if(start>=0){
        send(start,i)
        start=-1
      }
    }
    if(start>=0)send(start,count)
  }
  get instance_count(){return this.$poses.length}
  set instance_count(n:number){
    if(!Number.isSafeInteger(n)||n<0)throw RangeError('Invalid MultiMesh instance count')
    if(n===this.instance_count)return
    this.$poses=Array(n).fill(this.transform_format?new Transform3D():new Transform2D())
    this.$colors=Array(n).fill(white)
    this.$custom=Array(n).fill(new Color(0,0,0,0))
    this.$blocks=new Float64Array(Math.ceil(n/blockSize))
    this.$changed()
  }
  private checkInstance(i:number){
    if(!Number.isInteger(i)||i<0||i>=this.instance_count)throw RangeError('MultiMesh instance index '+i)
    return i
  }
  get_instance_transform(i:number){return this.$poses[this.checkInstance(i)]}
  get_instance_transform_2d(i:number){return this.$poses[this.checkInstance(i)]}
  get_instance_color(i:number){return this.$colors[this.checkInstance(i)]}
  get_instance_custom_data(i:number){return this.$custom[this.checkInstance(i)]}
  set_instance_transform(i:number,t:Transform3D){this.$poses[this.checkInstance(i)]=t;this.$changed(i)}
  set_instance_transform_2d(i:number,t:Transform2D){this.$poses[this.checkInstance(i)]=t;this.$changed(i)}
  set_instance_color(i:number,c:Color){this.$colors[this.checkInstance(i)]=c;this.$changed(i)}
  set_instance_custom_data(i:number,c:Color){this.$custom[this.checkInstance(i)]=c;this.$changed(i)}
  // MultiMesh.buffer stores row vectors with the translation in the last
  // lane. WebGL matrices and Godot's Basis fields use columns instead.
  get buffer(){
    const data:number[]=[]
    const color=(c:Color)=>data.push(c.r,c.g,c.b,c.a)
    for(let i=0;i<this.instance_count;i++){
      const t=this.$poses[i]
      if(t instanceof Transform2D){
        const [a,b,c,d,x,y]=t.affine
        data.push(a,c,0,x,b,d,0,y)
      }else{
        const {x,y,z}=t.basis,o=t.origin
        data.push(x.x,y.x,z.x,o.x,x.y,y.y,z.y,o.y,x.z,y.z,z.z,o.z)
      }
      if(this.use_colors)color(this.$colors[i])
      if(this.use_custom_data)color(this.$custom[i])
    }
    return array('PackedFloat32Array',data)
  }
  set buffer(data:number[]){
    const width=(this.transform_format?12:8)+(this.use_colors?4:0)+(this.use_custom_data?4:0)
    if(data.length!==width*this.instance_count)throw RangeError('Invalid MultiMesh buffer length')
    for(let i=0;i<this.instance_count;i++){
      let k=i*width
      const column=(i:number)=>new Vector3(data[k+i],data[k+i+4],data[k+i+8])
      const rgba=()=>new Color(data[k++],data[k++],data[k++],data[k++])
      this.$poses[i]=this.transform_format?
        new Transform3D(new Basis(column(0),column(1),column(2)),column(3)):
        Transform2D.fromAffine([data[k],data[k+4],data[k+1],data[k+5],data[k+3],data[k+7]])
      k+=this.transform_format?12:8
      if(this.use_colors)this.$colors[i]=rgba()
      if(this.use_custom_data)this.$custom[i]=rgba()
    }
    this.$changed()
  }
  duplicate(deep=false){
    const copy=super.duplicate(deep) as MultiMesh
    copy.instance_count=this.instance_count
    copy.buffer=this.buffer
    return copy
  }
  get_aabb(){
    if(!this.custom_aabb.equals(new AABB()))return this.custom_aabb
    if(!this.mesh||!this.instance_count)return new AABB()
    const a=this.mesh.get_aabb(),mid=a.get_center(),h=times(a.size,.5)
    let x=Infinity,y=Infinity,z=Infinity,ex=-Infinity,ey=-Infinity,ez=-Infinity
    const count=this.visible_instance_count<0?this.instance_count:Math.min(this.instance_count,this.visible_instance_count)
    for(let i=0;i<count;i++){
      const pose=this.$poses[i]
      if(!(pose instanceof Transform3D))continue
      // Absolute basis rows transform half-extents without materializing
      // the eight corners for every instance in a particle system.
      const c=pose.transform(mid),b=pose.basis
      const dx=Math.abs(b.x.x)*h.x+Math.abs(b.y.x)*h.y+Math.abs(b.z.x)*h.z
      const dy=Math.abs(b.x.y)*h.x+Math.abs(b.y.y)*h.y+Math.abs(b.z.y)*h.z
      const dz=Math.abs(b.x.z)*h.x+Math.abs(b.y.z)*h.y+Math.abs(b.z.z)*h.z
      x=Math.min(x,c.x-dx);y=Math.min(y,c.y-dy);z=Math.min(z,c.z-dz)
      ex=Math.max(ex,c.x+dx);ey=Math.max(ey,c.y+dy);ez=Math.max(ez,c.z+dz)
    }
    return x===Infinity?new AABB():new AABB(new Vector3(x,y,z),new Vector3(ex-x,ey-y,ez-z))
  }
}
if(typeof GDMINI_SPATIAL_INSTANCING==='undefined'||GDMINI_SPATIAL_INSTANCING)
  accessors(MultiMesh,`transform_format use_colors:is_using_colors use_custom_data:is_using_custom_data
  custom_aabb instance_count visible_instance_count mesh buffer`)

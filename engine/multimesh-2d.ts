import {compose32,Transform2D} from './affine.js'
import {fromHalf,toHalf} from './bytes.js'
import {MeshCanvasItem,type Mesh} from './mesh-2d.js'
import type {Affine,DrawCommand,Texture} from './ports.js'
import {Resource} from './resource.js'
import {AABB} from './space-math.js'
import {Color,Vector3,markPacked} from './value.js'

type InstanceData={count:number;visible:number;colors:boolean;custom:boolean;buffer:number[]}
const limit=1048576

// The public buffer is float32, with two padded rows for each Transform2D.
// The Compatibility renderer stores color and custom components as halfs.
export class MultiMesh extends Resource {
  #colors=false
  #custom=false
  #visible=-1
  #buffer=new Float32Array(0)
  #scratch=new DataView(new ArrayBuffer(4))
  mesh:Mesh|null
  constructor(path='',data?:InstanceData,mesh:Mesh|null=null){
    super(path)
    this.mesh=mesh
    if(data){
      this.#colors=data.colors;this.#custom=data.custom
      this.instance_count=data.count
      this.visible_instance_count=data.visible
      if(data.buffer.length)this.buffer=data.buffer
    }
  }
  override get_class(){return 'MultiMesh'}
  get #stride(){return 8+(this.#colors?4:0)+(this.#custom?4:0)}
  get #drawCount(){return this.#visible<0?this.instance_count:Math.min(this.instance_count,this.#visible)}
  #index(i:number){
    if(!Number.isInteger(i)||i<0||i>=this.instance_count)throw RangeError('MultiMesh instance index')
    return this.#stride*i
  }
  get use_colors(){return this.#colors}
  set use_colors(v:boolean){if(!this.instance_count)this.#colors=v}
  get use_custom_data(){return this.#custom}
  set use_custom_data(v:boolean){if(!this.instance_count)this.#custom=v}
  get transform_format(){return 0}
  set transform_format(v:number){
    if(!this.instance_count&&v!==0)throw RangeError('MESH2D_INSTANCES: expected TRANSFORM_2D')
  }
  get instance_count(){return this.#buffer.length/this.#stride}
  set instance_count(n:number){
    if(n===this.instance_count)return
    if(!Number.isInteger(n)||n<0||n>limit)throw RangeError('MESH2D_INSTANCES: invalid instance count')
    this.#buffer=new Float32Array(n*this.#stride)
  }
  get visible_instance_count(){return this.#visible}
  set visible_instance_count(n:number){
    if(Number.isInteger(n)&&n>=-1&&n<=this.instance_count)this.#visible=n
  }
  get buffer(){return markPacked(Array.from(this.#buffer),32)}
  set buffer(values:number[]){
    if(!this.instance_count)return
    if(values.length!==this.#buffer.length||!values.every(Number.isFinite))
      throw RangeError('MESH2D_BUFFER: expected a finite stream matching the instance count and format')
    const stride=this.#stride,b=this.#buffer
    for(let i=0;i<values.length;i++)b[i]=i%stride<8?values[i]:fromHalf(toHalf(values[i],this.#scratch))
  }
  get_buffer(){return this.buffer}
  set_buffer(v:number[]){this.buffer=v}
  get_mesh(){return this.mesh}
  set_mesh(v:Mesh|null){this.mesh=v}
  get_instance_count(){return this.instance_count}
  set_instance_count(n:number){this.instance_count=n}
  get_visible_instance_count(){return this.visible_instance_count}
  set_visible_instance_count(n:number){this.visible_instance_count=n}
  is_using_colors(){return this.use_colors}
  set_use_colors(v:boolean){this.use_colors=v}
  is_using_custom_data(){return this.use_custom_data}
  set_use_custom_data(v:boolean){this.use_custom_data=v}
  get_transform_format(){return this.transform_format}
  set_transform_format(v:number){this.transform_format=v}
  #pose(p:number):Affine{
    const b=this.#buffer
    return [b[p],b[p+4],b[p+1],b[p+5],b[p+3],b[p+7]]
  }
  get_instance_transform_2d(i:number){return Transform2D.fromAffine(this.#pose(this.#index(i)))}
  set_instance_transform_2d(i:number,pose:Transform2D){
    const {x,y,origin}=pose
    this.#buffer.set([x.x,y.x,0,origin.x,x.y,y.y,0,origin.y],this.#index(i))
  }
  #color(p:number){
    const b=this.#buffer
    return new Color(b[p],b[p+1],b[p+2],b[p+3])
  }
  #write(p:number,v:Color){
    for(const x of [v.r,v.g,v.b,v.a])this.#buffer[p++]=fromHalf(toHalf(x,this.#scratch))
  }
  get_instance_color(i:number){return this.#colors?this.#color(this.#index(i)+8):new Color()}
  set_instance_color(i:number,v:Color){if(this.#colors)this.#write(this.#index(i)+8,v)}
  get_instance_custom_data(i:number){return this.#custom?this.#color(this.#index(i)+this.#stride-4):new Color()}
  set_instance_custom_data(i:number,v:Color){if(this.#custom)this.#write(this.#index(i)+this.#stride-4,v)}
  get_aabb(){
    const n=this.#drawCount,box=this.mesh?.get_aabb()
    if(!box||!n)return new AABB()
    const {position:lo,end:hi}=box
    let l=Infinity,t=Infinity,r=-Infinity,d=-Infinity
    for(let i=0;i<n;i++){
      const [a,b,c,k,x,y]=this.#pose(i*this.#stride)
      l=Math.min(l,x+Math.min(a*lo.x,a*hi.x)+Math.min(c*lo.y,c*hi.y))
      t=Math.min(t,y+Math.min(b*lo.x,b*hi.x)+Math.min(k*lo.y,k*hi.y))
      r=Math.max(r,x+Math.max(a*lo.x,a*hi.x)+Math.max(c*lo.y,c*hi.y))
      d=Math.max(d,y+Math.max(b*lo.x,b*hi.x)+Math.max(k*lo.y,k*hi.y))
    }
    return new AABB(new Vector3(l,t,lo.z),new Vector3(r-l,d-t,Math.max(hi.z-lo.z,.00001)))
  }
  draw(transform:Affine,out:DrawCommand[],texture:Texture|null){
    if(!this.mesh)return
    const count=this.#drawCount,white=new Color(1,1,1),stride=this.#stride
    for(let i=0;i<count;i++){
      const p=i*stride,pose=this.#pose(p)
      if(!pose[0]&&!pose[1]&&!pose[2]&&!pose[3])continue
      this.mesh.draw(compose32(transform,pose),out,texture,this.#colors?this.#color(p+8):white)
    }
  }
  override duplicate(deep=false){
    return new MultiMesh('',{count:this.instance_count,visible:this.#visible,colors:this.#colors,
      custom:this.#custom,buffer:this.buffer},deep&&this.mesh?this.mesh.duplicate(true) as Mesh:this.mesh)
  }
}

export class MultiMeshInstance2D extends MeshCanvasItem {
  multimesh:MultiMesh|null=null
  set_multimesh(v:MultiMesh|null){this.multimesh=v}
  get_multimesh(){return this.multimesh}
  override drawCommands(transform:Affine,out:DrawCommand[]){this.multimesh?.draw(transform,out,this.texture)}
}

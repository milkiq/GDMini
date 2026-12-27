import {Vector2,Vector3,Color} from '../value.js'
import {Plane,plus,minus,cross,normalized,times,dot} from './math.js'
import {array} from './containers.js'
import {DataObject,Mesh,flat,meshBounds,white,type Material} from './resources.js'

export class SurfaceTool extends DataObject {
  private $data:any[][]=[]
  private $primitive=3
  private $uv=new Vector2()
  private $uv2=new Vector2()
  private $normal=new Vector3(0,0,1)
  private $color=white
  private $tangent?:Plane
  private $material:Material|null=null
  private $groups:number[]=[]
  private $group=0
  private $bones:number[]=[]
  private $weights:number[]=[]
  private $influences=4
  clear(){
    this.$data=Array.from({length:13},()=>[])
    this.$normal=new Vector3(0,0,1);this.$color=white;this.$tangent=undefined
    this.$uv=new Vector2();this.$uv2=new Vector2()
    this.$material=null;this.$group=0;this.$groups=[]
    this.$bones=[];this.$weights=[]
  }
  begin(primitive:number){
    if(!Number.isInteger(primitive)||primitive<0||primitive>4)throw TypeError('Invalid surface primitive')
    this.clear()
    this.$primitive=primitive
  }
  get_primitive_type(){return this.$primitive}
  set_material(m:Material|null){this.$material=m}
  add_index(i:number){this.$data[12].push(i)}
  set_uv(v:Vector2){this.$uv=v}
  set_uv2(v:Vector2){this.$uv2=v}
  set_normal(v:Vector3){this.$normal=v}
  set_tangent(v:Plane){this.$tangent=v}
  set_smooth_group(group:number){this.$group=group>>>0}
  set_color(v:Color){this.$color=v}
  set_skin_weight_count(n:number){
    if(n!==0&&n!==1)throw RangeError('Invalid skin weight count')
    this.$influences=n?8:4
  }
  get_skin_weight_count(){return this.$influences===8?1:0}
  set_bones(bones:number[]){this.$bones=bones.slice()}
  set_weights(weights:number[]){this.$weights=weights.slice()}
  add_vertex(v:Vector3){
    const d=this.$data
    if(this.$bones.length||this.$weights.length){
      if(this.$bones.length!==this.$influences||this.$weights.length!==this.$influences)
        throw RangeError('Expected '+this.$influences+' bone indices and weights')
      d[10].push(...this.$bones);d[11].push(...this.$weights)
    }
    if(this.$tangent){
      const {normal:n,d:sign}=this.$tangent
      d[2].push(n.x,n.y,n.z,sign)
    }
    d[0].push(v);d[1].push(this.$normal);d[3].push(this.$color);d[4].push(this.$uv);d[5].push(this.$uv2)
    this.$groups.push(this.$group)
  }
  add_triangle_fan(vertices:Vector3[],uv:Vector2[]=[],colors:Color[]=[],uv2:Vector2[]=[],normal:Vector3[]=[],tangent:Plane[]=[]){
    if(this.$primitive!==3)throw TypeError('A triangle fan requires a triangle surface')
    for(let j=2;j<vertices.length;j++)for(const i of [0,j-1,j]){
      if(uv[i])this.set_uv(uv[i])
      if(colors[i])this.set_color(colors[i])
      if(uv2[i])this.set_uv2(uv2[i])
      if(normal[i])this.set_normal(normal[i])
      if(tangent[i])this.set_tangent(tangent[i])
      this.add_vertex(vertices[i])
    }
  }
  create_from_arrays(data:any[],type=3){
    this.begin(type)
    this.$influences=data[10]?.length/data[0].length===8?8:4
    for(let i=0;i<data[0].length;i++){
      if(data[10]?.length){
        const j=i*this.$influences
        this.$bones=data[10].slice(j,j+this.$influences)
        this.$weights=data[11].slice(j,j+this.$influences)
      }
      this.$normal=data[1]?.[i]??this.$normal
      if(data[2]?.length){
        const t=data[2],k=i*4
        this.$tangent=new Plane(new Vector3(t[k],t[k+1],t[k+2]),t[k+3])
      }
      this.$color=data[3]?.[i]??this.$color
      this.$uv=data[4]?.[i]??this.$uv
      this.$uv2=data[5]?.[i]??this.$uv2
      this.add_vertex(data[0][i])
    }
    this.$data[12]=data[12]?.slice()??[]
  }
  create_from(mesh:Mesh,surface:number){
    this.create_from_arrays(mesh.surface_get_arrays(surface),mesh.surface_get_primitive_type(surface))
    this.$material=mesh.surface_get_material(surface)
  }
  get_aabb(){return meshBounds([{0:flat(this.$data[0],'xyz')??[]}])}
  private reorder(order:number[]){
    const d=this.$data
    if(order.some(i=>!Number.isInteger(i)||i<0||i>=d[0].length))throw RangeError('Surface index out of range')
    for(const k of [0,1,3,4,5])d[k]=order.map(i=>d[k][i])
    for(const slot of [2,10,11])if(d[slot].length){
      const stride=slot===2?4:this.$influences,values:number[]=[]
      for(const i of order)for(let j=0;j<stride;j++)values.push(d[slot][i*stride+j])
      d[slot]=values
    }
    this.$groups=order.map(i=>this.$groups[i])
  }
  index(){
    const d=this.$data
    if(d[12].length)return
    const seen=new Map<string,number>(),order:number[]=[]
    for(let i=0;i<d[0].length;i++){
      const a=i*this.$influences,b=a+this.$influences
      const key=JSON.stringify([d[0][i],d[1][i],d[2].slice(4*i,4*i+4),d[3][i],d[4][i],d[5][i],
        d[10].slice(a,b),d[11].slice(a,b),this.$groups[i]])
      if(!seen.has(key)){seen.set(key,order.length);order.push(i)}
      d[12].push(seen.get(key))
    }
    this.reorder(order)
  }
  deindex(){
    if(!this.$data[12].length)return
    this.reorder(this.$data[12]);this.$data[12]=[]
  }
  generate_normals(flip=false){
    if(this.$primitive!==3)throw TypeError('Normals require triangles')
    const indexed=this.$data[12].length!==0
    this.deindex()
    const [p,n]=this.$data
    if(p.length%3)throw TypeError('Incomplete triangle')
    const keys=p.map((v,i)=>this.$groups[i]===0xffffffff?'':this.$groups[i]+':'+[v.x,v.y,v.z].join())
    const sum=new Map<string,Vector3>()
    for(let i=0;i<p.length;i+=3){
      const a=minus(p[i+2],p[i]),b=minus(p[i+1],p[i])
      const normal=normalized(flip?cross(b,a):cross(a,b))
      for(let j=i;j<i+3;j++){
        const key=keys[j]
        if(key)sum.set(key,plus(sum.get(key)??new Vector3(),normal))
        else n[j]=normal
      }
    }
    for(let i=0;i<p.length;i++)if(keys[i])n[i]=normalized(sum.get(keys[i])!)
    if(indexed)this.index()
  }
  generate_tangents(){
    if(this.$primitive!==3)throw TypeError('Tangents require triangles')
    const d=this.$data,[p,n]=d,uv=d[4],ix=d[12].length?d[12]:p.map((_,i)=>i)
    if(ix.length%3)throw TypeError('Incomplete triangle')
    const t:Vector3[]=p.map(()=>new Vector3()),b=t.slice()
    for(let i=0;i<ix.length;i+=3){
      const a=ix[i],j=ix[i+1],k=ix[i+2]
      const edge=minus(p[j],p[a]),other=minus(p[k],p[a])
      const u=uv[j].minus(uv[a]),v=uv[k].minus(uv[a]),det=u.x*v.y-u.y*v.x
      if(!det)continue
      const tangent=times(minus(times(edge,v.y),times(other,u.y)),1/det)
      const binormal=times(minus(times(other,u.x),times(edge,v.x)),1/det)
      for(const index of [a,j,k]){
        t[index]=plus(t[index],tangent)
        b[index]=plus(b[index],binormal)
      }
    }
    d[2]=[]
    for(let i=0;i<p.length;i++){
      const a=normalized(minus(t[i],times(n[i],dot(n[i],t[i]))))
      d[2].push(a.x,a.y,a.z,dot(cross(n[i],a),b[i])>0?-1:1)
    }
  }
  commit_to_arrays(){
    const types=['PackedVector3Array','PackedVector3Array','PackedFloat32Array','PackedColorArray',
      'PackedVector2Array','PackedVector2Array']
    types[11]='PackedFloat32Array'
    return this.$data.map((values,i)=>values.length?array(types[i]??'PackedInt32Array',values.slice()):null)
  }
  commit(target?:Mesh){
    const mesh=target??new Mesh(this.$world,'ArrayMesh')
    if(!this.$data[0]?.length)return mesh
    const data=this.commit_to_arrays()
    if(this.$primitive===4){
      const order=this.$data[12].length?this.$data[12]:this.$data[0].map((_,i)=>i)
      const indices:number[]=[]
      for(let i=2;i<order.length;i++)indices.push(order[i-2+(i&1)],order[i-1-(i&1)],order[i])
      data[12]=indices
    }
    mesh.add_surface_from_arrays(this.$primitive===4?3:this.$primitive,data)
    if(this.$material)mesh.surface_set_material(mesh.get_surface_count()-1,this.$material)
    return mesh
  }
}

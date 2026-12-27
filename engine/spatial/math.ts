import {Vector2, Vector3} from '../value.js'
import {Transform3D,minus,normalized} from '../space-math.js'
export {Basis,Transform3D,Plane,AABB,right,up,back,one,plus,minus,times,dot,cross,length,normalized,
  lerp,qdot,qmul,qinverse,qnormalized,qslerp} from '../space-math.js'

export const rad = Math.PI / 180

export class RID {
  constructor(private readonly id=0){}
  get_id(){return this.id}
  is_valid(){return this.id!==0}
  equals(other:RID){return this.id===other.id}
}

export function multiply4(a:Float32Array,b:Float32Array){
  const m=new Float32Array(16)
  for(let i=0;i<16;i++){
    const row=i%4,col=i-row
    m[i]=a[row]*b[col]+a[row+4]*b[col+1]+a[row+8]*b[col+2]+a[row+12]*b[col+3]
  }
  return m
}

// Use one frustum for drawing, unprojection and picking. Godot looks down -Z.
export class CameraProjection {
  readonly half:Vector2
  readonly shift:Vector2
  constructor(readonly eye:Transform3D,readonly viewport:Vector2,readonly ortho:boolean,
              keepWidth:boolean,extent:number,readonly near:number,readonly far:number,offset?:Vector2){
    const k=offset?extent/(2*near):ortho?extent/2:Math.tan(extent*rad/2)
    // Serialized SubViewport sizes are Vector2i. Their integer scaling
    // would collapse perspective half extents below one to zero.
    const scale=k/(keepWidth&&!offset?viewport.x:viewport.y)
    this.half=new Vector2(viewport.x*scale,viewport.y*scale)
    this.shift=offset?offset.times(1/near):new Vector2()
  }
  matrix(){
    const {near:n,far:f,half:h,ortho:o}=this
    return new Float32Array([1/h.x,0,0,0,0,1/h.y,0,0,
      this.shift.x/h.x,this.shift.y/h.y,(o?2:f+n)/(n-f),o?0:-1,0,0,(o?f+n:2*n*f)/(n-f),o?1:0])
  }
  unproject(world:Vector3){
    const p=this.eye.basis.inverseTransform(minus(world,this.eye.origin)),d=this.ortho?1:-p.z
    return new Vector2((1+(p.x/d-this.shift.x)/this.half.x)*this.viewport.x/2,
      (1-(p.y/d-this.shift.y)/this.half.y)*this.viewport.y/2)
  }
  local(screen:Vector2,depth:number){
    const k=this.ortho?1:depth
    return new Vector3((2*screen.x/this.viewport.x-1)*this.half.x*k,
      (1-2*screen.y/this.viewport.y)*this.half.y*k,-depth)
  }
  project(screen:Vector2,depth:number){
    // Godot's project_position uses the top-right extent of the slice,
    // while project_local_ray_normal uses the symmetric half extent.
    const point=this.local(screen,depth)
    if(!this.shift.x&&!this.shift.y)return this.eye.transform(point)
    return this.eye.transform(new Vector3(point.x*(1+this.shift.x/this.half.x),
      point.y*(1+this.shift.y/this.half.y),point.z))
  }
  origin(screen:Vector2){return this.ortho?this.project(screen,this.near):this.eye.origin}
  direction(screen:Vector2){
    return normalized(this.eye.basis.transform(this.ortho?new Vector3(0,0,-1):this.local(screen,1)))
  }
}

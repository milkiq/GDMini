import {leaving} from '../tree.js'
import {RID,type Transform3D} from './math.js'
import {BakedCSG} from './csg.js'
import {ConcaveShape,triangleSolid} from './physics-concave.js'
import {zero} from './physics-geometry.js'
import type {Placed} from './physics-objects.js'
import type {Mesh} from './resources.js'

export class CollisionCSG extends BakedCSG {
  readonly $area=false
  $queryPose?:Transform3D
  $rid=new RID()
  private $cache?:{mesh:Mesh,pose:Transform3D,shapes:Placed[]}
  protected override $syncCollision(){
    const active=this.use_collision&&this.is_root_shape()&&this.is_inside_tree()
    if(active===this.$rid.is_valid())return
    if(active){
      this.$rid=new RID(this.get_instance_id())
      this.$world.physics!.add(this)
    }else this.$remove()
  }
  private $remove(){
    if(!this.$rid.is_valid())return
    this.$world.physics!.remove(this)
    this.$rid=new RID();this.$cache=undefined
  }
  override [leaving](){this.$remove();super[leaving]()}
  $angularVelocity(){return zero}
  $velocityAt(){return zero}
  $placed(pose=this.$queryPose??this.global_transform):Placed[]{
    const mesh=this.$bakedCsg,old=this.$cache
    if(!this.$rid.is_valid()||!mesh)return []
    if(old&&old.mesh===mesh&&old.pose.equals(pose))return old.shapes
    const solid=triangleSolid(mesh.get_faces(),pose)
    const shapes=solid?[{body:this,rid:this.$rid,owner:null,index:0,solid}]:[]
    this.$cache={mesh,pose,shapes}
    return shapes
  }
  bake_collision_shape(){
    if(!this.is_root_shape())return null
    const shape=new ConcaveShape(this.$world,'ConcavePolygonShape3D')
    const mesh=this.$rid.is_valid()?this.$bakedCsg:this.$csg?.collisionMesh()??this.$bakedCsg
    if(mesh)shape.set_faces(mesh.get_faces())
    return shape
  }
}

import {physicsSystems} from '../tree.js'
import {Vector3} from '../value.js'
import type {World} from './contracts.js'
import {DataObject} from './resources.js'
import {RID,times,plus} from './math.js'
import {Area,CollisionShape,PhysicsMaterial,Shape,type Collider} from './physics-objects.js'
import {ConcaveShape} from './physics-concave.js'
declare const GDMINI_SPATIAL_CONCAVE:boolean
import {CastNode,DirectSpace,Query,QueryResult} from './physics-queries.js'
import {nearby,separation,epsilon,zero} from './physics-geometry.js'
import {Body,StaticBody,Character,MotionResult,MotionQuery} from './physics-bodies.js'

function applyOverrides(body:Body,areas:Area[],defaults:PhysicsWorld){
  areas.sort((a,b)=>b.priority-a.priority)
  let gravity=zero,keep=true
  for(const a of areas){
    const mode=a.gravity_space_override
    if(!mode)continue
    if(mode>=3)gravity=zero
    gravity=plus(gravity,a.$gravityAt(body.global_position))
    if(mode===2||mode===3){keep=false;break}
  }
  body.$gravity=keep?plus(gravity,defaults.$gravity):gravity
  const damp=(key:'linear_damp'|'angular_damp')=>{
    let sum=0
    for(const a of areas){
      const mode=key==='linear_damp'?a.linear_damp_space_override:a.angular_damp_space_override
      if(!mode)continue
      if(mode>=3)sum=0
      sum+=a[key]
      if(mode===2||mode===3)return sum
    }
    return sum+defaults.$settings[key]
  }
  body.$linearDamp=damp('linear_damp')
  body.$angularDamp=damp('angular_damp')
}

export class PhysicsWorld extends DataObject {
  readonly space=new RID(this.get_instance_id())
  readonly direct_space_state:DirectSpace
  readonly $objects=new Set<Collider>()
  readonly $areas=new Set<Area>()
  readonly $settings
  readonly $gravity:Vector3
  constructor(world:World){
    super(world,'World3D')
    this.direct_space_state=new DirectSpace(world,'PhysicsDirectSpaceState3D')
    this.$settings=world.project.project.physics3d??{gravity:9.8,direction:[0,-1,0],linear_damp:.1,angular_damp:.1}
    this.$gravity=times(new Vector3(...this.$settings.direction),this.$settings.gravity)
    world.globals.PhysicsServer3D={
      space_get_direct_state:(space:RID)=>space===this.space?this.direct_space_state:null,
      body_test_motion:(id:RID,q:MotionQuery,result?:MotionResult)=>{
        const b=world.globals.$ids.get(id.get_id())
        return b instanceof Body&&b.$rid===id&&b.$solve(q.from,q.motion,q.margin,q.recovery_as_collision,
          q.max_collisions,result??new MotionResult(world,'PhysicsTestMotionResult3D'),undefined,q)
      }
    }
    world.tree[physicsSystems].add(this)
  }
  get_direct_space_state(){return this.direct_space_state}
  get_space(){return this.space}
  add(obj:Collider){
    this.$objects.add(obj)
    if(obj instanceof Body)obj.$gravity=this.$settings.engine==='Jolt Physics'?this.$gravity:zero
    if(obj instanceof Area)this.$areas.add(obj)
    this.$world.globals.$ids.set(obj.get_instance_id(),obj)
  }
  remove(obj:Collider){
    obj.$queryPose=undefined
    this.$objects.delete(obj)
    if(obj instanceof Area){this.$areas.delete(obj);obj.$clear()}
    for(const a of this.$areas)a.$drop(obj)
    // A CSG node can turn off its temporary static body and stay in the
    // scene. Its instance ID belongs to the live node until disposal.
    if(obj instanceof Body||obj instanceof Area)this.$world.globals.$ids.delete(obj.get_instance_id())
  }
  // Deliver monitor changes before physics_frame. During _physics_process,
  // direct space queries still see the synchronized pose. The kinematic
  // target moves during the server step, after that step's contact tests.
  flushQueries(){
    for(const b of this.$objects)b.$queryPose=b.global_transform
    for(const a of [...this.$areas])a.$flush()
  }
  step(){
    const affected=new Map<Body,Area[]>()
    for(const b of this.$objects)if(this.$settings.engine==='Jolt Physics'||
       !(b instanceof Character||b.$kind==='AnimatableBody3D'))b.$queryPose=undefined
    const all=this.$areas.size?[...this.$objects].map(b=>({body:b,shapes:b.$placed()})):[]
    for(const {body:a,shapes} of all)if(a instanceof Area){
      const influence=a.gravity_space_override||a.linear_damp_space_override||a.angular_damp_space_override
      if(!a.monitoring&&!influence)continue
      for(const {body:b,shapes:others} of all){
        if(a===b||!(a.collision_mask&b.collision_layer)||b instanceof Area&&!b.monitorable)continue
        let touched=false
        for(const s of shapes)for(const t of others)if(nearby(s.solid,t.solid)&&separation(s.solid,t.solid).gap<=epsilon){
          if(a.monitoring)a.$touch(b,t.index,s.index,t.rid)
          touched=true
        }
        if(touched&&influence&&b instanceof Body){
          const areas=affected.get(b)??[]
          areas.push(a);affected.set(b,areas)
        }
      }
    }
    for(const b of this.$objects)if(b instanceof Body){
      b.$queryPose=undefined
      if(b instanceof StaticBody)b.$sample(this.$world.tree.physicsDelta)
      const areas=affected.get(b)
      if(areas)applyOverrides(b,areas,this)
      else {
        b.$gravity=this.$gravity
        b.$linearDamp=this.$settings.linear_damp
        b.$angularDamp=this.$settings.angular_damp
      }
    }
  }
}

export function makePhysics(world:World,type:string){
  switch(type){
    case 'StaticBody3D':case 'AnimatableBody3D':return new StaticBody(world,type)
    case 'CharacterBody3D':return new Character(world,type)
    case 'KinematicCollision3D':case 'PhysicsTestMotionResult3D':return new MotionResult(world,type)
    case 'PhysicsTestMotionParameters3D':return new MotionQuery(world,type)
    case 'Area3D':return new Area(world,type)
    case 'CollisionShape3D':return new CollisionShape(world,type)
    case 'RayCast3D':case 'ShapeCast3D':return new CastNode(world,type)
    case 'ConcavePolygonShape3D':
      if(typeof GDMINI_SPATIAL_CONCAVE==='undefined'||GDMINI_SPATIAL_CONCAVE)return new ConcaveShape(world,type)
      break
    case 'BoxShape3D':case 'SphereShape3D':case 'CapsuleShape3D':case 'CylinderShape3D':
    case 'WorldBoundaryShape3D':case 'ConvexPolygonShape3D':return new Shape(world,type)
    case 'PhysicsMaterial':return new PhysicsMaterial(world,type)
    case 'PhysicsRayQueryParameters3D':case 'PhysicsShapeQueryParameters3D':case 'PhysicsPointQueryParameters3D':
      return new Query(world,type)
    case 'PhysicsIntersectRayResult3D':case 'PhysicsIntersectPointResult3D':case 'PhysicsIntersectShapeResult3D':
    case 'PhysicsCastMotionResult3D':case 'PhysicsCollideShapeResult3D':case 'PhysicsGetRestInfoResult3D':
      return new QueryResult(world,type)
  }
}

import {alive} from '../object.js'
import {entered} from '../tree.js'
import {Vector3} from '../value.js'
import {cross,dot,length,minus,normalized,plus,RID,times,Transform3D,up} from './math.js'
import {DataObject} from './resources.js'
import {accessors,CollisionObject,emptyRID,PhysicsMaterial,type Collider,type Placed} from './physics-objects.js'
import {clamp,epsilon,nearby,separation,slide,sweep,zero,type Hit} from './physics-geometry.js'

type Impact=Hit&{source:Placed,target:Placed,velocity:Vector3}

export class MotionQuery extends DataObject {
  from=new Transform3D()
  motion=zero
  margin=.001
  max_collisions=1
  recovery_as_collision=false
  exclude_bodies:RID[]=[]
  exclude_objects:number[]=[]
}
accessors(MotionQuery,'from motion margin max_collisions recovery_as_collision:is_recovery_as_collision_enabled:'+
  'set_recovery_as_collision_enabled exclude_bodies exclude_objects')

export class MotionResult extends DataObject {
  $travel=zero
  $remainder=zero
  $fraction=1
  $hits:Impact[]=[]
  get_travel(){return this.$travel}
  get_remainder(){return this.$remainder}
  get_depth(){return this.get_collision_depth()}
  get_collision_count(){return this.$hits.length}
  get_position(i=0){return this.$hits[i]?.point??zero}
  get_normal(i=0){return this.$hits[i]?.normal??zero}
  get_angle(i=0,y=up){return Math.acos(clamp(dot(this.get_normal(i),y),-1,1))}
  get_local_shape(i=0){return this.$hits[i]?.source.owner??null}
  get_collider(i=0){
    const obj=this.$hits[i]?.target.body
    return obj?.[alive]?obj:null
  }
  get_collider_id(i=0){return this.$hits[i]?.target.body.get_instance_id()??0}
  get_collider_rid(i=0){return this.$hits[i]?.target.rid??emptyRID}
  get_collider_shape(i=0){
    if(this.$kind==='PhysicsTestMotionResult3D')return this.get_collider_shape_index(i)
    return this.$hits[i]?.target.owner??null
  }
  get_collider_shape_index(i=0){return this.$hits[i]?.target.index??-1}
  get_collider_velocity(i=0){return this.$hits[i]?.velocity??zero}
  get_collision_point(i=0){return this.get_position(i)}
  get_collision_normal(i=0){return this.get_normal(i)}
  get_collision_depth(i=0){return Math.max(0,-(this.$hits[i]?.gap??0))}
  get_collision_safe_fraction(){return this.$fraction}
  get_collision_unsafe_fraction(){return this.$fraction}
  get_collision_local_shape(i=0){return this.$hits[i]?.source.index??-1}
}

const locks=['linear_x','linear_y','linear_z','angular_x','angular_y','angular_z']
function lockKey(axis:number){
  const i=Math.log2(axis)
  if(!Number.isInteger(i)||!(i in locks))throw RangeError('Invalid body axis')
  return 'axis_lock_'+locks[i]
}
export class Body extends CollisionObject {
  axis_lock_linear_x=false
  axis_lock_linear_y=false
  axis_lock_linear_z=false
  axis_lock_angular_x=false
  axis_lock_angular_y=false
  axis_lock_angular_z=false
  $gravity=zero
  $linearDamp=.1
  $angularDamp=.1
  readonly $exceptions=new Set<Body>()
  set_axis_lock(axis:number,locked:boolean){this[lockKey(axis)]=locked}
  get_axis_lock(axis:number):boolean{return this[lockKey(axis)]}
  get_gravity(){return this.$gravity}
  get_collision_exceptions(){return [...this.$exceptions].filter(b=>b[alive])}
  add_collision_exception_with(b:Body){if(b instanceof Body&&b!==this)this.$exceptions.add(b)}
  remove_collision_exception_with(b:Body){this.$exceptions.delete(b)}
  $linear(v:Vector3){
    return this.axis_lock_linear_x||this.axis_lock_linear_y||this.axis_lock_linear_z?
      new Vector3(this.axis_lock_linear_x?0:v.x,this.axis_lock_linear_y?0:v.y,this.axis_lock_linear_z?0:v.z):v
  }
  $allows(b:Collider){
    return b!==this&&!b.$area&&!!(this.collision_mask&b.collision_layer)&&
      (!(b instanceof Body)||!this.$exceptions.has(b)&&!b.$exceptions.has(this))
  }
  $solve(from:Transform3D,motion:Vector3,margin:number,recovery:boolean,max:number,
         out:MotionResult,skip?:Collider,filter?:MotionQuery){
    const sources=this.$placed(from),targets:Placed[]=[]
    margin=Math.max(0,margin)
    max=clamp(Math.trunc(max),1,32)
    if(this.is_inside_tree()&&sources.length)for(const b of this.$world.physics!.$objects){
      if(!this.$allows(b)||b===skip)continue
      if(filter&&(filter.exclude_bodies.includes(b.$rid)||filter.exclude_objects.includes(b.get_instance_id())))continue
      for(const t of b.$placed())if(!filter?.exclude_bodies.includes(t.rid))targets.push(t)
    }
    let offset=zero,fraction=1
    const contacts:Impact[]=[],hits:Impact[]=[]
    function impact(source:Placed,target:Placed,hit:Hit){
      return {...hit,source,target,velocity:target.body.$velocityAt(hit.point)}
    }
    // Resolve initial penetration before sweeping. After each correction the
    // other contacts are retested in the corrected pose (e.g. wall + floor).
    for(let pass=0;pass<4;pass++){
      let changed=false
      for(const src of sources)for(const dst of targets){
        if(!nearby(src.solid,dst.solid,zero,margin))continue
        const hit=separation(src.solid,dst.solid)
        if(hit.gap>=margin-epsilon)continue
        const shift=this.$linear(times(hit.normal,margin-hit.gap))
        if(length(shift)<epsilon)continue
        if(recovery&&contacts.length<max&&!contacts.some(c=>c.source===src&&c.target===dst))
          contacts.push(impact(src,dst,{...hit,fraction:0}))
        offset=plus(offset,shift)
        for(const s of sources)s.solid.center=plus(s.solid.center,shift)
        changed=true
      }
      if(!changed)break
    }
    if(!motion.equals(zero))for(const src of sources)for(const dst of targets){
      const hit=sweep(src.solid,dst.solid,motion,margin)
      if(!hit||hit.fraction>fraction+epsilon)continue
      if(hit.fraction<fraction-epsilon)hits.length=0
      fraction=Math.min(hit.fraction,fraction)
      if(hits.length<max)hits.push(impact(src,dst,hit))
    }
    out.$hits=hits.length?hits:contacts
    out.$travel=plus(offset,times(motion,fraction))
    out.$remainder=times(motion,1-fraction)
    out.$fraction=fraction
    return out.$hits.length>0
  }
  $move(motion:Vector3,testOnly:boolean,margin:number,recovery:boolean,max:number,skip?:Collider){
    const out=new MotionResult(this.$world,'KinematicCollision3D')
    const hit=this.$solve(this.global_transform,this.$linear(motion),margin,recovery,max,out,skip)
    if(!testOnly)this.global_position=plus(this.global_position,out.$travel)
    return hit?out:null
  }
  move_and_collide(motion:Vector3,testOnly=false,margin=.001,recovery=false,max=1){
    return this.$move(motion,testOnly,margin,recovery,max)
  }
  test_move(from:Transform3D,motion:Vector3,result:MotionResult|null=null,margin=.001,recovery=false,max=1){
    return this.$solve(from,motion,margin,recovery,max,result??new MotionResult(this.$world,'KinematicCollision3D'))
  }
}

export class StaticBody extends Body {
  physics_material_override:PhysicsMaterial|null=null
  constant_linear_velocity=zero
  constant_angular_velocity=zero
  sync_to_physics=true
  private $previous=new Transform3D();
  [entered](){
    super[entered]()
    this.$previous=this.global_transform
  }
  $sample(dt:number){
    if(this.$kind!=='AnimatableBody3D'||!dt)return
    const t=this.global_transform,r=t.basis.orthonormalized().compose(this.$previous.basis.orthonormalized().transposed())
    this.constant_linear_velocity=times(minus(t.origin,this.$previous.origin),1/dt)
    const v=new Vector3(r.y.z-r.z.y,r.z.x-r.x.z,r.x.y-r.y.x)
    this.constant_angular_velocity=times(normalized(v),Math.atan2(length(v),r.x.x+r.y.y+r.z.z-1)/dt)
    this.$previous=t
  }
  $velocityAt(p:Vector3){
    return plus(this.constant_linear_velocity,cross(this.constant_angular_velocity,minus(p,this.global_position)))
  }
  $angularVelocity(){return this.constant_angular_velocity}
}
accessors(StaticBody,'physics_material_override constant_linear_velocity constant_angular_velocity sync_to_physics:is_sync_to_physics_enabled:set_sync_to_physics')

export class Character extends Body {
  velocity=zero
  motion_mode=0
  max_slides=6
  floor_stop_on_slope=true
  floor_constant_speed=false
  floor_block_on_wall=true
  floor_max_angle=Math.PI/4
  floor_snap_length=.1
  wall_min_slide_angle=Math.PI/12
  slide_on_ceiling=true
  safe_margin=.001
  platform_on_leave=0
  platform_floor_layers=0xffffffff
  platform_wall_layers=0
  private $up=up
  private $floor=zero
  private $wall=zero
  private $ceiling=false
  private $delta=zero
  private $last=zero
  private $real=zero
  private $platform:Collider|null=null
  private $platformSpeed=zero
  private $platformSpin=zero
  private $slides:MotionResult[]=[]
  get up_direction(){return this.$up}
  set up_direction(v:Vector3){if(length(v))this.$up=normalized(v)}
  is_on_floor(){return !this.$floor.equals(zero)}
  is_on_wall(){return !this.$wall.equals(zero)}
  is_on_ceiling(){return this.$ceiling}
  is_on_floor_only(){return this.is_on_floor()&&!this.is_on_wall()&&!this.$ceiling}
  is_on_wall_only(){return this.is_on_wall()&&!this.is_on_floor()&&!this.$ceiling}
  is_on_ceiling_only(){return this.$ceiling&&!this.is_on_floor()&&!this.is_on_wall()}
  get_floor_normal(){return this.$floor}
  get_wall_normal(){return this.$wall}
  get_last_motion(){return this.$last}
  get_position_delta(){return this.$delta}
  get_real_velocity(){return this.$real}
  get_floor_angle(y=up){return Math.acos(clamp(dot(this.$floor,y),-1,1))}
  get_platform_velocity(){return this.$platformSpeed}
  get_platform_angular_velocity(){return this.$platformSpin}
  get_slide_collision_count(){return this.$slides.length}
  get_slide_collision(i:number){return this.$slides[i]??null}
  get_last_slide_collision(){return this.$slides[this.$slides.length-1]??null}
  $velocityAt(_p:Vector3){return this.$real}
  private $isFloor(n:Vector3){
    return this.motion_mode===0&&dot(n,this.$up)>=Math.cos(this.floor_max_angle+.01)
  }
  private $record(c:MotionResult){
    for(let i=0;i<c.get_collision_count();i++){
      const n=c.get_normal(i),floor=this.$isFloor(n)
      if(floor)this.$floor=n
      else if(this.$isFloor(times(n,-1))){this.$ceiling=true;continue}
      else this.$wall=n
      const body=c.get_collider(i)
      if(body&&((floor?this.platform_floor_layers:this.platform_wall_layers)&body.collision_layer)){
        this.$platform=body
        this.$platformSpeed=c.get_collider_velocity(i)
        this.$platformSpin=body.$angularVelocity()
      }
    }
  }
  apply_floor_snap(){
    if(this.is_on_floor()||this.motion_mode!==0)return
    const down=times(this.$up,-Math.max(this.safe_margin,this.floor_snap_length))
    const c=this.$move(down,true,this.safe_margin,true,4)
    if(!c||!c.$hits.some(hit=>this.$isFloor(hit.normal)))return
    this.$record(c)
    const amount=dot(c.$travel,this.$up)
    if(Math.abs(amount)>this.safe_margin)this.global_position=plus(this.global_position,times(this.$up,amount))
  }
  move_and_slide(){
    const dt=this.$world.tree.inPhysics?this.get_physics_process_delta_time():this.get_process_delta_time()
    const start=this.global_position,wasFloor=this.is_on_floor(),platform=this.$platform
    const platformSpeed=platform?.is_inside_tree()?platform.$velocityAt(start):zero
    this.$slides=[]
    this.$floor=this.$wall=this.$last=this.$platformSpeed=this.$platformSpin=zero
    this.$platform=null;this.$ceiling=false
    if(platform&&!platformSpeed.equals(zero)){
      const hit=this.$move(times(platformSpeed,dt),false,this.safe_margin,false,4,platform)
      if(hit){this.$record(hit);this.$slides.push(hit)}
    }
    this.velocity=this.$linear(this.velocity)
    const rising=dot(this.velocity,this.$up)>epsilon
    let motion=times(this.velocity,dt)
    for(let i=0;i<clamp(this.max_slides,1,64);i++){
      const before=this.global_position
      const c=this.$move(motion,false,this.safe_margin,true,4)
      this.$last=minus(this.global_position,before)
      if(!c)break
      this.$slides.push(c)
      this.$record(c)
      motion=c.$remainder
      for(const hit of c.$hits){
        let n=hit.normal
        const floor=this.$isFloor(n),ceiling=this.$isFloor(times(n,-1))
        if(floor){
          const flat=slide(this.velocity,this.$up)
          if(this.floor_stop_on_slope&&length(flat)<epsilon&&!rising){
            motion=zero;this.velocity=zero
          }else if(dot(motion,n)<0){
            const speed=length(slide(motion,this.$up))
            motion=slide(motion,n)
            if(this.floor_constant_speed&&speed)motion=times(normalized(motion),speed)
          }
          if(!rising&&this.floor_stop_on_slope)this.velocity=flat
          else if(dot(this.velocity,n)<0)this.velocity=slide(this.velocity,n)
          continue
        }
        if(ceiling&&!this.slide_on_ceiling)n=times(this.$up,-1)
        if(!ceiling&&this.motion_mode===0&&this.floor_block_on_wall&&dot(n,this.$up)>0)
          n=normalized(slide(n,this.$up))
        const speed=length(motion)
        if(dot(motion,n)<0){
          const straight= -dot(n,normalized(motion))>=Math.cos(this.wall_min_slide_angle)
          motion=slide(motion,n)
          if(this.motion_mode===1){
            if(straight)motion=zero
            else if(i===0)motion=times(normalized(motion),speed)
          }
        }
        if(dot(this.velocity,n)<0)this.velocity=slide(this.velocity,n)
      }
      if(length(motion)<epsilon)break
    }
    if(wasFloor&&!rising&&!this.is_on_floor())this.apply_floor_snap()
    if(this.is_on_floor()&&!rising&&this.floor_stop_on_slope)this.velocity=slide(this.velocity,this.$up)
    if(platform&&!this.is_on_floor()&&!this.is_on_wall()&&this.platform_on_leave!==2){
      this.velocity=plus(this.velocity,this.platform_on_leave===1&&dot(platformSpeed,this.$up)<0?
        slide(platformSpeed,this.$up):platformSpeed)
    }
    this.$delta=minus(this.global_position,start)
    this.$real=dt?times(this.$delta,1/dt):zero
    return !!this.$slides.length
  }
}
accessors(Character,`motion_mode up_direction velocity max_slides wall_min_slide_angle floor_max_angle
  floor_snap_length platform_on_leave platform_floor_layers platform_wall_layers safe_margin
  slide_on_ceiling:is_slide_on_ceiling_enabled:set_slide_on_ceiling_enabled
  floor_stop_on_slope:is_floor_stop_on_slope_enabled:set_floor_stop_on_slope_enabled
  floor_constant_speed:is_floor_constant_speed_enabled:set_floor_constant_speed_enabled
  floor_block_on_wall:is_floor_block_on_wall_enabled:set_floor_block_on_wall_enabled`)

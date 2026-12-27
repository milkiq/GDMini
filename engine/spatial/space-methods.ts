// Script methods are exhaustively dispatched. Engine-only helpers such as
// compose(), matrix() and transform() are not GDScript members.
import {Quaternion} from '../value.js'
import {Basis,Transform3D,AABB,Plane,basisEuler,basisSlerp,qdot,qinverse,qslerp} from '../space-math.js'
import * as q from '../quaternion-math.js'
import {quaternionCubic,quaternionCubicTime} from '../quaternion-cubic.js'
import * as box from '../box-math.js'
declare const GDMINI_BOX_MATH:boolean
declare const GDMINI_QUATERNION_CUBIC:boolean

export function quaternionCall(v:Quaternion,name:string,args:any[]){
  const [a,b,c,d,e,g,h]=args
  switch(name){
    case 'length':return q.quaternionLength(v)
    case 'length_squared':return q.quaternionLengthSquared(v)
    case 'normalized':return q.quaternionNormalized(v)
    case 'is_normalized':return q.quaternionIsNormalized(v)
    case 'is_equal_approx':return q.quaternionIsEqual(v,a)
    case 'is_finite':return q.quaternionIsFinite(v)
    case 'inverse':return qinverse(v)
    case 'log':return q.quaternionLog(v)
    case 'exp':return q.quaternionExp(v)
    case 'angle_to':return q.quaternionAngleTo(v,a)
    case 'dot':return qdot(v,a)
    case 'slerp':return qslerp(v,a,b)
    case 'slerpni':return q.quaternionSlerpNI(v,a,b)
    case 'get_euler':return q.quaternionEuler(v,a)
    case 'get_axis':return q.quaternionAxis(v)
    case 'get_angle':return q.quaternionAngle(v)
  }
  if(typeof GDMINI_QUATERNION_CUBIC==='undefined'||GDMINI_QUATERNION_CUBIC)switch(name){
    case 'spherical_cubic_interpolate':return quaternionCubic(v,a,b,c,d)
    case 'spherical_cubic_interpolate_in_time':return quaternionCubicTime(v,a,b,c,d,e,g,h)
  }
  throw TypeError('Unknown Quaternion method '+name)
}

export function spaceCall(v:Basis|Transform3D|AABB|Plane,name:string,args:any[]){
  const [a,b,c]=args
  if(v instanceof Basis)switch(name){
    case 'inverse':return v.inverse()
    case 'transposed':return v.transposed()
    case 'orthonormalized':return v.orthonormalized()
    case 'determinant':return v.determinant()
    case 'rotated':return v.rotated(a,b)
    case 'scaled':return v.scaled(a)
    case 'scaled_local':return v.scaled_local(a)
    case 'get_scale':return v.get_scale()
    case 'get_euler':return basisEuler(v,a)
    case 'tdotx':return v.tdotx(a)
    case 'tdoty':return v.tdoty(a)
    case 'tdotz':return v.tdotz(a)
    case 'slerp':return basisSlerp(v,a,b)
    case 'is_conformal':return v.is_conformal()
    case 'is_equal_approx':return v.is_equal_approx(a)
    case 'is_finite':return v.is_finite()
    case 'is_orthonormal':return v.is_orthonormal()
    case 'get_rotation_quaternion':return v.get_rotation_quaternion()
  }
  if(v instanceof Transform3D)switch(name){
    case 'inverse':return v.inverse()
    case 'affine_inverse':return v.affine_inverse()
    case 'orthonormalized':return v.orthonormalized()
    case 'rotated':return v.rotated(a,b)
    case 'rotated_local':return v.rotated_local(a,b)
    case 'scaled':return v.scaled(a)
    case 'scaled_local':return v.scaled_local(a)
    case 'translated':return v.translated(a)
    case 'translated_local':return v.translated_local(a)
    case 'looking_at':return v.looking_at(a,b,c)
    case 'interpolate_with':return v.interpolate_with(a,b)
    case 'is_equal_approx':return v.is_equal_approx(a)
    case 'is_finite':return v.is_finite()
  }
  if(v instanceof Plane)switch(name){
    case 'normalized':return v.normalized()
    case 'get_center':return v.get_center()
    case 'is_equal_approx':return v.is_equal_approx(a)
    case 'is_finite':return v.is_finite()
    case 'is_point_over':return v.is_point_over(a)
    case 'distance_to':return v.distance_to(a)
    case 'has_point':return v.has_point(a,b)
    case 'project':return v.project(a)
    case 'intersect_3':return v.intersect_3(a,b)
    case 'intersects_ray':return v.intersects_ray(a,b)
    case 'intersects_segment':return v.intersects_segment(a,b)
  }
  if(v instanceof AABB)switch(name){
    case 'get_center':return v.get_center()
    case 'has_point':return v.has_point(a)
    case 'is_equal_approx':return v.is_equal_approx(a)
    case 'is_finite':return v.is_finite()
  }
  if((typeof GDMINI_BOX_MATH==='undefined'||GDMINI_BOX_MATH)&&v instanceof AABB)switch(name){
    case 'abs':return box.boxAbs(v)
    case 'get_volume':return box.boxVolume(v)
    case 'has_volume':return box.boxHasVolume(v)
    case 'has_surface':return box.boxHasSurface(v)
    case 'intersects':return box.boxIntersects(v,a)
    case 'encloses':return box.boxEncloses(v,a)
    case 'intersects_plane':return box.boxIntersectsPlane(v,a)
    case 'intersection':return box.boxIntersection(v,a)
    case 'merge':return box.boxMerge(v,a)
    case 'expand':return box.boxExpand(v,a)
    case 'grow':return box.boxGrow(v,a)
    case 'get_support':return box.boxSupport(v,a)
    case 'get_longest_axis':return box.boxLongestAxis(v)
    case 'get_longest_axis_index':return box.boxLongestIndex(v)
    case 'get_longest_axis_size':return box.boxLongestSize(v)
    case 'get_shortest_axis':return box.boxShortestAxis(v)
    case 'get_shortest_axis_index':return box.boxShortestIndex(v)
    case 'get_shortest_axis_size':return box.boxShortestSize(v)
    case 'get_endpoint':return box.boxEndpoint(v,a)
    case 'intersects_segment':return box.boxSegment(v,a,b)
    case 'intersects_ray':return box.boxRay(v,a,b)
  }
  throw TypeError('Unknown spatial value method '+name)
}

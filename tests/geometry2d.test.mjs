import test from 'node:test'
import assert from 'node:assert/strict'
import {CollisionPolygon2D,Geometry2D as g,Node2D,PhysicsPointQueryParameters2D,
  PhysicsSpace2D,SceneTree,StaticBody2D,Vector2,Vector2i,packedType} from '@gdmini/engine2d'
const v=(x,y)=>new Vector2(x,y)
const rect=(x,y,w,h)=>[v(x,y),v(x+w,y),v(x+w,y+h),v(x,y+h)]
const L=[v(0,0),v(8,0),v(8,3),v(3,3),v(3,8),v(0,8)]
const area=p=>p.reduce((sum,a,i)=>{
  const b=p[(i+1)%p.length]
  return sum+(a.x*b.y-a.y*b.x)/2
},0)
const filled=contours=>contours.reduce((sum,face)=>sum+area(face),0)
const close=(a,b,eps=1e-5)=>assert.ok(Math.abs(a-b)<eps,a+' vs '+b)

test('segment and circle intersections, degenerate lines and inclusive polygon edges',()=>{
  const a=v(0,0),b=v(8,0),c=v(8,4)
  assert.equal(g.segment_intersects_segment(a,b,a,b),null)
  assert.deepEqual(g.segment_intersects_segment(a,b,b,c),b)
  assert.equal(g.line_intersects_line(a,b,c,b),null)
  assert.equal(g.segment_intersects_circle(a,b,a,3),.375)
  assert.equal(g.segment_intersects_circle(a,a,a,3),-1)
  assert.equal(g.is_point_in_polygon(v(3,3),L),true)
  assert.equal(g.is_point_in_polygon(v(5,5),L),false)
  assert.deepEqual(Array.from(g.get_closest_points_between_segments(a,a,b,c)),[a,b])
  assert.deepEqual(g.get_closest_point_to_segment_uncapped(v(12,1),a,b),v(12,0))
  const line=g.bresenham_line(new Vector2i(2,2),new Vector2i(2,2))
  assert.deepEqual(line,[new Vector2i(2,2)])
})

test('convex hull, triangulations and decomposition preserve the source and winding',()=>{
  const before=L.slice()
  const hull=g.convex_hull(L)
  assert.equal(packedType(hull),35)
  assert.equal(hull.length,6)
  assert.deepEqual(hull[0],hull[hull.length-1])
  assert.deepEqual(g.triangulate_polygon(L),[0,1,2,3,4,5,0,2,3,3,5,0])
  assert.deepEqual(g.triangulate_delaunay(L),[0,1,3,1,2,3,2,3,4,0,3,5,3,4,5])
  assert.equal(g.triangulate_delaunay([v(1,0),v(2,0),v(3,0)]).length,0)
  const parts=g.decompose_polygon_in_convex(L)
  assert.equal(parts.length,2)
  assert.equal(filled(parts),area(L))
  assert.deepEqual(L,before)
})

test('boolean areas on 1024 seeded rectangle pairs, including coincident and parallel edges',()=>{
  let state=917
  function random(n){state=state*48271%2147483647;return state%n}
  for(let i=0;i<1024;i++){
    const x=random(23)-11,y=random(23)-11,w=1+random(20),h=1+random(20)
    const a=rect(0,0,10,10),b=rect(x,y,w,h)
    if(i&1)a.reverse()
    if(i&2)b.reverse()
    const overlap=Math.max(0,Math.min(10,x+w)-Math.max(0,x))*Math.max(0,Math.min(10,y+h)-Math.max(0,y))
    close(filled(g.intersect_polygons(a,b)),overlap)
    close(filled(g.clip_polygons(a,b)),100-overlap)
    close(filled(g.merge_polygons(a,b)),100+w*h-overlap)
    close(filled(g.exclude_polygons(a,b)),100+w*h-2*overlap)
  }
})

test('holes use opposite winding, open clipping retains input vertices, contracted paths can vanish',()=>{
  const box=rect(0,0,10,10)
  const rim=g.clip_polygons(box,rect(1,1,8,8))
  assert.deepEqual(rim.map(g.is_polygon_clockwise),[false,true])
  assert.equal(filled(rim),36)
  const line=[v(-3,4),v(3,4),v(22,4)]
  assert.deepEqual(g.intersect_polyline_with_polygon(line,box),[[v(0,4),v(3,4),v(10,4)]])
  assert.deepEqual(g.clip_polyline_with_polygon(line,box),[[v(-3,4),v(0,4)],[v(10,4),v(22,4)]])
  assert.equal(g.offset_polygon(box,-6,2).length,0)
  close(filled(g.offset_polygon(box,2,2)),196)
  close(filled(g.offset_polyline(line,2,0,2)),100)
  close(filled(g.offset_polyline(line,2,0,3)),116)
  assert.throws(()=>g.offset_polyline(line,1,0,0),RangeError)
})

test('a scripted concave collision contour retains the open notch after replacement',()=>{
  const tree=new SceneTree(60,{motion:new PhysicsSpace2D()}),root=new Node2D()
  const wall=new StaticBody2D(),polygon=new CollisionPolygon2D()
  wall.add_child(polygon);root.add_child(wall);tree.mount(root)
  const query=new PhysicsPointQueryParameters2D(),state=root.get_world_2d().direct_space_state
  const contains=point=>{query.position=point;return state.intersect_point(query).length>0}
  polygon.set_polygon(L)
  assert.equal(wall.shape_owner_get_shape_count(wall.get_shape_owners()[0]),2)
  assert.equal(contains(v(6,6)),false)
  assert.equal(contains(v(6,1)),true)
  polygon.polygon=rect(0,0,8,8)
  assert.equal(contains(v(6,6)),true)
  polygon.polygon=[]
  assert.equal(contains(v(6,1)),false)
})

import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'

const api=await import(pathToFileURL(process.argv[2]))
const stage=api.instantiateScene(),game=api.createGame(stage),root=api.entryNode(stage)
function observe(line){
  const points=[]
  for(let i=0;i<line.get_point_count();i++){
    const p=line.get_point_position(i)
    points.push([p.x,p.y])
  }
  const copy=line.get_points()
  copy.length=0
  return {name:line.name,points,count:line.get_point_count(),width:line.get_width(),
    visible:line.visible,closed:line.is_closed(),texture_mode:line.get_texture_mode(),
    joint:line.get_joint_mode(),caps:[line.get_begin_cap_mode(),line.get_end_cap_mode()],
    sharp:line.get_sharp_limit(),precision:line.get_round_precision()}
}
const rows=[],triangles=[]
let first
for(let i=0;i<5;i++){
  if(i)root.advance()
  const frame=game.frame(1/60)
  assert.equal(frame.length,[16,14,16,16,13][i])
  assert.ok(frame.every(c=>c.kind==='polygon'&&c.mesh.indices.length%3===0))
  for(const {mesh,points} of frame){
    assert.ok(mesh.indices.every(k=>k>=0&&k<points.length))
    assert.ok(points.every(v=>Number.isFinite(v.x)&&Number.isFinite(v.y)))
    if(mesh.uv)assert.equal(mesh.uv.length,points.length)
    if(mesh.colors)assert.equal(mesh.colors.length,points.length)
  }
  if(!i){
    first=frame[0].mesh
    assert.equal(first.texture.asset,frame[1].mesh.texture.asset)
    assert.equal(first.texture.repeat,2)
    assert.equal(frame[1].mesh.texture.repeat,1)
    assert.equal(frame[0].sampling,'nearest')
    assert.equal(frame[2].sampling,'linear')
    assert.deepEqual(first.uv.map(p=>p.x),[0,0,7.5,7.5])
    assert.equal(first.colors.length,4) // GPU interpolates node colors along a segment.
    assert.equal(frame[2].mesh.uv[2].x,1)
  }else if(i===2)assert.equal(frame[0].mesh,first)
  else if(i===3)assert.notEqual(frame[0].mesh,first)
  triangles.push(frame.reduce((count,c)=>count+c.mesh.indices.length/3,0))
  rows.push([...root.get_children().map(observe),
    [root.ordered.is_y_sort_enabled(),root.nested.is_y_sort_enabled(),root.group.y_sort_enabled]])
}
const edit=root.get_node('Editable')
assert.throws(()=>edit.set_points([null]),/point/)
assert.throws(()=>edit.set_texture_mode(4),/mode/)
assert.throws(()=>edit.set_texture({source:[0,0,8,8]}),/texture/)
assert.throws(()=>edit.set_gradient({get_point_count:()=>0}),/gradient/)
console.log(JSON.stringify({rows,triangles}))

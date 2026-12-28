"""MeshInstance2D, ArrayMesh and shared 2D MultiMesh data in Compatibility."""
import argparse
from copy import deepcopy
import json
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from p5_shared import HOME, TESTS, build_payload, compare, extract, link, replay
from source import Unsupported
from web_parallax import PROJECT, DRIVER, observe, check_frame

SCENE = """[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[sub_resource type="QuadMesh" id="quad"]
size = Vector2(18, 12)
[sub_resource type="MultiMesh" id="multi"]
mesh = SubResource("quad")
use_colors = true
use_custom_data = true
instance_count = 2
buffer = PackedFloat32Array(1, 0, 0, 40, 0, 1, 0, 30, 0, 1, 1, 1, 0.5, 0.25, 0, 1, 2, 0, 0, 100, 0, 1, 0, 40, 1, 1, 0, 1, 0, 0, 0, 0)
[node name="Root" type="Node2D"]
script = ExtResource("1")
[node name="Single" type="MeshInstance2D" parent="."]
mesh = SubResource("quad")
position = Vector2(20, 10)
[node name="Many" type="MultiMeshInstance2D" parent="."]
multimesh = SubResource("multi")
position = Vector2(6, 12)
[node name="Camera" type="Camera2D" parent="."]
position = Vector2(160, 90)
"""

SCRIPT = """extends Node2D

var render_test := false

func instance(mm: MultiMesh, i: int):
    var m := mm.get_instance_transform_2d(i)
    var c := mm.get_instance_color(i)
    var d := mm.get_instance_custom_data(i)
    return [m.x.x, m.x.y, m.y.x, m.y.y, m.origin.x, m.origin.y,
        c.r, c.g, c.b, c.a, d.r, d.g, d.b, d.a]

func info(q: PlaneMesh):
    var arrays := q.get_mesh_arrays()
    var vertices: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
    var uvs: PackedVector2Array = arrays[Mesh.ARRAY_TEX_UV]
    var normals: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
    var indices: PackedInt32Array = arrays[Mesh.ARRAY_INDEX]
    var a := q.get_aabb()
    return [q.orientation, q.flip_faces, q.size.x, q.size.y, q.subdivide_width, q.subdivide_depth,
        q.get_surface_count(), q.get_faces().size(), a.position.x, a.position.y, a.size.x, a.size.y, a.size.z,
        vertices.size(), vertices[0].x, vertices[1].y, vertices[0].z, uvs[1].x, uvs[2].y,
        normals[0].x, normals[0].y, normals[0].z, indices.size(), indices[0], indices[2]]

func exercise():
    var single: MeshInstance2D = $Single
    var many: MultiMeshInstance2D = $Many
    var quad := single.get_mesh() as QuadMesh
    var mm := many.get_multimesh()
    var rows := [[mm.get_mesh() == quad, quad is PrimitiveMesh, mm.is_using_colors(), mm.is_using_custom_data(),
        mm.get_instance_count(), mm.get_visible_instance_count(), mm.get_transform_format(), mm.get_buffer().size()]]
    rows.append(info(quad))
    var temp := QuadMesh.new()
    rows.append(info(temp))
    temp.set_size(Vector2(8,4))
    temp.set_center_offset(Vector3(2,3,4))
    temp.set_subdivide_depth(2)
    temp.set_subdivide_width(1)
    temp.set_flip_faces(true)
    rows.append(info(temp))
    var plane := PlaneMesh.new()
    rows.append(info(plane))
    plane.orientation = PlaneMesh.FACE_X
    rows.append(info(plane))
    var dynamic := ArrayMesh.new()
    var arrays := []
    arrays.resize(Mesh.ARRAY_MAX)
    arrays[Mesh.ARRAY_VERTEX] = PackedVector2Array([Vector2(-2, -2), Vector2(3, -2), Vector2(3, 4), Vector2(-2, 4)])
    arrays[Mesh.ARRAY_TEX_UV] = PackedVector2Array([Vector2(0, 1), Vector2(1, 1), Vector2(1, 0), Vector2(0, 0)])
    arrays[Mesh.ARRAY_INDEX] = PackedInt32Array([0, 1, 2, 0, 2, 3])
    dynamic.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
    rows.append([dynamic.get_surface_count(), dynamic.surface_get_array_len(0),
        dynamic.surface_get_array_index_len(0), dynamic.surface_get_primitive_type(0)])
    if render_test:
        rows.append(instance(mm, 0))
        rows.append(instance(mm, 1))
        var bounds := mm.get_aabb()
        rows.append([bounds.position.x, bounds.position.y, bounds.size.x, bounds.size.y])
        var extra := MultiMesh.new()
        extra.set_mesh(temp)
        extra.transform_format = MultiMesh.TRANSFORM_2D
        extra.use_colors = true
        extra.use_custom_data = true
        extra.instance_count = 1
        rows.append(instance(extra, 0))
        extra.set_instance_transform_2d(0, Transform2D(Vector2(2,3),Vector2(4,5),Vector2(6,7)))
        extra.set_instance_color(0, Color(0.25,0.5,1,0.2))
        extra.set_instance_custom_data(0, Color(0.75,0.625,0.125,0.0625))
        rows.append(instance(extra, 0))
        var saved := extra.buffer
        rows.append([saved.size(), saved[0], saved[1], saved[3], saved[4], saved[5], saved[7], saved[11]])
        saved[3] = 86.0
        rows.append(instance(extra, 0))
        extra.buffer = saved
        rows.append(instance(extra, 0))
    var stream := mm.get_buffer()
    stream[3] = 50.0
    stream[7] = 32.0
    stream[8] = 1.0
    stream[9] = 0.0
    mm.set_buffer(stream)
    mm.visible_instance_count = 1
    if render_test:
        rows.append(instance(mm, 0))
    rows.append([mm.get_visible_instance_count(), mm.instance_count, mm.mesh == single.mesh])
    dynamic.surface_remove(0)
    rows.append(dynamic.get_surface_count())
    return rows

func step(i: int):
    var mm: MultiMesh = $Many.multimesh
    mm.set_visible_instance_count((i % 3) - 1)
    return [mm.visible_instance_count, mm.get_buffer().size()]
"""

REPLAY = """
import assert from 'node:assert/strict'
const game=pkg.createGame(),scene=pkg.entryNode(game.tree.root)
game.frame(1/60)
const frame=game.frame(1/60)
assert.deepEqual(frame.map(c=>c.transform.slice(-2)),[[20,10],[46,42],[106,52]])
scene.render_test=LIVE
const rows=scene.exercise()
const updated=game.frame(1/60)
assert.deepEqual(updated.map(c=>c.transform.slice(-2)),[[20,10],[56,44]])
assert.deepEqual([updated[1].color.r,updated[1].color.g,updated[1].color.b],[1,0,1])
for(let i=0;i<5;i++){
  rows.push(scene.step(i))
  assert.equal(game.frame(1/60).length,[3,1,2][i%3])
}
console.log(JSON.stringify(rows))
"""


def fixture(project):
    project.mkdir()
    for name,data in [('project.godot',PROJECT),('main.tscn',SCENE),('main.gd',SCRIPT)]:
        (project/name).write_text(data,'utf8')


def expected_frame():
    data=bytearray(bytes([0,0,0,255])*320*180)
    for x,y,width,color in [(11,4,18,[255,255,255]),(37,36,18,[0,255,255]),(88,46,36,[255,255,0])]:
        for row in range(y,y+12):
            start=4*(320*row+x)
            data[start:start+width*4]=bytes([*color,255])*width
    return bytes(data)


def run(work,args):
    project=work/'source'
    fixture(project)
    # The dummy renderer preserves the authored GPU buffer but cannot read
    # individual transforms, custom data or colors. Use Compatibility for them.
    live='true' if args.native_window else 'false'
    driver=DRIVER.replace('var result = scene.exercise()',f'scene.render_test = {live}\n    var result = scene.exercise()')
    expected=observe(work,project,args.native_window,driver)
    pixels=expected_frame()
    if args.native_window:check_frame('Godot Compatibility',(work/'native/.godot/frame.rgba').read_bytes(),pixels,'MeshInstance2D')
    raw,events,issues=extract(project)
    assert not issues,issues
    for prop,value,code in [('buffer',[0],'MESH2D_BUFFER'),('count',-1,'MESH2D_INSTANCES'),('visible',3,'MESH2D_INSTANCES')]:
        bad=deepcopy(raw)
        next(s for s in bad['catalog'].values() if s['kind']=='MultiMesh')[prop]=value
        try:
            _,_,issues=link(project,bad,events)
        except Unsupported as problem:
            issues=[problem.issue]
        assert [e['code'] for e in issues]==[code],issues
    ir,files,issues=link(project,raw,events)
    assert not issues,issues
    dest=work/'module'
    dest.mkdir()
    build_payload(dest,'module',ir,files)
    modules=json.loads((dest/'report/modules.json').read_text('utf8'))
    assert {'dist/mesh-2d.js','dist/multimesh-2d.js'}<=modules.keys(),modules
    compare(replay(dest/'payload/game.mjs',REPLAY.replace('LIVE',live)),expected,tolerance=3e-5)
    print('PASS',len(expected),'2D mesh rows, shared resources, transforms, colors, visibility and rejection checks')
    if args.chrome:
        for renderer in ('canvas2d','webgl2'):
            dest=work/renderer
            dest.mkdir()
            build_payload(dest,'browser',ir,files,renderer)
        subprocess.run(['node',TESTS/'web-parallax-browser.cjs',work],cwd=HOME,check=True,timeout=50)
        for renderer in ('canvas2d','webgl2'):
            check_frame(renderer,(work/renderer/'frame.rgba').read_bytes(),pixels,'MeshInstance2D')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--native-window',action='store_true')
    parser.add_argument('--chrome',action='store_true')
    base=HOME/'.work'
    base.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=base,prefix='mesh2d-') as tmp:
        os.environ['GDMINI_TEMP']=tmp
        run(Path(tmp),parser.parse_args())

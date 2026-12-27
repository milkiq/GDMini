"""Godot 4.8 vs minified canvas and spatial exports, including WeChat pruning."""
import argparse
import json
import math
import os
from pathlib import Path
import random
import subprocess
import sys
import tempfile
from textwrap import dedent

TESTS = Path(__file__).resolve().parent
sys.path.insert(0, str(TESTS.parent / 'build'))
import source
from cli import project_build
from spatial_script import literal
from rid_defaults import empty_rid_constants

ROOT = source.HOME / '.work' / 'spatial-math-values'
TYPES = ('Quaternion', 'Basis', 'Transform3D', 'Plane', 'AABB', 'Projection')
PROJECT = '''config_version=5
[application]
config/name="Spatial math values"
run/main_scene="res://main.tscn"
[display]
window/size/viewport_width=320
window/size/viewport_height=180
[rendering]
renderer/rendering_method="gl_compatibility"
'''
SCENE = '''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[node name="Root" type="Node"]
script = ExtResource("1")
'''
PROPS = '''authored_q = Quaternion(0.5, -0.5, 0.5, 0.5)
authored_b = Basis(1, 2, 3, 4, 5, 6, 7, 8, 9)
authored_t = Transform3D(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12)
authored_p = Plane(0, 0, -1, 2.5)
authored_a = AABB(-1, 2, 3, 4, 5, 6)
authored_j = Projection(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16)
'''
# Only the stock editor sees this driver. The exported project cannot read
# its oracle or use reflection to invoke the method list.
PROBE = '''extends SceneTree
func unpack(v):
    match typeof(v):
        TYPE_VECTOR2: return [v.x, v.y]
        TYPE_VECTOR3: return [v.x, v.y, v.z]
        TYPE_VECTOR4, TYPE_QUATERNION: return [v.x, v.y, v.z, v.w]
        TYPE_PROJECTION: return [unpack(v.x), unpack(v.y), unpack(v.z), unpack(v.w)]
        TYPE_BASIS: return [unpack(v.x), unpack(v.y), unpack(v.z)]
        TYPE_TRANSFORM3D: return [unpack(v.basis), unpack(v.origin)]
        TYPE_PLANE: return [unpack(v.normal), v.d]
        TYPE_AABB: return [unpack(v.position), unpack(v.size)]
        TYPE_PACKED_VECTOR3_ARRAY: return Array(v).map(unpack)
        TYPE_ARRAY: return v.map(unpack)
    return v

func _initialize():
    var n = load("res://main.tscn").instantiate()
    var rows = []
    for row in CALLS:
        rows.append(unpack(n.callv(row[0], row[1])))
    var out = FileAccess.open("res://.godot/probe.json", FileAccess.WRITE)
    out.store_string(JSON.stringify(rows, "", true, true))
    out.close()
    n.free()
    quit()
'''


def probes(spatial=False):
    script = ['extends Node3D' if spatial else 'extends Node',
              *('@export var authored_' + key + ': ' + ty for key, ty in zip('qbtpaj', TYPES))]
    calls = []

    def case(name, params, setup, expressions, *rows):
        script.append(f'\nfunc {name}({params}) -> Array:')
        script.extend('    ' + line for line in dedent(setup).strip().splitlines())
        script.append('    return [\n        ' + ',\n        '.join(expressions) + '\n    ]')
        calls.extend((name, row, expressions) for row in rows or ([],))

    case('empty_handles', 'flag: int = 3, first: RID = RID(), second := RID(), scale_by: float = 1.25', '', [
        'flag', 'first.get_id()', 'first.is_valid()', 'second.get_id()', 'second.is_valid()', 'first == second',
        'typeof(first)', 'typeof(second)', 'scale_by',
    ], [], [7])
    case('constants', '', '', [
        'authored_q', 'authored_b', 'authored_t', 'authored_p', 'authored_a',
        'Quaternion.IDENTITY', 'Basis.IDENTITY', 'Basis.FLIP_Y', 'Transform3D.FLIP_X', 'Transform3D.IDENTITY',
        'Plane()', 'Plane.PLANE_XZ', 'Plane.PLANE_XY', 'Plane.PLANE_YZ', 'Plane(1.0, 2.0, 3.0, 4.0)',
        'AABB(Vector3.ONE, Vector3(2, 4, 5))',
        'authored_j', 'Projection.IDENTITY', 'Projection.ZERO',
        'Projection(Vector4(0, 1, 2, 3), Vector4(4, 5, 6, 7), Vector4(8, 9, 10, 11), Vector4(12, 13, 14, 15))',
    ])
    case('finite_flags', '', '''
        var q := Quaternion(INF, NAN, 0.0, 1.0)
        var b := Basis(Vector3.INF, Vector3.UP, Vector3.BACK)
        var m := Transform3D(Basis.IDENTITY, Vector3.INF)
        var p := Plane(0.0, 1.0, 0.0, -INF)
        var a := AABB(Vector3.ZERO, Vector3.INF)
    ''', ['q.is_finite()', 'b.is_finite()', 'm.is_finite()', 'p.is_finite()', 'a.is_finite()'])
    case('rotations', 'x: float, y: float, t: float', '''
        var v := Vector3(x, y, -0.8)
        var q := Quaternion.from_euler(v)
        var r := Quaternion(Vector3.UP, y)
        var a := Quaternion(Vector3.RIGHT, x)
        var b := Quaternion(Vector3.BACK, x + y)
        var u := Quaternion(x, y, 0.5, -1.25)
    ''', [
        'q', 'r', 'u', 'Quaternion(q)', 'Quaternion(Basis(q))', 'Quaternion(v, Vector3.UP)',
        'Quaternion(v, -v)', 'Quaternion(v, v)', 'u.length()', 'u.length_squared()', 'u.normalized()',
        'q.is_normalized()', 'u.is_normalized()', 'q.is_equal_approx(-q)', 'q.is_finite()', 'q.inverse()',
        'q.log()', 'q.log().exp()', 'q.angle_to(r)', 'q.dot(r)', 'q.slerp(-r, t)', 'q.slerpni(-r, t)',
        'q.slerpni(q, t)', 'q.get_axis()', 'q.get_angle()', 'r.get_axis()', 'r.get_angle()', 'r.log()',
        'q.get_euler()', 'q.spherical_cubic_interpolate(r, -a, b, t)',
        'q.spherical_cubic_interpolate_in_time(-r, a, -b, t, 1.25, -0.7, 2.5)',
        'q.spherical_cubic_interpolate_in_time(r, a, b, t, 0.0, 0.0, 0.0)',
        'q * r', 'q * v', 'v * q', 'q * 2', '2.5 * q', 'q / 2', 'q + r', 'q - r', '+q', '-q',
        'q == Quaternion(q)', 'r != q', 'lerp(q, r, t)', 'lerp(v, Vector3.UP, t)',
    ], [.3, -.5, .27], [2.4, 1.5, .65], [-2.1, 0., 1.2], [1.25, 3.1, -.2], [.001, .00001, 0.])

    # Each order gets both signs of its singular middle angle, as well as a
    # regular rotation and the single-axis fast paths for XYZ and YXZ.
    eulers = []
    for order, middle in enumerate((1, 2, 0, 2, 0, 1)):
        for value in (None, math.pi / 2, -math.pi / 2):
            angles = [.3, -.7, .8]
            if value is not None:
                angles[middle] = value
            eulers.append([*angles, order])
    eulers.extend([[0., 2.6, 0., 0], [-2.5, 0., 0., 2]])
    case('eulers', 'x: float, y: float, z: float, order: int', '''
        var v := Vector3(x, y, z)
        var b := Basis.from_euler(v, order)
        var q := Quaternion(b)
    ''', ['b', 'b.get_euler(order)', 'q', 'q.get_euler(order)', 'b.get_rotation_quaternion()'], *eulers)

    case('matrices', 'x: float, t: float', '''
        var v := Vector3(x, -2, 3)
        var u := Vector3(2, -1.5, 0.75)
        var b := Basis.from_euler(v)
        var r := Basis(Vector3.BACK, x)
        var s := Basis.from_scale(u)
        var h := Basis(Vector3(1, x, 0), Vector3(0.2, 2, 0.1), Vector3(0, 0, -0.5))
    ''', [
        'Basis(b)', 's', 'r', 'h.inverse()', 'h.transposed()', 'h.orthonormalized()', 'h.determinant()',
        'b.rotated(Vector3.RIGHT, x)', 'b.scaled(u)', 'b.scaled_local(u)', 'h.get_scale()', 'b.get_euler()',
        'h.tdotx(v)', 'h.tdoty(v)', 'h.tdotz(v)', 'b.slerp(r, t)', 'b.is_conformal()', 'h.is_conformal()',
        's.is_equal_approx(b)', 'b.is_finite()', 'r.is_orthonormal()', 's.is_orthonormal()',
        'h.get_rotation_quaternion()', 'Basis.looking_at(v)', 'Basis.looking_at(u, Vector3.RIGHT, true)',
        'v.outer(u)', 'b * h', 'h * v', 'v * h', 'h / 2.5', 'b * 2', 'h * 0.25', 'b != h', 'lerp(b, r, t)',
    ], [.4, .2], [-.75, .7], [2.5, -.2])
    case('transforms', 'x: float, t: float', '''
        var v := Vector3(x, -2, 3)
        var s := Vector3(1.5, 0.7, -1.1)
        var b := Basis.from_euler(v)
        var m := Transform3D(b, v)
        var n := m.scaled_local(s)
        var r := Transform3D(b.z, b.x, b.y, s)
        var p := Plane(v.normalized(), x)
        var a := AABB(-v, Vector3(1, 2, 3))
        var packed := PackedVector3Array([s, Vector3.ZERO, v])
    ''', [
        'Transform3D(m)', 'r', 'm.inverse()', 'n.affine_inverse()', 'n.orthonormalized()',
        'm.rotated(Vector3.UP, x)', 'n.rotated_local(Vector3.UP, x)', 'm.scaled(s)', 'm.scaled_local(s)',
        'm.translated(s)', 'm.translated_local(s)', 'm.looking_at(s)', 'm.looking_at(s, Vector3.BACK, true)',
        'n.interpolate_with(r, t)', 'm.is_equal_approx(n)', 'n.is_finite()', 'm == Transform3D(m)',
        'r * m', 'n * 2', 'm * 0.5', 'm / 2.0', 'm * v', 'v * n', 'n * p', 'p * n', 'n * a', 'a * n',
        'n * packed', 'packed * n', 'packed', 'lerp(n, r, t)',
    ], [.3, .15], [2.1, .75], [-.6, 1.25])

    case('projections', 'angle: float, aspect: float, zn: float, zf: float, flip: bool, eye: int', '''
        var p := Projection.create_perspective(angle, aspect, zn, zf, flip)
        var o := Projection.create_orthogonal_aspect(5.0, aspect, zn, zf, flip)
        var offset := Vector2(0.12, -0.25)
        var r := Projection.create_frustum_aspect(2.0, aspect, offset, zn, zf, flip)
        var vol := AABB(Vector3(-1, -2, -3), Vector3(4, 3, zf))
        var m := Transform3D(Basis(Vector3.UP, zn), Vector3(0.1, 0.2, zn))
        var v := Vector4(1.5, -0.75, zn, 1.0)
        var model := Projection(m)
    ''', [
        'p', 'r', 'o', 'model', 'Projection(p)', 'Transform3D(p)', 'Transform3D(model)',
        'Projection.create_depth_correction(flip)', 'Projection.create_light_atlas_rect(Rect2(zn, 1, 2, 3))',
        'Projection.create_perspective(angle, aspect, zn, zf)',
        'Projection.create_perspective_hmd(angle, aspect, zn, zf, flip, eye, 0.063, 1.7)',
        'Projection.create_for_hmd(eye, aspect, 0.063, 0.14, 0.04, 1.12, zn, zf)',
        'Projection.create_orthogonal(-1, 2, -3, 4, zn, zf)',
        'Projection.create_frustum(-1, 2, -3, 4, zn, zf)', 'Projection.create_fit_aabb(vol)',
        'p.determinant()', 'r.determinant()', 'o.determinant()', 'p.perspective_znear_adjusted(zn * 1.2)',
        *(f'r.get_projection_plane({i})' for i in range(6)), 'p.get_projection_plane(Projection.PLANE_NEAR)',
        'r.flipped_y()', 'p.jitter_offseted(offset)', 'Projection.get_fovy(angle, aspect)',
        'p.get_z_far()', 'o.get_z_near()', 'p.get_aspect()', 'p.get_fov()', 'r.get_fov()',
        'p.is_orthogonal()', 'o.is_orthogonal()', 'p.get_viewport_half_extents()', 'r.get_far_plane_half_extents()',
        'o.get_far_plane_half_extents()', 'p.inverse()', 'o.inverse()', 'r.inverse()', 'model.inverse()',
        'p.get_pixels_per_meter(1080)', 'o.get_pixels_per_meter(1080)', 'p.get_lod_multiplier()',
        'o.get_lod_multiplier()', 'v * p', 'p * v', 'r * model', 'p == Projection(p)', 'r != p', 'not p',
    ], [67., 1.778, .25, 100., False, 1], [38., 1.3, .2, 8., True, 2],
         [90., .5, 5., 15., False, 0], [110., 1.5, .05, 300., True, 1])
    case('columns', 'i: int, x: float', '''
        var v := Vector4(x, 0.5, 1, 2)
        var p := Projection(v, Vector4(1, 3, 4, 5), Vector4(0, 2, 0, 1), Vector4(1, 2, 3, 1))
        var before := p
        var arr: Array[Projection] = [before]
        arr.resize(2)
        p[i] = Vector4(2, 3, 4, x)
        p.w.x += 1.5
    ''', [
        'v', 'p', 'before', 'p[i]', 'before.determinant()', 'before.inverse()', 'before * before.inverse()',
        'p.x', 'p.y', 'p.z', 'p.w', 'arr', 'not arr[1]', 'typeof(p)', 'arr.has(Projection(before))',
    ], [0, .375], [1, .75], [2, 1.75], [3, -1.5])
    case('planes', 'x: float, y: float', '''
        var v := Vector3(x, y, -1)
        var p := Plane(Vector3.UP, x)
        var s := Plane(Vector3.RIGHT, v)
        var t := Plane(Vector3.BACK, -2.5)
        var h := Plane(x, 2.0, y, -0.5)
    ''', [
        'p', 'Plane(p)', 's', 'Plane(v.normalized())', 'Plane(v, Vector3.ZERO, Vector3.BACK)',
        'h.normalized()', 'p.get_center()', 'h.is_equal_approx(p)', 'p.is_finite()', 'p.is_point_over(v)',
        'p.distance_to(v)', 'p.has_point(v)', 'p.has_point(v, 0.125)', 'p.project(v)', 'p.intersect_3(s, t)',
        'p.intersect_3(s, p)', 'p.intersects_ray(v, Vector3.DOWN)', 'p.intersects_ray(v, Vector3.RIGHT)',
        'p.intersects_segment(v, -v)', 'p.intersects_segment(v, v)', 'p == Plane(p)', '+p', '-p',
    ], [.5, 1.], [-2., -3.], [.125, 0.], [0., 1.])
    case('boxes', 'x: float, y: float, z: float', '''
        var s := Vector3(x, y, z)
        var v := Vector3(-1, 2, -3)
        var a := AABB(v, s)
        var b := AABB(v + Vector3(1, 0, 0), Vector3(2, 2, 2))
        var c := AABB(a.end, Vector3.ONE)
        var p := Plane(Vector3.RIGHT, v.x)
    ''', [
        'AABB(a)', 'a', 'AABB(v, -s).abs()', 'a.get_volume()', 'a.has_volume()', 'a.has_surface()',
        'a.get_center()', 'a.has_point(a.end)', 'a.has_point(v)', 'a.is_equal_approx(b)', 'a.is_finite()',
        'a.intersects(b)', 'a.intersects(c)', 'a.encloses(b)', 'a.encloses(a)', 'a.intersects_plane(p)',
        'a.intersects_plane(Plane(Vector3.RIGHT, a.end.x))', 'a.intersection(b)', 'a.intersection(c)',
        'a.merge(b)', 'a.expand(-v)', 'a.grow(-0.25)', 'a.get_support(v)', 'a.get_support(Vector3.ZERO)',
        'a.get_longest_axis()', 'a.get_longest_axis_index()', 'a.get_longest_axis_size()',
        'a.get_shortest_axis()', 'a.get_shortest_axis_index()', 'a.get_shortest_axis_size()', 'a != b',
        *(f'a.get_endpoint({i})' for i in range(8)),
    ], [4., 3., 2.], [1., 1., 1.], [0., 3., 4.], [0., 0., 0.], [.5, .25, .25])
    case('slabs', 'x: float, y: float, dx: float, dy: float', '''
        var v := Vector3(x, y, 0)
        var d := Vector3(dx, dy, 0)
        var a := AABB(Vector3(-1, -1, -1), Vector3(2, 2, 2))
    ''', ['a.intersects_ray(v, d)', 'a.intersects_segment(v, v + d)'],
         [-4., 0., 1., 0.], [4., .25, -4., 0.], [-2., 1., 1., 0.], [-2., 2., 3., 0.],
         [-2., 3., 3., -2.], [2., 2., -1., -1.], [0., 0., 0., 0.], [0., .5, 1., 0.],
         [2., 0., 0., 0.], [1., -.5, 1., 0.], [2., 0., 1., 0.])
    case('components', 'i: int, x: float', '''
        var v := Vector3(x, 2.0, -1.5)
        var q := Quaternion(v.normalized(), x)
        var b := Basis(q)
        var m := Transform3D(b, v)
        var p := Plane(Vector3.UP, x)
        var a := AABB(v, Vector3.ONE)
        var before := [q, b, m, p, a]
        b[i] = v
        b.x.z += x
        m.basis.y.x += x
        m.origin.z = x
        q.y += x
        q.w = -x
        p.normal.y = x
        p.x = -x
        p.d += 1.25
        a.position.y = x
        a.end = Vector3(4, 5, 6)
        a.size.x += x
    ''', [
        'before', 'q', 'b', 'm', 'p', 'a', 'q.y', 'b[i]', 'p.y', 'p.x', 'p.z', 'p.normal', 'p.d', 'a.end',
        'typeof(q)', 'typeof(b)', 'typeof(m)', 'typeof(p)', 'typeof(a)',
        'not q', 'not b', 'not m', 'not p', 'not a',
    ], [0, .4], [1, -.75], [2, 1.2])
    case('defaults', '', '''
        var q: Quaternion
        var b: Basis
        var m: Transform3D
        var p: Plane
        var a: AABB
    ''', ['q', 'b', 'm', 'p', 'a', 'not q', 'not b', 'not m', 'not p', 'not a'])
    case('containers', 'x: float', '''
        var v := Vector3(x, 1, -2)
        var q := Quaternion(Vector3.UP, x)
        var b := Basis(q)
        var m := Transform3D(b, v)
        var p := Plane(Vector3.UP, x)
        var a := AABB(v, Vector3.ONE)
        var qs: Array[Quaternion] = [q]
        var bs: Array[Basis] = [b]
        var ms: Array[Transform3D] = [m]
        var ps: Array[Plane] = [p]
        var boxes: Array[AABB] = [a]
        qs.resize(2)
        bs.resize(2)
        ms.resize(2)
        ps.resize(2)
        boxes.resize(2)
        var d: Dictionary[Basis, Transform3D] = {}
        d[b] = m
        var all_keys := {q: 10, b: 20, m: 30, p: 40, a: 50}
        all_keys[Basis(q)] = 60
        var copy := bs[0]
        copy.x = v
    ''', [
        'qs', 'bs', 'ms', 'ps', 'boxes', 'copy', 'bs[0]', 'bs.find(Basis(q))',
        'qs.has(Quaternion(Vector3.UP, x))', 'd[Basis(q)]', 'd.get_typed_key_builtin()',
        'd.get_typed_value_builtin()', 'all_keys.size()', 'all_keys[Quaternion(Vector3.UP, x)]',
        'all_keys[b]', 'all_keys[Transform3D(b, v)]', 'all_keys[Plane(Vector3.UP, x)]',
        'all_keys[AABB(v, Vector3.ONE)]', 'not bs[1]', 'typeof(ms[0])',
    ], [.25], [-.75])
    case('codecs', '', '''
        var b := Basis(authored_q)
        var m := Transform3D(b, authored_t.origin)
        var packed: Array[Basis] = [authored_b, b]
        var restored: Array[Basis] = bytes_to_var(var_to_bytes(packed))
        var pairs: Dictionary[Basis, Transform3D] = {authored_b: authored_t}
        var loaded: Dictionary[Basis, Transform3D] = bytes_to_var(var_to_bytes(pairs))
    ''', [
        *(expr.format(v='authored_' + name) for name in 'qbtpaj' for expr in (
            'str({v})', 'var_to_str({v})', 'var_to_bytes({v}).hex_encode()', 'JSON.stringify(JSON.from_native({v}))',
            'bytes_to_var(var_to_bytes({v}))', 'str_to_var(var_to_str({v}))', 'JSON.to_native(JSON.from_native({v}))',
            'typeof(bytes_to_var(var_to_bytes({v})))', 'is_same({v}, str_to_var(var_to_str({v})))', 'hash({v})',
        )),
        'restored', 'restored.get_typed_builtin()', 'var_to_bytes(packed).hex_encode()', 'var_to_str(packed)',
        'loaded[Basis(authored_b)]', 'loaded.get_typed_value_builtin()', 'var_to_bytes(pairs).hex_encode()',
        'type_convert(authored_q, TYPE_BASIS)', 'type_convert(authored_q, TYPE_TRANSFORM3D)',
        'type_convert(m, TYPE_BASIS)', 'type_convert(m, TYPE_QUATERNION)', 'type_convert(b, TYPE_QUATERNION)',
        'type_convert(b, TYPE_TRANSFORM3D)', 'type_convert(authored_a, TYPE_AABB)',
        'type_convert(authored_p, TYPE_PLANE)', 'type_convert(authored_q, TYPE_PLANE)',
        'type_convert(Basis.IDENTITY, TYPE_BOOL)', 'type_convert(Transform3D.IDENTITY, TYPE_BOOL)',
        'type_convert(Transform2D(0.5, Vector2(1, 2)), TYPE_TRANSFORM3D)',
        'type_convert(type_convert(m, TYPE_TRANSFORM2D), TYPE_TRANSFORM3D)',
        'type_convert(m, TYPE_PROJECTION)', 'type_convert(authored_j, TYPE_TRANSFORM3D)',
        'type_convert(authored_q, TYPE_PROJECTION)', 'type_convert(b, TYPE_PROJECTION)',
        'type_convert(Projection.IDENTITY, TYPE_BOOL)',
    ])
    # Reuse the same compiled functions with a deterministic spread of
    # angles, aspect ratios, non-uniform scales and rays. Keep all such
    # calls before the Node3D-only tail so both profiles share one oracle.
    cases = {name: expressions for name, _, expressions in calls}
    draw = random.Random(48).uniform
    for i in range(56):
        x, y, z, t = draw(-3, 3), draw(-3, 3), draw(-3, 3), draw(-.2, 1.2)
        for name, args in (
            ('rotations', [x, y, t]), ('eulers', [x, y, z, i % 6]), ('matrices', [x, t]),
            ('transforms', [y, t]), ('columns', [i % 4, draw(-2, 2)]),
            ('projections', [draw(20, 150), draw(.4, 3), draw(.1, 2), draw(4, 280), i % 3 == 0, i % 3]),
            ('planes', [x, y]), ('boxes', [abs(x), abs(y), abs(z)]),
            ('slabs', [x, y, draw(-2, 2), draw(-2, 2)]), ('components', [i % 3, z]),
        ):
            calls.append((name, args, cases[name]))
    if spatial:
        case('node_pose', 'x: float', '''
            transform = Transform3D(Basis.from_euler(Vector3(x, -0.4, 0.2)), Vector3(2, x, -1))
            var before := transform
            quaternion = Quaternion(Vector3.UP, x)
            scale = Vector3(1.5, 0.7, 2)
            position += basis.z
            var clip := Projection.create_perspective(65, 1.5, 0.2, 50) * Projection(transform)
        ''', ['before', 'transform', 'basis', 'quaternion', 'rotation', 'scale', 'position',
              'clip * Vector4(0.2, 0.3, -1, 1)'], [.4], [-.75])
    return '\n'.join(script) + '\n', calls


def write_project(path, script, props='', spatial=False):
    path.mkdir()
    (path / 'project.godot').write_text(PROJECT, 'utf8')
    scene = SCENE.replace('type="Node"', 'type="Node3D"') if spatial else SCENE
    (path / 'main.tscn').write_text(scene + props, 'utf8')
    (path / 'main.gd').write_text(script, 'utf8')


def oracle(work, project, cases):
    src = work / 'native'
    source.stage(project, src)
    source.invoke(source.STOCK, src, work / 'editor', ['--editor', '--import'])
    (src / '__probe.gd').write_text(PROBE.replace('CALLS', cases), 'utf8')
    source.invoke(source.STOCK, src, work / 'probe', ['--script', 'res://__probe.gd', '--quit-after', '120'])
    return source.read(src / '.godot' / 'probe.json')


def compare(actual, expected, where):
    if isinstance(expected, list):
        assert isinstance(actual, list) and len(actual) == len(expected), (where, actual, expected)
        for i, (a, b) in enumerate(zip(actual, expected)):
            compare(a, b, f'{where}[{i}]')
    elif type(expected) in (int, float):
        assert type(actual) in (int, float) and math.isclose(actual, expected, abs_tol=2e-5, rel_tol=2e-5), (
            where, actual, expected)
    else:
        assert type(actual) is type(expected) and actual == expected, (where, actual, expected)


def check_bindings(result):
    # Require a real call in the emitted fixture for each API entry. Constants
    # folded away by the native compiler count only in the differential test.
    wanted = {f"{c['name']}.{m['name']}@{m['hash']}"
              for c in source.read(source.API)['builtin_classes']
              for m in c.get('methods', ())
              if c['name'] in TYPES or (c['name'], m['name']) == ('Vector3', 'outer')}
    assert len(wanted) == 116
    missing = wanted.difference(result['bindings'])
    assert not missing, sorted(missing)


def check_rejections():
    info = {'optional': {'probe': 1}, 'empty_rid_defaults': {'probe': [0]}}
    events = [{'op': 'write_start', 'function_name': 'probe'},
              {'op': 'add_parameter', 'out': 3, 'is_optional': True},
              {'op': 'add_or_get_constant', 'constant': {'t': 'RID', 'unsupported': True}, 'out': 0},
              {'op': 'write_assign_default_parameter', 'use_conversion': False,
               'dst': {'i': 3, 'm': 'arg', 't': 'RID'}, 'src': {'i': 0, 'm': 'const', 't': 'RID'}}]
    assert empty_rid_constants(info, events) == {2}
    assert not empty_rid_constants({}, events)
    for k, value in [(0, {'function_name': 'elsewhere'}), (1, {'out': 4}), (2, {'out': 2}),
                     (2, {'constant': {'t': 'RID', 'unsupported': True, 'v': 7}}),
                     (3, {'use_conversion': True}), (3, {'src': {'i': 0, 'm': 'temp', 't': 'RID'}})]:
        assert not empty_rid_constants(info, [e | value if i == k else e for i, e in enumerate(events)])
    bad = [{'t': 'Projection', 'v': [0] * 15}, {'t': 'Plane', 'v': [0, 1, 0, 'Infinity']},
           {'t': 'Plane', 'unsupported': True}, {'t': 'Projection', 'unsupported': True},
           {'t': 'RID', 'unsupported': True}]
    for row in bad:
        try:
            literal(row, 'malformed-recorder-input')
        except source.Unsupported as error:
            assert error.issue['code'] == 'LITERAL'
        else:
            raise AssertionError(row)


def check_package(work, renderer):
    spatial = renderer == 'webgl3d'
    target = 'wechat' if spatial else 'douyin'
    game = work / (renderer + '-live')
    # Keep the math and codec paths live in a minigame with no host API
    # for calling the differential test methods.
    script, _ = probes(spatial)
    write_project(game, script + '''
func _ready():
    projections(67.0, 1.78, 0.25, 100.0, false, 1)
    boxes(4.0, 3.0, 2.0)
    rotations(0.3, -0.5, 0.27)
    codecs()
    empty_handles()
''', PROPS, spatial)
    out = project_build(game, work / (renderer + '-live-' + target), target,
                        renderer=renderer, single_package=True)
    assert out['status'] == 'built', out['issues'][:8]
    assert all(out['modules'].get('dist/' + name + '.js')
               for name in ('projection-math', 'box-math', 'quaternion-cubic', 'space-data'))
    if not spatial:
        assert not any(k.startswith('dist/spatial/') for k in out['modules'])
    print('PASS', renderer, target, 'spatial values package', flush=True)


def run(work, renderers, prune, minigames=False):
    check_rejections()
    # Run the common math cases once in stock Godot. Only the spatial
    # profile gets the additional cases exercising real Node3D properties.
    projects, suites = {}, {}
    for renderer in renderers:
        spatial = renderer == 'webgl3d'
        script, calls = probes(spatial)
        projects[renderer] = work / ('project-' + renderer)
        write_project(projects[renderer], script, PROPS, spatial)
        suites[renderer] = calls
        source.save(work / (renderer + '-calls.json'), [row[:2] for row in calls])
    native = 'webgl3d' if 'webgl3d' in renderers else 'webgl2'
    cases = json.dumps([row[:2] for row in suites[native]])
    expected = oracle(work, projects[native], cases)
    assert len(expected) == len(suites[native])
    for renderer in renderers:
        calls = suites[renderer]
        assert suites[native][:len(calls)] == calls
        dest = work / renderer
        result = project_build(projects[renderer], dest, 'module', renderer=renderer, single_package=True)
        assert result['status'] == 'built', result['issues'][:8]
        proc = subprocess.run(['node', TESTS / 'spatial_math_values.mjs', dest / 'payload/game.mjs',
                               work / (renderer + '-calls.json')], capture_output=True, timeout=45, cwd=source.HOME)
        assert not proc.returncode, proc.stderr.decode('utf8', 'replace')[-1600:]
        actual = json.loads(proc.stdout)
        assert len(actual) == len(calls)
        for (name, args, expressions), got, goal in zip(calls, actual, expected):
            assert len(got) == len(goal) == len(expressions), (renderer, name, args)
            for expr, a, b in zip(expressions, got, goal):
                compare(a, b, f'{renderer} {name}{args} {expr}')
        if renderer == 'webgl2':
            check_bindings(result)
            assert not any(k.startswith('dist/spatial/') for k in result['modules'])
        optional = {'dist/box-math.js', 'dist/quaternion-cubic.js', 'dist/projection-math.js'}
        if renderer == 'webgl3d':
            optional.add('dist/spatial/projection-methods.js')
        assert optional.issubset(result['modules'])
        print('PASS', renderer, len(calls), 'calls,', sum(len(row[2]) for row in calls), 'expressions', flush=True)
        if minigames:
            check_package(work, renderer)
        if prune:
            tiny = work / (renderer + '-flat')
            # Keep collection and codec code live, with no spatial values.
            write_project(tiny, '''extends Node
var proof := ""
func _ready():
    var samples: Array[Vector2] = [Vector2.ONE]
    samples.resize(2)
    proof = var_to_str(bytes_to_var(var_to_bytes(samples))) + str(samples[0])
''')
            out = project_build(tiny, work / (renderer + '-wechat'), 'wechat', renderer=renderer, single_package=True)
            assert out['status'] == 'built', out['issues'][:8]
            if renderer == 'webgl2':
                optional |= {'dist/space-math.js', 'dist/space-ops.js', 'dist/space-data.js', 'dist/quaternion-math.js'}
            assert optional.isdisjoint(out['modules']), optional.intersection(out['modules'])
            print('PASS', renderer, 'WeChat module pruning', flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--renderer', choices=('webgl2', 'webgl3d'))
    parser.add_argument('--skip-pruning', action='store_true')
    parser.add_argument('--minigames', action='store_true', help='also build live WeChat 3D and Douyin 2D packages')
    parser.add_argument('--keep', action='store_true')
    args = parser.parse_args()
    ROOT.mkdir(parents=True, exist_ok=True)
    os.environ['GDMINI_TEMP'] = str(ROOT)
    source.set_temp_root(ROOT)
    source.toolcheck()
    renderers = (args.renderer,) if args.renderer else ('webgl3d', 'webgl2')
    if args.keep:
        work = Path(tempfile.mkdtemp(dir=ROOT, prefix='compare-'))
        print('Keeping', work, flush=True)
        run(work, renderers, not args.skip_pruning, args.minigames)
    else:
        with tempfile.TemporaryDirectory(dir=ROOT, prefix='compare-') as d:
            run(Path(d), renderers, not args.skip_pruning, args.minigames)


if __name__ == '__main__':
    main()

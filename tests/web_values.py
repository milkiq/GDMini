"""Differential value probes using the stock editor and both minified renderers."""
import argparse
import json
import os
import shutil
import tempfile

from p5_shared import HOME, TESTS, Path, oracle, replay, compare
from cli import project_build
from source import toolcheck

PROBE = '''extends SceneTree
func unpack(v):
    if typeof(v) >= TYPE_PACKED_BYTE_ARRAY and typeof(v) <= TYPE_PACKED_VECTOR4_ARRAY:
        return Array(v).map(unpack)
    match typeof(v):
        TYPE_VECTOR2, TYPE_VECTOR2I:
            return [v.x, v.y]
        TYPE_VECTOR3, TYPE_VECTOR3I:
            return [v.x, v.y, v.z]
        TYPE_VECTOR4, TYPE_VECTOR4I, TYPE_QUATERNION:
            return [v.x, v.y, v.z, v.w]
        TYPE_RECT2, TYPE_RECT2I:
            return [unpack(v.position), unpack(v.size)]
        TYPE_TRANSFORM2D:
            return [unpack(v.x), unpack(v.y), unpack(v.origin)]
        TYPE_COLOR:
            return [v.r, v.g, v.b, v.a]
        TYPE_ARRAY:
            return v.map(unpack)
        TYPE_NODE_PATH, TYPE_STRING_NAME:
            return str(v)
    return v

func _initialize():
    var n = load("res://main.tscn").instantiate()
    var rows = []
    for call in CALLS:
        rows.append(unpack(n.callv(call[0], call[1])))
    var out = FileAccess.open("res://.godot/probe.json", FileAccess.WRITE)
    out.store_string(JSON.stringify(rows, "", true, true))
    out.close()
    n.free()
    quit()
'''

DRIVER = '''
const spatial=!pkg.entryNode,game=spatial?pkg.createGame({}).startGame():pkg.createGame()
const node=spatial?game.tree.current_scene:pkg.entryNode(game.tree.root)
function unpack(x){
  if(!x||typeof x!=='object')return x
  if(Array.isArray(x))return x.map(unpack)
  if('origin' in x)return [x.x,x.y,x.origin].map(unpack)
  if('position' in x&&'size' in x)return [x.position,x.size].map(unpack)
  if('r' in x)return [x.r,x.g,x.b,x.a]
  if('w' in x)return [x.x,x.y,x.z,x.w]
  if('z' in x)return [x.x,x.y,x.z]
  if('x' in x)return [x.x,x.y]
  return x
}
console.log(JSON.stringify(CALLS.map(([name,args])=>unpack(node[name](...args)))))
'''


class Probes:
    def __init__(self):
        self.script = ['extends Node']
        self.calls = []

    def case(self, name, params, setup, expressions, *rows):
        self.script.append(f'\nfunc {name}({", ".join(params)}) -> Array:')
        self.script.extend('    ' + line for line in setup.splitlines())
        self.script.append('    return [\n        ' + ',\n        '.join(expressions) + '\n    ]')
        for row in rows or ([],):
            self.calls.append((name, row, expressions))

    def run(self, work, renderers=('webgl2', 'webgl3d')):
        project = work / 'project'
        project.mkdir()
        shutil.copy(TESTS / 'web_services/project.godot', project)
        scene = (TESTS / 'web_services/main.tscn').read_text('utf8').partition('[node name="API"')[0]
        (project / 'main.tscn').write_text(scene, 'utf8')
        (project / 'main.gd').write_text('\n'.join(self.script) + '\n', 'utf8')
        cases = json.dumps([c[:2] for c in self.calls], ensure_ascii=False)
        expected = oracle(project, PROBE.replace('CALLS', cases))
        for renderer in renderers:
            dest = work / renderer
            result = project_build(project, dest, 'module', renderer=renderer, single_package=True)
            assert result['status'] == 'built', result.get('issues', result)
            rows = replay(dest / 'payload/game.mjs', DRIVER.replace('CALLS', cases))
            count, failures = 0, []
            for (name, args, labels), actual, wanted in zip(self.calls, rows, expected, strict=True):
                for key, got, target in zip(labels, actual, wanted, strict=True):
                    try:
                        compare(got, target, f'{renderer} {name}{args} {key}', tolerance=0.00002)
                    except AssertionError as err:
                        failures.append(str(err))
                    count += 1
            assert not failures, '\n'.join(failures[:40])
            print('PASS', renderer, count, 'Godot value expressions in', len(rows), 'calls')


def scalars(p):
    p.case('scalar', ['x: float', 'n: int'], '', [
        'tan(x)', 'sinh(x)', 'cosh(x)', 'tanh(x)', 'asinh(x)', 'acosh(absf(x)+1.0)', 'atanh(x/10)',
        'angle_difference(8.7, x)', 'rotate_toward(8.7, x, x/2)', 'snappedi(x, 2)',
        'step_decimals(x)', 'pingpong(x, 2.5)', 'pingpong(x, -3.5)', 'wrapi(n, -4, 12)',
        'wrap(n, -3, 5)', 'wrap(x, -1, 9.5)', 'nearest_po2(n)', 'is_inf(x)', 'is_nan(x)', 'is_finite(x)',
        'ease(x, -1.5)', 'ease(0.7, x)', 'inverse_lerp(-2, 6, x)', 'remap(x, 2, 5, -10, 13)',
        'bezier_interpolate(-1, 2, 4, 7, x)', 'bezier_derivative(-1, 2, 4, 7, x)',
        'cubic_interpolate(-1, 7, 2, 4, x)', 'cubic_interpolate_angle(8.1, -3, 1, 7, x)',
        'cubic_interpolate_in_time(-1, 7, 2, 4, x, 2, -1, 3)',
        'cubic_interpolate_angle_in_time(7, -3.1, 3, 4, x, 0, -1, 0)',
        'error_string(n)', 'type_string(absi(n) % 39)'
    ], [-3.75, -8], [0.0, 0], [.01, 1], [.65, 12], [1.5, 38], [6.125, 1073741825])
    p.case('rng', ['n: int'], '''seed(n)
var gen := RandomNumberGenerator.new()
gen.set_seed(n)
var weights := PackedFloat32Array([0.0, 3.0, 0.0, 4.5, 1.0])''', [
        'rand_from_seed(n)', 'randfn(8.0, 2.25)', 'randi()', 'randf_range(-7.0, 4.0)', 'randi()',
        'gen.get_seed()', 'gen.rand_weighted(weights)', 'gen.randfn()', 'gen.randfn(1.2, 0.3)',
        'gen.randf_range(0.5, 3.25)', 'gen.randf()', 'gen.randi_range(-3, 7)', 'gen.randi()'
    ], [-38], [0], [1], [258431], [3243219888])


def vectors(p):
    for dims in (2, 3, 4):
        for integer in (False, True):
            ty = 'Vector' + str(dims) + ('i' if integer else '')
            suffix = 'i' if integer else 'f'
            ax = ['x', 'y', '-2', '4'][:dims]
            bx = ['3', '2', '4', '1'][:dims]
            setup = [f'var a := {ty}({", ".join(ax)})', f'var b := {ty}({", ".join(bx)})',
                     'var edit := b', 'edit[1] = x']
            expressions = ['a', 'b', 'edit', 'edit[1]', 'a == b', 'a < b', 'a >= b', '-a', 'a + b', 'a - b',
                           'a * b', 'a / b', 'a * 2', '2 * a', 'a / 2', 'a / 2.5', '1.25 * a', 'a.abs()', 'a.sign()',
                           'a.length()', 'a.length_squared()', 'a.distance_to(b)', 'a.distance_squared_to(b)',
                           'a.min_axis_index()', 'a.max_axis_index()', 'a.min(b)', 'a.max(b)', 'a.clamp(-b, b)',
                           'a.snapped(b)', f'a.snapped{suffix}(2)', f'a.clamp{suffix}(-1, 2)', f'a.min{suffix}(1)',
                           f'a.max{suffix}(-1)']
            if integer:
                expressions.extend(['a % b', 'a % 2'])
                params, rows = ['x: int', 'y: int'], [[-5, 2], [3, 3], [0, 0]]
            else:
                params, rows = ['x: float', 'y: float'], [[-2.5, 3.75], [3.0, 3.0], [0.0, 0.0]]
                expressions.extend(['a.floor()', 'a.round()', 'a.ceil()', 'a.normalized()', 'a.dot(b)',
                                    'a.is_finite()', 'a.is_normalized()', 'a.is_equal_approx(b)', 'a.is_zero_approx()',
                                    'b.inverse()', 'a.posmod(2.3)', 'a.posmodv(b)', 'a.direction_to(b)', 'a.lerp(b, 0.65)',
                                    'a.cubic_interpolate(b, -a, -b, 0.2)',
                                    'a.cubic_interpolate_in_time(b, -a, -b, 0.2, 1.5, -0.5, 2.0)'])
                if dims != 4:
                    expressions.extend(['a.limit_length(1.25)', 'a.move_toward(b, 0.7)', 'a.angle_to(b)',
                                        'a.bounce(b.normalized())', 'a.reflect(b.normalized())',
                                        'a.slide(b.normalized())', 'a.project(b)', 'a.cross(b)', 'a.slerp(b, 0.35)',
                                        'a.bezier_interpolate(-a, b, -b, 0.15)', 'a.bezier_derivative(-a, b, -b, 0.4)'])
                if dims == 2:
                    expressions.extend(['a.angle_to_point(b)', 'a.orthogonal()', 'a.rotated(0.15)'])
                if dims == 3:
                    expressions.extend(['a.signed_angle_to(b, Vector3.UP)', 'a.rotated(Vector3.UP, 0.5)',
                                        'a.octahedron_encode()', 'Vector3.octahedron_decode(a.octahedron_encode())'])
            p.case('op_' + ty, params, '\n'.join(setup), expressions, *rows)
    for suffix in ['', 'i']:
        ty, vec = 'Rect2' + suffix, 'Vector2' + suffix
        setup = [f'var a := {ty}(-3, -2, x, 5)', f'var b := {ty}(1, 0, 4, 2)',
                 f'var c := {ty}(x, 3, -5, -2)', f'var d := {vec}(2, -1)']
        expressions = ['a.get_center()', 'a.get_area()', 'c.abs()', 'a.grow(2)', 'a.grow_individual(1,2,3,4)',
                       'a.grow_side(SIDE_BOTTOM, 3)', 'a.has_area()', 'a.has_point(d)', 'a.intersects(b)',
                       'a.encloses(b)', 'a.intersection(b)', 'a.merge(b)', 'a.expand(d)']
        if not suffix:
            expressions.extend(['a.intersects(b,true)', 'a.is_finite()', 'a.is_equal_approx(b)', 'a.get_support(d)'])
        p.case('op_' + ty, ['x: int'], '\n'.join(setup), expressions, [0], [4], [8], [11])


def colors(p):
    p.case('palette', ['x: float', 'hex: String', 'i: int'], '''var a := Color(x, 0.25, 0.9, 0.31)
var b := Color.html(hex)
var c := a
c.r8 = i
c.g8 = 122
c.b8 = -1
c.a8 = 270
var d := b
d.h = 0.25
d.s = 0.75
d.v = 0.8''', [
        'a', 'b', 'c', 'd', 'a.r8', 'a.g8', 'a.b8', 'a.a8', 'a.h', 'a.s', 'a.v',
        'a.to_html()', 'a.to_html(false)', 'a.srgb_to_linear()', 'a.linear_to_srgb()',
        'a.blend(b)', 'b.blend(a)', 'a.inverted()', '-a', 'a * b', 'a / 2.0', 'b * 1.75',
        '2 * a', 'a + b', 'a - b', 'a.get_luminance()', 'a.clamp()', 'a.clamp(Color.BLACK, b)',
        'a.lightened(x)', 'a.darkened(0.2)', 'a.is_equal_approx(b)', 'a.lerp(b, 0.5)',
        'b.to_rgba32()', 'b.to_abgr32()', 'b.to_argb32()', 'Color.hex(b.to_rgba32())',
        'Color.html_is_valid(hex)', 'Color.html_is_valid(hex + "z")', 'Color.from_rgba8(i, 32, 64, 180)',
        'Color.from_hsv(x, 0.6, 0.8)', 'Color.from_string(hex, Color.PURPLE)',
        'Color.from_ok_hsl(x, 0.5, 0.6)', 'Color.from_rgbe9995(i)'
    ], [0.25, '#fb0', 33], [0.8, '00112233', 197], [1.0, '7ace', 258], [0.0, '#00000000', 0])
    p.case('transform', ['x: float'], '''var p := Vector2(x, 2.5)
var t := Transform2D(0.4, Vector2(1.7, x), 0.2, p)
var a := Transform2D(0.5, Vector2(-1, -2))
var r := Rect2(-1.0, -1.0, 2.0, 2.0)
r.end = p
var box := Rect2i(1, -1, 3, 6)
box.position = Vector2i(2, 4)
box.size = Vector2i(4, 5)''', [
        't', 't.determinant()', 't.basis_xform(p)', 't.basis_xform_inv(p)', 't.is_finite()',
        't.looking_at(Vector2(1.5, 3.1))', 't.orthonormalized()', 't.is_conformal()',
        'a.is_conformal()', 't.is_equal_approx(a)', 'a.looking_at()', 'r', 'box'
    ], [.75], [-.25], [2.0])


def strings(p):
    expressions = [
        's.length()', 's.containsn("ab")', 's.findn("ab")', 's.rfindn("ab")', 's.rfind("ab")',
        's.rfindn("ab",-2)', 's.countn("ab")', 's.countn("ab",1,6)', 's.to_upper()', 's.to_lower()',
        's.get_slice_count(":")', 's.get_slice(":",2)', 's.get_slicec(58,2)', 's.get_slice("::",1)',
        's.match("*a?*")', 's.matchn("*A?*")', 's.match("*.txt")', 's.matchn("?")',
        's.is_subsequence_of("Abcdefg")', 's.is_subsequence_ofn("aBcdefg")',
        's.similarity("aabab")', 's.bigrams()', 's.replacen("ab","x")', 's.replace_char(97,120)',
        's.replace_chars("aB", 0x4e00)', 's.remove_char(65)', 's.remove_chars("bb_")',
        's.repeat(2)', 's.reverse()', 's.erase(1,2)', 's.rsplit(":",false,2)', 's.rsplit("",true,2)',
        's.capitalize()', 's.to_pascal_case()', 's.to_camel_case()', 's.to_kebab_case()', 's.to_snake_case()',
        's.strip_escapes()', 's.lstrip("abA ")', 's.rstrip("AB _")', 's.lpad(6,"xy")', 's.rpad(5)',
        's.indent("> ")', 's.dedent()', 's.hash()', 's.c_escape()', 's.json_escape()', 's.c_escape().c_unescape()',
        's.xml_escape(true)', 's.xml_escape(true).xml_unescape()', 's.validate_filename()', 's.validate_node_name()',
        's.is_valid_ascii_identifier()', 's.is_valid_unicode_identifier()', 's.is_valid_identifier()',
        's.is_valid_filename()', 's.is_valid_int()', 's.is_valid_float()', 's.is_valid_hex_number()',
        's.is_valid_hex_number(true)', 's.is_valid_html_color()', 's.is_valid_ip_address()',
        'typeof(s.split(":"))', 'typeof(s.rsplit(":"))', 'typeof(s.bigrams())'
    ]
    p.case('text', ['s: String'], '', expressions,
           *[[s] for s in ['aB:xx::AB', 'ab', '', 'abABab', 'A♣😀Bc-d2', 'ABCDog2Fast__Some_Name', ' ', '中国_3',
                           'foo.txt', 'abcdefghijklmnopqrstuvwxyz', '  word\n  second\n last', '😀ab🌺AB', 'X_A67b',
                           '  <hi>\n&"hello!"\'', '-1.2e-3', '0xff', '1234', '::1', '192.168.0.1', '#abf123']])
    p.case('named_text', ['s: StringName'], '', [x for x in expressions if x != 's.c_escape().c_unescape()'],
           ['aB:aab'], ['变化2条'], ['OneHorse2'], ['#ee1488'])
    p.case('path_text', ['s: String'], '', [
        's.is_absolute_path()', 's.is_relative_path()', 's.get_file()', 's.get_basename()', 's.get_extension()',
        's.simplify_path()', 's.get_base_dir()', 's.path_join("next")'
    ], *[[s] for s in ['.', './a/b/../../', '/a/b/c', 'folder/.foo', 'res://dir/../file.tres', 'user://../file.txt',
                        'audio.2/foo', 'C:/data/../abc.txt', 'C:\\hi\\there', '//server/share/a//b', 'http://host/path/']])
    p.case('sort_text', ['s: String', 't: String'], '', [
        's.casecmp_to(t)', 's.nocasecmp_to(t)', 's.naturalcasecmp_to(t)', 's.naturalnocasecmp_to(t)',
        's.filecasecmp_to(t)', 's.filenocasecmp_to(t)'
    ], ['_x', '.x'], ['abc','ABC'], ['_a5', 'a_0'], ['file02', 'file2'], ['.config', 'root'],
            ['9', 'a'], ['文a123','文a45'], ['abc','abc'], ['','x'], ['foo010','foo09'])
    p.case('format_text', ['x: float', 'i: int', 's: String'], '', [
        'String.num(x)', 'String.num(x, 2)', 'String.num(x, 0)', 'String.num_scientific(x)',
        'String.num_int64(i, 16, true)', 'String.num_int64(i,2)', 'String.num_uint64(-i, 16)',
        'String.num_uint64(-i)', 'String.chr(0x1f30f)', 'String.humanize_size(i)',
        's.split_floats(",")', 's.split_floats(",",false)', 'typeof(s.split_floats(","))', 's.unicode_at(0)'
    ], [1.235, 1024, '1,2,3'], [0.00001, 149888, '0.5,,3.25,-0.5'], [1253.25, 20478, '1e-3, 2'], [0.0, 1234567, '4,1234567.12345,-4.6'])
    p.case('path_parts', ['s: String'], 'var path := NodePath(s)', [
        'path.is_absolute()', 'path.get_name_count()', 'path.get_name(0)', 'path.get_subname_count()',
        'path.get_subname(0)', 'path.get_concatenated_names()', 'path.get_concatenated_subnames()',
        'path.slice(1)', 'path.slice(0,1)', 'path.slice(-2)', 'path.slice(0,-1)', 'path.get_as_property_path()'
    ], ['/root/Hi:color:r'], ['A/B:test:s:h'], ['../Main:x'], ['Level/%HUD/Button:theme_override_colors:font_color'])
    p.case('text_codes', ['s: String', 't: String'], '', ['s.hex_to_int()', 't.bin_to_int()'],
           ['-0xf2','-0b110'], ['ff','1101'], ['0x002ab','101100'])


def containers(p):
    p.script.append('''
func bigger(n: int) -> bool:
    return n >= 3
func cmp(a: int, b: int) -> bool:
    return a < b
''')
    p.case('search_in', ['x: int'], '''var items: Array[int] = [1, 2, 3, 3, 3, 4, 5]
var other: Array[int] = [7]
var untyped := [1,2]
var copied := items.duplicate()
copied.set(0, 8)
var alias = copied
copied.make_read_only()''', [
        'items.find_custom(bigger)', 'items.find_custom(bigger, 5)', 'items.rfind_custom(bigger)',
        'items.rfind_custom(bigger, -2)', 'items.rfind(x)', 'items.rfind(x, -3)', 'items.rfind(x, -20)',
        'items.bsearch(x)', 'items.bsearch(x, false)', 'items.bsearch_custom(x, cmp, true)',
        'items.bsearch_custom(x, cmp, false)', 'items.is_typed()', 'items.get_typed_builtin()',
        'items.get_typed_class_name()', 'items.is_same_typed(other)', 'items.is_same_typed(untyped)',
        'copied.is_typed()', 'copied.is_read_only()', 'alias.is_read_only()', 'items.is_read_only()',
        'items.slice(0, 3).is_typed()', 'copied[0]', 'items[0]'
    ], [0], [1], [3], [5], [9])
    p.case('grid_keys', ['x: int'], '''var grid: Dictionary[Vector2i, int] = {}
var start := Vector2i(x, 2)
var other: Dictionary[Vector2i, int] = {}
var plain: Dictionary = {}
grid[start] = 12
grid[Vector2i(x, 2)] = 14
var before := grid.size()
var added = grid.get_or_add(Vector2i(x+1, 3), 24)
var found = grid.get_or_add(start, 98)
var same = grid.get(Vector2i(x, 2))
other.assign(grid)
var copied := grid.duplicate(true)
var check := copied.erase(start)
var gone := copied.has(start)
copied.set(start, 45)
copied.sort()
var shared := copied
copied.make_read_only()''', [
        'before', 'added', 'found', 'same', 'other.size()', 'grid.keys()', 'copied.keys()', 'copied.values()',
        'check', 'gone', 'copied.get(Vector2i(x,2))', 'grid.get_typed_key_builtin()', 'grid.get_typed_value_builtin()',
        'grid.get_typed_key_class_name()', 'grid.get_typed_value_class_name()', 'grid.is_same_typed(plain)',
        'grid.is_same_typed(other)', 'grid.is_same_typed_key(other)', 'grid.is_same_typed_value(plain)',
        'grid.is_typed()', 'grid.is_typed_key()', 'grid.is_typed_value()', 'copied.is_read_only()',
        'shared.is_read_only()', 'grid.is_read_only()', 'grid.keys().get_typed_builtin()',
        'grid.values().get_typed_builtin()', 'grid.recursive_equal(other,0)'
    ], [0], [-3], [5])
    p.case('data_roundtrip', ['x: int'], '''var samples: Array[float] = [1.0, 1.5, 0.0, 3.25]
var dict: Dictionary[String, int] = {"first": x, "second": 2}
var t := Transform2D(0.0, Vector2(x, 2))
var txt := var_to_str(samples)
var packed := var_to_bytes(dict)
var named := StringName("hero")
var path := NodePath("../Root/Sprite:position:x")
var copied: Array = bytes_to_var(var_to_bytes(samples))
var other: Dictionary = str_to_var(var_to_str(dict))''', [
        'txt', 'var_to_bytes(samples).hex_encode()', 'var_to_str(dict)', 'packed.hex_encode()',
        'var_to_str(bytes_to_var(packed))', 'var_to_str(str_to_var(txt))', 'copied.is_typed()',
        'copied.get_typed_builtin()', 'other.is_typed()', 'other.get_typed_key_builtin()',
        'other.get_typed_value_builtin()', 'var_to_str(t)', 'var_to_str(str_to_var(var_to_str(t)))',
        'var_to_bytes(t).hex_encode()', 'var_to_str(bytes_to_var(var_to_bytes(t)))', 'var_to_str(named)',
        'var_to_str(path)', 'var_to_bytes(path).hex_encode()', 'var_to_bytes(named).hex_encode()'
    ], [1], [-3])


def callbacks(p):
    p.case('empty_handles',[],'''var s := Signal()
var c := Callable()
var handles := [s,c,null]
var check_s := false
var check_c := false
if s:
    check_s = true
if c:
    check_c = true''',[
        's.is_null()', 's.get_object()==null', 's.get_name()', 's.get_object_id()', 's.get_connections().size()',
        's==Signal()', 's==null', 'c==null', 'c==Callable()', 'is_same(s,null)', 'is_same(c,null)',
        'typeof(handles[0])', 'typeof(handles[1])', 'typeof(handles[2])', 'check_s', 'check_c', 'str(c)', 'str(s)', 'str(ready)', 'str(combine)'])
    p.script.extend(['signal score_changed(amount: int)',
                     'var total := 0',
                     'func collect(amount: int): total += amount',
                     'func combine(a: int,b: int,c: int) -> int: return a*100 + b*10 + c'])
    p.case('callbacks_case', ['x: int'], '''var method := combine
var bound := method.bind(x).bind(9)
var packed := method.bindv([2,3])
var dropped := bound.unbind(1)
var both := method.unbind(2).bind(4,5,6)
var empty := Callable()
var local := func(a:int): return a+x''', [
        'method.is_valid()', 'method.is_standard()', 'method.is_custom()', 'method.is_null()',
        'method.get_method()', 'method.get_object()==self', 'method.get_object_id()==get_instance_id()',
        'method.get_argument_count()', 'method.get_bound_arguments_count()', 'method.get_bound_arguments()',
        'bound.get_bound_arguments()', 'bound.get_method()', 'bound.get_object()==self',
        'bound.get_bound_arguments_count()', 'bound.get_unbound_arguments_count()',
        'bound.get_argument_count()', 'bound.call(6)', 'bound.is_standard()', 'bound.is_custom()',
        'packed.get_bound_arguments()', 'packed.get_method()', 'packed.get_argument_count()', 'packed.call(1)',
        'dropped.get_bound_arguments()', 'dropped.get_unbound_arguments_count()', 'dropped.call(7,0)',
        'both.get_bound_arguments()', 'both.get_unbound_arguments_count()', 'both.call(1,2)',
        'empty.is_valid()', 'empty.is_standard()', 'empty.is_custom()', 'empty.is_null()',
        'empty.get_method()', 'empty.get_object()==null', 'empty.get_object_id()', 'empty.get_argument_count()',
        'local.is_standard()', 'local.is_custom()', 'local.get_method()', 'local.call(7)'
    ], [3], [7])
    p.case('signal_case', ['x: int'], '''total = 0
var s := score_changed
var empty := s.has_connections()
s.connect(collect, CONNECT_REFERENCE_COUNTED)
s.connect(collect, CONNECT_REFERENCE_COUNTED)
var before := get_signal_connection_list("score_changed").size()
var count := s.get_connections().size()
var incoming := get_incoming_connections().size()
var flags: int = s.get_connections()[0]["flags"]
s.emit(x)
s.disconnect(collect)
var active := is_connected("score_changed", collect)
set_block_signals(true)
s.emit(55)
var silent := is_blocking_signals()
set_block_signals(false)
s.emit(x)
disconnect("score_changed", collect)
var after := s.is_connected(collect)
s.connect(collect, CONNECT_ONE_SHOT)
s.emit(2)
s.emit(3)''', [
        's.get_name()', 's.is_null()', 's.get_object()==self', 's.get_object_id()==get_instance_id()',
        'before', 'count', 'incoming', 'flags', 'empty', 'active', 'silent', 'after', 'total',
        'has_connections("score_changed")', 'is_blocking_signals()', 's.get_connections().size()',
        'get_incoming_connections().size()', 'tree_entered.get_name()', 'tree_entered.get_object()==self'
    ], [3], [8])


def lifetimes(p):
    p.case('object_scope', [], '''var n := Node.new()
var weak: WeakRef = weakref(n)
var empty: Object = null
var other: WeakRef = weakref(empty)
var own := get_instance_id()
var signal_ref := n.tree_entered
var signaled := signal_ref.get_object_id()
var linked := instance_from_id(signaled) == n
var id := n.get_instance_id()
var initially := is_instance_id_valid(id)
var resolved := instance_from_id(id)==n
var current: bool = weak.get_ref()==n
n.free()''', [
        'is_instance_id_valid(own)', 'instance_from_id(own)==self', 'initially', 'resolved', 'current',
        'is_instance_id_valid(id)', 'instance_from_id(id)==null', 'weak.get_ref()==null', 'other.get_ref()==null',
        'is_instance_id_valid(0)', 'instance_from_id(0)==null', 'linked', 'signaled==id',
        'signal_ref.get_object()==null', 'signal_ref.get_name()', 'signal_ref.get_object_id()==id',
        'signal_ref.is_null()'
    ])


def json_values(p):
    p.case('reader_case', ['source: String'], '''var json := JSON.new()
var result := json.parse(source,true)''', [
        'result','json.get_error_message()', 'json.get_error_line()', 'json.get_parsed_text()',
        'JSON.stringify(json.data)', 'JSON.stringify(json.get_data(), "  ", false, true)'
    ], *[[s] for s in [
        '', '   ', '[]', '{"b":true,"x":[0,-2,1.5,3e-8,], "a": "🌍",}', '["\\uD83D\\uDE00",false,null]',
        '{"a":42,"a":3.125}', '{"__proto__":"safe","constructor":[1,2,3]}', '{"x": 1,\n"y": ?}',
        '["open\\q"]','"\\uD800a"','"\\uDD11"','"\\uXYZQ"', 'null', 'true', 'false', '[1 2]', '[,]',
        '{"x" 5}', '{x}', '[true', 'bad', '{"value":}', '1 2', '[1,', '{', '{"x":"a\nb"}',
    ]])
    p.case('json_roundtrip',['x: int'], '''var pixels := PackedByteArray([0,1,254,255])
var coords := PackedVector2Array([Vector2(1,2),Vector2(-1.5,0.25)])
var points: Array[Vector2] = [Vector2(x,1.5),Vector2(2,-1)]
var scores: Dictionary[String, int] = {"min":x,"max":99}
var tint := Color(0.2,0.3,0.4)
var uv := Vector2(x, -0.25)
var json := JSON.new()
json.set_data(scores)
var text := JSON.stringify(JSON.from_native(points))
var back: Array = JSON.to_native(JSON.parse_string(text))''', [
        '[[scores], {"a": points}] == [[scores.duplicate(true)], {"a": points.duplicate(true)}]',
        '[{"v": [1, x]}] != [{"v": [1, x+1]}]',
        'JSON.stringify(json.get_data())','JSON.stringify(pixels)','JSON.stringify(coords)','JSON.stringify(tint)',
        'JSON.stringify(uv)','JSON.stringify(JSON.from_native(tint))','JSON.stringify(JSON.from_native(pixels))',
        'JSON.stringify(JSON.from_native(coords))','JSON.stringify(JSON.from_native(scores))',
        'JSON.stringify(JSON.from_native(uv))','JSON.stringify(JSON.from_native(NodePath("a:b")))',
        'JSON.stringify(JSON.from_native(StringName("score")))','text','back','back.get_typed_builtin()',
        'JSON.to_native(JSON.from_native(scores)) == scores', 'JSON.to_native(JSON.from_native(uv)) == uv',
        'JSON.stringify(1.0)','JSON.stringify(0.25)', 'JSON.stringify(1.2345678901234567)',
        'JSON.stringify(0.00000003,"",true,true)','JSON.stringify(1.2345678901234567,"",true,true)'
    ],[-4],[133])


def conversion(p):
    p.case('general_conversions',['n: int', 'x: float','s: String'], '''var a := [1,2,3]
var b := a
var c := a.duplicate()
var d := {"k": n}
var e := d
var v := Vector2(x,n)
var r := Rect2(v,Vector2(4.6,1.2))
var color := Color(0.15,0.25,0.125)
var q := Quaternion()
var packed := PackedByteArray([1,2,3])''', [
        'is_same(a,b)','is_same(a,c)','is_same(d,e)','is_same(d,d.duplicate())',
        'is_same(packed,packed)','is_same(packed,packed.duplicate())','is_same(n,x)',
        'is_same(s,StringName(s))','is_same(v,Vector2(x,n))','is_same(color,Color(0.15,0.25,0.125))',
        'is_same(self,self)','is_same(x,x)','str(v)','str(r)','str(color)','str(q)',
        'str(Transform2D.IDENTITY)','str(Vector3i(n,1,2))','str("prefix",x,":",s,"!")',
        'type_convert(x,TYPE_STRING)','type_convert(s,TYPE_FLOAT)','type_convert(s,TYPE_INT)',
        'type_convert(x,TYPE_INT)','type_convert(n,TYPE_BOOL)','type_convert(v,TYPE_BOOL)',
        'type_convert(v,TYPE_VECTOR2I)','type_convert(v,TYPE_VECTOR3)','type_convert(v,TYPE_VECTOR4I)',
        'type_convert(Vector4(1.5,2.5,x,n),TYPE_VECTOR3I)','type_convert(r,TYPE_RECT2I)',
        'type_convert("blue",TYPE_COLOR)','type_convert(n,TYPE_COLOR)','type_convert(a,TYPE_PACKED_BYTE_ARRAY)',
        'type_convert(a,TYPE_PACKED_STRING_ARRAY)','type_convert(a,TYPE_PACKED_FLOAT64_ARRAY)'
    ], [1,1.0,"a1b2"], [-4,-1.375,"3.5"],[0,0.0,""], [12,123.456789,"-01.25"])
    p.script.append('func linked_method(value: int) -> int: return value * 4')
    p.case('callable_factory',['x: int'],'''var c := Callable.create(self,&"linked_method")''',
        ['c.is_valid()', 'c.is_standard()', 'c.get_method()', 'c.call(x)'],[6])


def movement(p):
    p.case('relative_motion',['a: float','b: float','k: float'], '''var outer := Node2D.new()
var middle := Node2D.new()
var leaf := Node2D.new()
outer.add_child(middle)
middle.add_child(leaf)
outer.rotation = 0.2
outer.scale = Vector2(0.8,1.4)
middle.rotation = a
middle.scale = Vector2(2.0,0.5)
middle.position = Vector2(2,-8)
leaf.scale = Vector2(k, 2)
leaf.skew = b
leaf.rotation = 0.4
leaf.position = Vector2(5,10)
leaf.move_local_x(3)
var first := leaf.position
leaf.move_local_y(-2,true)
var second := leaf.position
leaf.move_local_x(-1,true)
leaf.move_local_y(4)
leaf.global_translate(Vector2(-1,3))
leaf.apply_scale(Vector2(0.5,0.25))
var pt := Vector2(8,-4)
var angle := leaf.get_angle_to(pt)
var before := leaf.global_position
leaf.look_at(pt)
var snapshot := [leaf.rotation,leaf.position,leaf.scale,leaf.global_position,leaf.to_local(pt),leaf.to_global(pt),leaf.get_relative_transform_to_parent(leaf),leaf.get_relative_transform_to_parent(middle),leaf.get_relative_transform_to_parent(outer)]
outer.free()''', ['first','second','angle','before','snapshot'],[0.0,0.0,1.0],[0.2,0.1,1.4],[-0.4,-0.2,-0.7],[1.0,-0.5,2.0])


def hashes(p):
    p.case('number_hash', ['n: int','r: float'],'''var v := Vector2(r,n)
var v3 := Vector3(r,n,1)
var color := Color(r,r*0.5,0.25,1)
var items: Array[float] = [1.0,r,2.0]
var dict := {"name": n, 1: [n,42], 2: v}''',[
        'hash(n)', 'hash(r)', 'hash(n<0)', 'hash(null)', 'hash(v)', 'hash(Vector2i(n,2))',
        'hash(v3)', 'hash(Vector3i(n,7,12))', 'hash(Vector4(r,n,r*2.0,1))',
        'hash(Vector4i(n,2,3,4))','hash(color)','hash(Rect2(v,Vector2.ONE))',
        'hash(Rect2i(0,n,2,3))','hash(Quaternion(r,0,1,1))',
        'hash(Transform2D(0,v))','hash([])','hash({})','items.hash()','hash(items)',
        'dict.hash()','hash(dict)','hash([n,[v,7],true,null,"关卡"])',
        'hash(PackedByteArray([1,2,3,4,5,6,7]))','hash(PackedInt32Array([n,9,-3]))',
        'hash(PackedInt64Array([n,4294967296,-4294967297]))',
        'hash(PackedFloat32Array([r,1,2,-3]))','hash(PackedFloat64Array([r,0,2]))',
        'hash(PackedStringArray(["猫","", "X"]))','hash(PackedVector2Array([v]))',
        'hash(PackedVector3Array([v3]))','hash(PackedColorArray([color]))',
        'hash(PackedVector4Array([Vector4(r,n,r*2,0)]))'
    ], [0,0.0],[22,22.0],[-42,-0.125],[2147483647,0.275],[-2147483647,-1.75])
    p.case('path_hash',['s: String'],'''var path := NodePath(s)
var name_key := StringName(s)''',[
        'hash(s)','s.hash()','hash(name_key)','name_key.hash()','hash(path)','path.hash()'
    ],[''],['/'],['.'],['..'],['/root/Main'],['../Cat:position:x'],[':foo:bar'],['关卡/地图:帧:高度'])


GROUPS = [scalars, vectors, colors, strings, containers, callbacks, lifetimes, json_values, conversion, movement, hashes]

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--group', choices=[f.__name__ for f in GROUPS])
    args = parser.parse_args()
    toolcheck()
    probes = Probes()
    for group in GROUPS:
        if not args.group or args.group == group.__name__:
            group(probes)
    (HOME / '.work').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='web-values-', dir=HOME / '.work') as tmp:
        os.environ['GDMINI_TEMP'] = tmp
        probes.run(Path(tmp))

"""Run one real Godot 4.8 scene and compare its event stream with both Web exports."""
import os
import shutil
import tempfile
from copy import deepcopy
from unittest.mock import patch

from p5_shared import HOME, TESTS, Path, compare, replay, save
import cli
from link import link
from registry import manifests
from source import API, STOCK, Unsupported, extract, invoke, read, stage, toolcheck
from spatial_script import Compiler


SCENE = '''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]

[node name="Stage" type="Node2D"]
script = ExtResource("1")
'''

MAIN = '''extends Node2D

signal gate(index: int, payload: String)
var log_rows := []
var amount := 0.0
var points := 0
var word := "abc"
var grid := Vector2i(1, 2)
var box := Rect2(2, 3, 10, 20)
var cell := Rect2i(1, 2, 4, 6)
var direction := Vector3(0, 1, 2)
var voxel := Vector3i(2, -1, 1)
var plane4 := Vector4(1, 2, 3, 4)
var tile4 := Vector4i(1, 2, 3, 4)
var pose := Transform2D.IDENTITY
var local_pose := Transform3D.IDENTITY
var rot := Quaternion.IDENTITY
var normal := Plane(Vector3.UP, 2)
var bounds := AABB(Vector3.ZERO, Vector3.ONE)
var basis3 := Basis.IDENTITY
var path_points := PackedVector2Array([Vector2(2, 4), Vector2(6, 8)])
var heights := PackedFloat32Array([2, 6, 10])
var labels := PackedInt32Array([2, 6, 10])
var natural: Tween

func mark(label: String):
    log_rows.append([label])

func curve(t: float) -> float:
    log_rows.append(["curve", t])
    return t * 0.5

func got_int(value: int):
    log_rows.append(["int", value])

func got_text(value: String):
    log_rows.append(["string", value])

func got_point(value: Vector3):
    log_rows.append(["vec3", value.x, value.y, value.z])

func record_value(value: float, label: String):
    log_rows.append([label, value])

func got_array(value):
    log_rows.append(["array callback", typeof(value)])

func got_packed(value: PackedFloat32Array):
    log_rows.append(["packed callback", typeof(value), value[0]])

func callables():
    var gain := 0.25
    var t := create_tween()
    var prop := t.tween_property(self, "amount", 10.0, 0.5).from(2.0)
    prop.set_custom_interpolator(func(x: float) -> float: return x * gain)
    var method := t.tween_method(record_value.bind("bound method"), 0.0, 4.0, 0.5).set_delay(0.125)
    method.finished.connect(mark.bind("method finished"))
    t.tween_callback(func(): mark("lambda callback"))
    for i in range(4):
        t.custom_step(0.375)
        log_rows.append(["captured lambda", i, amount, prop is PropertyTweener, method is MethodTweener])
    t.kill()

func nested():
    var parent := get_tree().create_tween().bind_node(self).set_loops(2)
    var child := create_tween().set_process_mode(Tween.TWEEN_PROCESS_PHYSICS)
    var snapshot := get_tree().get_processed_tweens()
    child.tween_callback(mark.bind("child call")).set_delay(0.125)
    child.finished.connect(mark.bind("child end"))
    parent.tween_interval(0.125).finished.connect(mark.bind("interval"))
    var sub := parent.tween_subtween(child).set_delay(0.125)
    sub.finished.connect(mark.bind("sub end"))
    parent.tween_callback(mark.bind("after sub"))
    var wait := parent.tween_await(gate).set_timeout(0.25)
    log_rows.append(["classes", parent.get_class(), sub.get_class(), wait.get_class(),
        sub is Tweener, wait is AwaitTweener, parent is Tween])
    wait.finished.connect(mark.bind("wait end"))
    parent.tween_callback(mark.bind("tail"))
    parent.step_finished.connect(func(i): log_rows.append(["step", i]))
    parent.loop_finished.connect(func(i): log_rows.append(["loop", i]))
    parent.finished.connect(mark.bind("parent end"))
    log_rows.append(["snapshot", snapshot.size(), get_tree().get_processed_tweens().size(),
        snapshot.has(child), get_tree().get_processed_tweens().has(child)])
    parent.pause()
    for i in range(14):
        if i == 3 or i == 4:
            gate.emit(i, "signal")
        var ok := parent.custom_step(0.125)
        log_rows.append(["nested", i, ok, parent.get_total_elapsed_time(), parent.get_loops_left(),
            child.get_total_elapsed_time(), child.is_valid(), child.is_running(), parent.is_running()])
    parent.kill()
    log_rows.append(["kill", parent.is_valid(), child.is_valid(), parent.has_tweeners()])

func waits():
    var t := create_tween()
    t.pause()
    t.tween_await(gate).set_timeout(-1).finished.connect(mark.bind("received"))
    t.tween_callback(mark.bind("after signal"))
    t.tween_await(gate).set_timeout(0.0625)
    t.tween_property(self, "amount", 4, 0.25)
    gate.emit(1, "early")
    t.custom_step(0.125)
    gate.emit(2, "now")
    t.custom_step(0.125)
    log_rows.append(["signal consumed", amount])
    t.custom_step(0.125)
    log_rows.append(["timeout carry", amount])
    t.custom_step(0.25)
    log_rows.append(["timeout end", amount, t.get_loops_left()])
    t.kill()

func channels():
    var t := create_tween().set_parallel()
    t.pause()
    t.tween_property(self, ^":position:x", 8, 1).from(0).set_custom_interpolator(curve).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_IN)
    t.tween_property(self, "position:y", -2, 1).as_relative()
    t.tween_property(self, "points", -3.8, 1)
    t.tween_property(self, "word", "xyz123", 1)
    t.tween_property(self, "visible", false, 1)
    t.tween_property(self, "modulate:a", 0.0, 1)
    t.tween_property(self, "grid", Vector2i(-2, 7), 1)
    t.tween_property(self, "box:size:x", 20, 1)
    t.tween_property(self, "box:end:y", 27, 1)
    t.tween_property(self, "cell", Rect2i(2, 3, 9, 1), 1)
    t.tween_property(self, "direction:z", 8, 1)
    t.tween_property(self, "voxel", Vector3i(5, 4, -4), 1)
    t.tween_property(self, "plane4", Vector4(2, 3, 4, 8), 1)
    t.tween_property(self, "tile4:w", 1, 1)
    t.tween_property(self, "pose:origin:y", 8, 1)
    t.tween_property(self, "local_pose:origin", Vector3(8, 4, 2), 1)
    t.tween_property(self, "local_pose:basis:x:x", 3, 1)
    t.tween_property(self, "rot", Quaternion(0, 1, 0, 0), 1)
    t.tween_property(self, "normal", Plane(Vector3.RIGHT, 10), 1)
    t.tween_property(self, "bounds", AABB(Vector3.ONE, Vector3(4, 5, 6)), 1)
    t.tween_property(self, "basis3", Basis.from_scale(Vector3(2, 3, 4)), 1)
    t.tween_property(self, "path_points", PackedVector2Array([Vector2(10, 8), Vector2(14, 10), Vector2(16, 14)]), 1)
    t.tween_property(self, "heights", PackedFloat32Array([10, 20]), 1)
    t.tween_property(self, "labels", PackedInt32Array([5, 1, 9]), 1)
    t.tween_method(got_int, 0, -3.9, 1)
    t.tween_method(got_text, "", "A🌟BC", 1)
    t.tween_method(got_array, PackedFloat32Array([1, 2]), PackedFloat32Array([4, 7]), 1)
    t.tween_method(got_packed, PackedFloat32Array([1, 2]), PackedFloat32Array([4, 7]), 1)
    t.tween_method(got_point, Vector3.ZERO, Vector3(8, 4, 2), 0.75).set_delay(0.25).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT)
    for i in range(4):
        t.custom_step(0.25)
        log_rows.append(["channels", i, position.x, position.y, points, word, visible, modulate.a,
            grid.x, grid.y, box.size.x, box.size.y, cell.position.x, cell.size.y, direction.z,
            voxel.y, voxel.z, plane4.x, plane4.w, tile4.w, pose.origin.y, local_pose.origin.x,
            local_pose.basis.x.x, rot.y, rot.w, normal.normal.x, normal.d, bounds.position.y,
            bounds.size.z, basis3.z.z])
        var last: Vector2 = path_points[2]
        log_rows.append(["packed", i, path_points.size(), last.x, last.y, heights.size(),
            heights[1], heights[heights.size() - 1], labels[0], labels[1], labels[2]])
    t.kill()

func static_values():
    var a: Rect2 = Tween.interpolate_value(Rect2(1, 2, 3, 4), Rect2(2, 4, 6, 8), 0.5, 1.0, 0, 0)
    var b: Vector3i = Tween.interpolate_value(Vector3i.ZERO, Vector3i(3, -3, 5), 0.5, 1.0, 0, 0)
    var c: Transform2D = Tween.interpolate_value(Transform2D.IDENTITY, Transform2D(0, Vector2(8, 2)), 0.5, 1.0, 0, 0)
    var d: Transform3D = Tween.interpolate_value(Transform3D.IDENTITY, Transform3D(Basis.IDENTITY, Vector3(4, 2, 6)), 0.5, 1.0, 0, 0)
    log_rows.append(["static", a.position.x, a.size.y, b.x, b.y, b.z, c.origin.x, d.origin.z,
        Tween.interpolate_value(0, -3, 0.5, 1.0, 0, 0), Tween.interpolate_value(0.0, -3.0, 0.5, 1.0, 0, 0),
        Tween.interpolate_value(true, false, 0.5, 1.0, 0, 0), Tween.interpolate_value("abc", "xyz123", 0.5, 1.0, 0, 0)])

func restart():
    amount = 1
    var t := create_tween()
    var p := t.tween_property(self, "amount", 7, 1)
    amount = 19
    p.from_current()
    t.custom_step(0.5)
    log_rows.append(["captured", amount])
    t.stop()
    t.play()
    t.custom_step(0.25)
    log_rows.append(["restarted", amount, t.get_total_elapsed_time()])
    t.kill()
    var d := create_tween()
    d.tween_property(self, "amount", 2, 1).set_delay(0.25).as_relative()
    amount = 10
    d.custom_step(0.75)
    log_rows.append(["delayed relative", amount])
    d.custom_step(0.5)
    log_rows.append(["relative end", amount])
    d.kill()

func manual() -> Array:
    nested()
    waits()
    channels()
    static_values()
    restart()
    callables()
    return log_rows.duplicate(true)

func schedule():
    log_rows.clear()
    natural = create_tween().set_process_mode(Tween.TWEEN_PROCESS_IDLE).set_ignore_time_scale().set_speed_scale(2)
    var child := create_tween()
    child.tween_interval(0.25)
    child.finished.connect(mark.bind("child"))
    natural.tween_subtween(child)
    natural.tween_await(gate)
    natural.tween_callback(mark.bind("tail"))
    natural.finished.connect(mark.bind("natural"))
    natural.step_finished.connect(func(i): log_rows.append(["scheduled", i]))
    after_finish(natural)

func after_finish(t: Tween):
    await t.finished
    mark("await finished")

func sample(i: int) -> Array:
    if i == 2:
        gate.emit(i, "live")
    var row := [i, natural.is_running(), natural.is_valid(), natural.has_tweeners(),
        get_tree().get_processed_tweens().size(), log_rows.duplicate(true)]
    log_rows.clear()
    return row
'''

LINES = '''
func lines() -> Array:
    var rows := []
    var line := Line2D.new()
    var target := Line2D.new()
    add_child(line)
    add_child(target)
    line.points = PackedVector2Array([Vector2(2, 4), Vector2(6, 8)])
    target.points = PackedVector2Array([Vector2(10, 8), Vector2(14, 10), Vector2(16, 14)])
    var t := create_tween().set_parallel()
    t.tween_property(line, "points", target.points, 1)
    t.tween_property(line, "width", 2.0, 1)
    t.tween_property(line, "default_color:a", 0.0, 1)
    target.clear_points()
    for i in range(4):
        t.custom_step(0.25)
        var p := line.get_point_position(2)
        rows.append([i, line.get_point_count(), p.x, p.y, line.width, line.default_color.a])
    t.kill()
    line.queue_free()
    target.queue_free()
    return rows
'''

SPATIAL = '''
func spatial() -> Array:
    var row := []
    var holder := Node3D.new()
    var pawn := Node3D.new()
    var glow: ShaderMaterial = preload("res://glow.tres")
    add_child(holder)
    holder.add_child(pawn)
    holder.position = Vector3(3, 2, 1)
    var t := create_tween().set_parallel()
    t.pause()
    t.tween_property(pawn, "global_position:x", 13, 1)
    t.tween_property(pawn, "transform:origin:z", 8, 1)
    t.tween_property(pawn, "quaternion", Quaternion(Vector3.UP, PI * 0.5), 1)
    t.tween_property(pawn, "scale", Vector3(2, 3, 4), 1)
    t.tween_property(glow, "shader_parameter/gain", 0.75, 1)
    for i in range(4):
        t.custom_step(0.25)
        row.append([i, pawn.position.x, pawn.position.z, pawn.global_position.z, pawn.quaternion.y,
            pawn.quaternion.w, pawn.scale.y, glow.get_shader_parameter("gain")])
    t.kill()
    holder.free()
    return row
'''

MATERIAL = '''[gd_resource type="ShaderMaterial" format=3]

[sub_resource type="Shader" id="Shader_1"]
code = "shader_type spatial;
uniform float gain = 0.25;
void fragment() { ALBEDO = vec3(gain); }"

[resource]
shader = SubResource("Shader_1")
shader_parameter/gain = 0.25
'''

PROBE = '''extends SceneTree
func _initialize():
    run.call_deferred()

func run():
    var n = load("res://main.tscn").instantiate()
    root.add_child(n)
    var rows = [n.manual()]
    await process_frame
    n.schedule()
    for i in range(7):
        rows.append(n.sample(i))
        await process_frame
    rows.append(n.lines())
    rows.append(n.spatial())
    var out = FileAccess.open("res://.godot/probe.json", FileAccess.WRITE)
    out.store_string(JSON.stringify(rows, "", true, true))
    out.close()
    quit()
'''

DRIVER = '''
const spatial = !pkg.entryNode, game = spatial ? pkg.createGame({}).startGame() : pkg.createGame()
const n = spatial ? game.tree.current_scene : pkg.entryNode(game.tree.root)
const advance = () => spatial ? game.step(0.125) : game.frame(0.125)
const rows = [n.manual()]
n.schedule()
for(let i=0;i<7;i++){rows.push(n.sample(i));advance()}
rows.push(spatial ? n.spatial() : n.lines())
// A dynamically obtained method must not bypass the compiler's path checks.
const indirect = n.create_tween()
let blocked = false
try {
    indirect.tween_property(n, 'position:x', 7, 0.25)
} catch (error) {
    blocked = error instanceof TypeError && error.message.includes('linked tween property')
}
indirect.kill()
if (!blocked) throw Error('unlinked tween path was accepted')
console.log(JSON.stringify(rows))
'''


def prepare(work):
    project = work / 'project'
    project.mkdir()
    shutil.copy(TESTS / 'web_services/project.godot', project)
    (project / 'main.tscn').write_text(SCENE, 'utf8')
    (project / 'main.gd').write_text(MAIN + LINES, 'utf8')
    return project


def add_spatial(project, include_lines=False):
    (project / 'main.gd').write_text(MAIN + (LINES if include_lines else '') + SPATIAL, 'utf8')
    (project / 'glow.tres').write_text(MATERIAL, 'utf8')


def reference(work, project):
    src = work / 'stock'
    stage(project, src)
    add_spatial(src, include_lines=True)
    invoke(STOCK, src, work / 'editor', ['--editor', '--import'])
    (src / 'probe.gd').write_text(PROBE, 'utf8')
    invoke(STOCK, src, work / 'user', ['--fixed-fps', '8', '--script', 'res://probe.gd', '--quit-after', '32'])
    return read(src / '.godot/probe.json')


def api_surface():
    declared = {name: spec for feature in manifests().values() for name, spec in feature['types'].items()}
    methods = signals = 0
    for cls in read(API)['classes']:
        owner = cls['name']
        if owner != 'Tween' and not owner.endswith('Tweener'):
            continue
        spec = declared[owner]
        for method in cls.get('methods', ()):
            if method['name'].startswith('_'):
                continue
            kind = 'statics' if method.get('is_static') else 'methods'
            assert method['name'] in spec.get(kind, '').split(), (owner, method['name'])
            methods += 1
        for signal in cls.get('signals', ()):
            assert signal['name'] in spec.get('signals', '').split(), (owner, signal['name'])
            signals += 1
    print('PASS Godot API declarations for', methods, 'methods and', signals, 'signals')


def rejection_cases(project, raw, trace):
    # Reuse the same Recorder output so both linkers see identical operands.
    Compiler(raw, trace).compile()
    checks = {'__proto__': 'SYMBOL', 'constructor': 'SYMBOL', 'no_such_field': 'MISSING_PROPERTY',
              'position:x:z': 'ANIMATION_PATH', 'visible': 'TWEEN_TYPE', 'dynamic': 'TWEEN_PATH',
              'bad_arity': 'TWEEN_CALLBACK', 'bad_type': 'TWEEN_CALLBACK'}
    for label, expected in checks.items():
        rows = deepcopy(trace)
        events = next(row['events'] for row in rows if row['events'][0].get('function_name') == 'channels')
        call = next(e for e in events if isinstance(e.get('method'), dict)
                    and e['method']['name'] == 'tween_property')
        if label == 'dynamic':
            call['arguments'][1] = call['arguments'][0]
        elif label in ('bad_arity', 'bad_type'):
            getter = next(e for e in events if e.get('name') == 'curve' and e['op'] == 'write_get_named')
            getter['name'] = 'manual' if label == 'bad_arity' else 'got_text'
        else:
            key = call['arguments'][1]
            constant = next(e['constant'] for e in events if e['op'] == 'add_or_get_constant' and e['out'] == key['i'])
            constant['v'] = label
        try:
            issues = link(project, raw, rows)[2]
        except Unsupported as exc:
            issues = [exc.issue]
        assert issues and issues[0]['code'] == expected, ('webgl2', label, issues)
        try:
            Compiler(raw, rows).compile()
        except Unsupported as exc:
            assert exc.issue['code'] == expected, ('webgl3d', label, exc.issue)
        else:
            raise AssertionError(('webgl3d', label, 'accepted'))
    print('PASS', len(checks), 'invalid paths, types and callbacks rejected by both linkers')


def run(work):
    api_surface()
    project = prepare(work)
    expected = reference(work, project)
    save(work / 'expected.json', expected)
    recorded = []

    def capture(*args, **kwargs):
        result = extract(*args, **kwargs)
        recorded.append(result[:2])
        return result

    for renderer in ('webgl2', 'webgl3d'):
        if renderer == 'webgl3d':
            add_spatial(project)
        dest = work / renderer
        with patch.object(cli, 'extract', capture):
            result = cli.project_build(project, dest, 'module', renderer=renderer, single_package=True)
        assert result['status'] == 'built', result.get('issues', result)
        rows = replay(dest / 'payload/game.mjs', DRIVER)
        extra = expected[-1] if renderer == 'webgl3d' else expected[-2]
        compare(rows, expected[:-2] + [extra], renderer, tolerance=2e-6)
        print('PASS', renderer, len(rows[0]), 'manual events, 7 SceneTree frames',
              'and 4 Node3D + shader samples' if renderer == 'webgl3d' else 'and 4 Line2D samples')
        if renderer == 'webgl2':
            rejection_cases(project, *recorded[0])


if __name__ == '__main__':
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='web-tweens-', dir=HOME / '.work') as folder:
        os.environ['GDMINI_TEMP'] = folder
        run(Path(folder))

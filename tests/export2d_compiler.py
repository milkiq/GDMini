"""Compare exported 2D script semantics against the pinned Godot executable."""
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
import sys
from p5_shared import HOME,compare,compile_case,link,oracle,replay,save
from source import Unsupported


PROJECT = {
    'project.godot': '''config_version=5
[application]
run/main_scene="res://root.tscn"
[rendering]
renderer/rendering_method="gl_compatibility"
''',
    'root.tscn': '''[gd_scene format=3]
[ext_resource type="Script" path="res://root.gd" id="1"]
[node name="Root" type="Node"]
script = ExtResource("1")
''',
    'token.gd': '''class_name ProbeToken
extends RefCounted
''',
    'items.gd': '''class_name ProbeItems
extends RefCounted

class Left:
    var x := 1

class Right:
    var x := 9

static var _texture: Texture2D
static var _calls: int = 0

static func tick() -> int:
    if _texture == null:
        _calls += 1
    return _calls

static func left() -> Array[Left]:
    var result: Array[Left] = []
    result.append(Left.new())
    return result

static func right() -> Array[Right]:
    var result: Array[Right] = []
    result.append(Right.new())
    return result

static func twice(value: int) -> int:
    return value * 2
''',
    'root.gd': '''extends Node

const POINTS = {&"top": [Vector3(1, 2, 3), Vector3(4, 5, 6)], &"other": [Vector3.ZERO]}
const WEIGHTS = [0.1, 0.2, 0.3]
const COLORS = [Color.RED, Color.GREEN, Color.BLUE]
var _left: Array[ProbeItems.Left] = []
var _right: Array[ProbeItems.Right] = []

func _scaled(fn: Callable, n: int = 2, bonus: int = 7) -> int:
    return int(fn.call(n)) + bonus

func _read_call(fn: Callable) -> int:
    return int(fn.call())

func probe(key: int, scale: float, enabled: bool, text: String, axis: int) -> Array:
    var weights := PackedFloat32Array(WEIGHTS)
    weights.resize(5)
    weights[-1] = scale
    weights.append_array([1.1, 2.2])
    var copy := weights.duplicate()
    copy[0] = scale
    var sum := 0.0
    for value: float in weights:
        sum += value
    var vectors := PackedVector2Array([Vector2(2, 3)])
    vectors.resize(2)
    vectors.append(Vector2(3, 4))
    vectors[0] = vectors[0] + Vector2.ONE
    var total := Vector2.ZERO
    for point in vectors:
        total += point
    var indexes := PackedInt32Array([1, 2, 3])
    indexes.append_array(indexes.slice(-2))
    var positions: Array[Vector3] = []
    positions.resize(1)
    var which := &"top" if enabled else &"other"
    var pos: Vector3 = POINTS[which][0]
    pos[axis] = scale
    positions.append(pos)
    _left = ProbeItems.left()
    _right = ProbeItems.right()
    var count := 0
    for item in _left:
        count += item.x
    for item in _right:
        count += item.x
    var a := ProbeToken.new()
    var b := ProbeToken.new()
    var lookup: Dictionary[ProbeToken, int] = {}
    lookup[a] = 3
    lookup[b] = 5
    var snapshot := lookup.duplicate()
    lookup.erase(a)
    var joined := {"x": 1}
    joined.merge({"x": 2, "y": 3})
    var seq := range(1, 5, 2)
    var positive := seq.all(func(x: int) -> bool: return x > 0)
    var last: int = seq.pop_at(-1)
    for i: int in [2, 4]:
        count += i
    var name := StringName(text)
    var c := Color(0.25, 0.5, 1.0) * Color(0.5, 0.25, 0.5)
    var tint := c.lerp(Color.WHITE, scale)
    var colors := PackedColorArray(COLORS)
    colors.resize(4)
    colors[-1] = tint
    var swatches := Array(colors)
    colors.append(Color.BLACK)
    var cap := total.limit_length(2.0)
    var read := _scaled.bind(ProbeItems.twice, 4)
    var rng := RandomNumberGenerator.new()
    rng.seed = key
    return [
        [weights.size(), weights[0], copy[0], weights[-1], weights[3], sum, typeof(copy)],
        [vectors.size(), total.x, total.y, cap.x, cap.y, indexes[-2], indexes.size()],
        [positions[0].x, positions.back().x, pos.y, pos.z, pos[axis], POINTS[which][0].z],
        [count, _left[0].x, _right[0].x, ProbeItems.tick(), snapshot[a], lookup.has(a), lookup[b]],
        [joined["x"], joined["y"], positive, last, seq.back(), _read_call(read)],
        [smoothstep(0.0, 1.0, scale), move_toward(1.0, -2.0, scale), fposmod(-scale, 1.0),
         posmod(-7, 3), wrapf(scale, -1.0, 1.0), snappedf(scale, 0.25), roundf(-scale), ceili(scale)],
        [int(enabled), float(enabled), int(text), name.begins_with("1"), "dir".path_join(text).get_file(), tint.r, tint.g],
        [rng.randi(), rng.randf(), rng.randf_range(-3.0, 9.0), rng.randi_range(2, 5), rng.randi()],
        [colors.size(), colors[2].b, colors[3].r, typeof(colors), swatches.size(), typeof(swatches)]
    ]
''',
}

DRIVER = '''extends SceneTree
func _initialize():
    call_deferred("run")
func run():
    var n = load("res://root.tscn").instantiate()
    root.add_child(n)
    var rows = [n.probe(7, 0.375, true, "123", 2), n.probe(-7, 1.5, false, "42", 0)]
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows, "", false, true))
    quit()
'''
REPLAY = '''
const n=pkg.entryNode(pkg.createGame().tree.root)
const rows=[n.probe(7,0.375,true,"123",2),n.probe(-7,1.5,false,"42",0)]
const other=pkg.entryNode(pkg.createGame().tree.root)
if(other.probe(7,0.375,true,"123",2)[3][3]!==1)throw Error("Static slot shared by two games")
console.log(JSON.stringify(rows))
'''


def run(dest):
    with TemporaryDirectory(dir=HOME/'.work') as d:
        project=Path(d)
        for file,text in PROJECT.items():(project/file).write_text(text,encoding='utf8')
        module,ir,raw,trace=compile_case(project,dest)
        expected=oracle(project,DRIVER)
        got=replay(module,REPLAY)
        save(dest/'official.json',expected)
        save(dest/'js.json',got)
        compare(got,expected,tolerance=1e-6)
        assert got[0][7]==expected[0][7] and got[1][7]==expected[1][7]
        features={f['id'] for f in ir['features']}
        assert {'packed_values','random_generator','vector3_values','array_callbacks'}<=features
        assert 'navigation' not in features
        rejected={}
        def reject(name,code,select,change):
            records=deepcopy(trace)
            change(next(e for row in records for e in row['events'] if select(e)))
            try:issues=link(project,deepcopy(raw),records)[2]
            except Unsupported as error:issues=[error.issue]
            assert any(issue['code']==code for issue in issues),(name,issues)
            rejected[name]=code
        reject('static slot','STATIC_SLOT',lambda e:e['op']=='write_get_static_variable',lambda e:e.update(index=999))
        reject('unknown class','COLLECTION_TYPE',lambda e:e.get('constant',{}).get('qualified')=='ProbeItems::Left',
               lambda e:e['constant'].update(qualified='ProbeItems::Unknown'))
        reject('packed write','COLLECTION_VALUE',lambda e:e['op']=='write_set' and e['target']['t']=='PackedFloat32Array',
               lambda e:e['source'].update(t='String'))
        reject('invalid Vector3','LITERAL',lambda e:e.get('constant',{}).get('t')=='Dictionary' and
               e['constant']['v'][0][0].get('v')=='top',lambda e:e['constant']['v'][0][1]['v'][0].update(v=[1.0,2.0]))
        save(dest/'summary.json',dict(status='pass',rows=len(got),rejected=rejected))
        print('PASS',len(got),'Godot/JS comparisons and',len(rejected),'guards')


if __name__=='__main__':run(Path(sys.argv[1]).resolve())

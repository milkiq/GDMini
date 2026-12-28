"""NavigationMeshSourceGeometryData2D resource and script data against stock Godot 4.8."""
from copy import deepcopy
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from rigid2d import build_payload, link, source
from p5_shared import compare, replay


PROJECT = '''config_version=5
[application]
config/name="Navigation source data"
run/main_scene="res://main.tscn"
config/features=PackedStringArray("4.8", "GL Compatibility")
[rendering]
renderer/rendering_method="gl_compatibility"
'''
SCENE = '''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[node name="Stage" type="Node2D"]
script = ExtResource("1")
'''
DATA = '''[gd_resource type="NavigationMeshSourceGeometryData2D" format=3]
[resource]
traversable_outlines = Array[PackedVector2Array]([PackedVector2Array(10,9, 11,15, 17,13)])
obstruction_outlines = Array[PackedVector2Array]([PackedVector2Array(-6,7, -8,2)])
projected_obstructions = [{"version": 1, "vertices": PackedFloat32Array(-2,-5, 5,14), "carve": true}]
'''
SCRIPT = '''extends Node2D
const STORED := preload("res://source.tres")
var reports: Array = []

func sample(data: NavigationMeshSourceGeometryData2D):
    var rect := data.get_bounds()
    var walks := data.get_traversable_outlines()
    var blocks := data.get_obstruction_outlines()
    var projected := data.get_projected_obstructions()
    reports.append([data.has_data(), walks.size(), blocks.size(), projected.size(),
        rect.position.x, rect.position.y, rect.size.x, rect.size.y, data.get_bounds() == rect])

func _ready():
    var data := NavigationMeshSourceGeometryData2D.new()
    var a := PackedVector2Array([Vector2(1,2), Vector2(3,4)])
    var b := PackedVector2Array([Vector2(-1,5), Vector2(7,8)])
    var c := PackedVector2Array([Vector2(2,9), Vector2(3,6)])
    sample(data)
    data.add_traversable_outline(PackedVector2Array([Vector2(0,0)]))
    data.add_obstruction_outline(b)
    data.add_projected_obstruction(a, true)
    sample(data)
    var row: Dictionary = data.projected_obstructions[0]
    var flat: PackedFloat32Array = row["vertices"]
    reports.append([row["version"], row["carve"], typeof(flat), flat.size(), flat[0], flat[3]])
    row["carve"] = false
    flat[0] = -100.0
    data.add_traversable_outline(a)
    a[0] = Vector2(-200,40)
    sample(data)
    var fresh: Dictionary = data.get_projected_obstructions()[0]
    var saved: PackedFloat32Array = fresh["vertices"]
    reports.append([fresh["carve"], saved[0]])
    data.clear_projected_obstructions()
    sample(data)
    data.append_traversable_outlines([b,c])
    data.append_obstruction_outlines([c])
    sample(data)
    var walks := data.get_traversable_outlines()
    var walls := data.get_obstruction_outlines()
    reports.append([walks.get_typed_builtin(), walks[0].size(), walks[1].size(), walks[2].size(),
        walks[1][0].y, walls[0].size(), walls[1].size()])
    data.set_traversable_outlines([b,c])
    data.set_obstruction_outlines([a])
    data.set_projected_obstructions([{"version":1,"vertices":PackedFloat32Array([-2.5,-12.0,5.0,20.0]),"carve":false}])
    sample(data)
    data.traversable_outlines = [PackedVector2Array()]
    data.obstruction_outlines = []
    data.projected_obstructions = []
    sample(data)
    data.clear()
    sample(STORED)
    data.merge(STORED)
    data.merge(data)
    sample(data)
    data.clear()
    data.append_traversable_outlines([b,c])
    data.append_obstruction_outlines([a,c])
    sample(data)
    data.clear()
    sample(data)
'''


def fixture(project, script=SCRIPT):
    project.mkdir()
    for name, data in {'project.godot': PROJECT, 'main.tscn': SCENE,
                       'source.tres': DATA, 'main.gd': script}.items():
        (project / name).write_text(data, 'utf8')


def native(folder):
    project = folder / 'native'
    fixture(project, script=SCRIPT + '''
    print("SOURCE2D=", JSON.stringify(reports))
    get_tree().quit()
''')
    result = source.invoke(source.STOCK, project, folder / 'profile', ['--quit-after', '3'])
    rows = json.loads(next(line[9:] for line in result.splitlines() if line.startswith('SOURCE2D=')))
    assert len(rows) == 14 and rows[1][:4] == [False, 0, 1, 1]
    assert rows[7] == [35, 2, 2, 0, 9, 2, 0]
    assert rows[11] == [True, 2, 2, 2, -8, -5, 25, 20, True]
    return rows


DRIVER = '''
const stage=pkg.instantiateScene(),room=pkg.entryNode(stage),game=pkg.createGame(stage)
console.log(JSON.stringify(room.reports))
'''


def invalid(project, raw, trace):
    for name, value in [('traversable', [[[0, 1, 2]]]), ('projected', [{'vertices': [1], 'carve': 2}])]:
        broken = deepcopy(raw)
        broken['catalog']['res://source.tres'][name] = value
        try:
            _, _, issues = link(project, broken, trace)
        except source.Unsupported as error:
            issues = [error.issue]
        assert any(row['code'] == 'NAVIGATION_GEOMETRY' for row in issues), issues


def check(folder):
    project = folder / 'project'
    fixture(project)
    expected = native(folder)
    raw, trace, issues = source.extract(project)
    assert not issues, issues
    invalid(project, raw, trace)
    ir, files, issues = link(project, raw, trace)
    assert not issues, issues
    features = {f['id'] for f in ir['features'] if f['id'].startswith('navigation')}
    assert features == {'navigation_geometry'}, features
    dest = folder / 'module'
    dest.mkdir()
    build_payload(dest, 'module', ir, files)
    modules = source.read(dest / 'report/modules.json')
    assert 'dist/navigation-geometry.js' in modules
    assert not any('dist/' + name + '.js' in modules for name in ('navigation', 'navigation-map', 'navigation-query'))
    compare(replay(dest / 'payload/game.mjs', DRIVER), expected)
    print('PASS', len(expected), 'Godot geometry data records, two invalid inputs and navigation trimming')


if __name__ == '__main__':
    source.toolcheck()
    base = source.HOME / '.work'
    base.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='navigation-geometry-', dir=base) as folder:
        check(Path(folder))

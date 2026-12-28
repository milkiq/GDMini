"""Check TileSet scene collections, deferred creation and compatibility TileMap ownership."""
from copy import deepcopy
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from rigid2d import build_payload, link, project_build, source
from p5_shared import compare, replay


PROJECT = '''config_version=5
[application]
config/name="Scene tiles"
run/main_scene="res://main.tscn"
config/features=PackedStringArray("4.8", "GL Compatibility")
[rendering]
renderer/rendering_method="gl_compatibility"
'''
TOKEN = '''[gd_scene format=3]
[ext_resource type="Script" path="res://token.gd" id="1"]
[node name="Token" type="Node2D"]
position = Vector2(2,3)
scale = Vector2(2,1)
script = ExtResource("1")
'''
MARKER = '''[gd_scene format=3]
[node name="Marker" type="Node2D"]
position = Vector2(-4,5)
rotation = 0.25
[node name="Socket" type="Node2D" parent="."]
position = Vector2(2,3)
'''
COLLECTION = '''[gd_resource type="TileSetScenesCollectionSource" format=3]
[ext_resource type="PackedScene" path="res://token.tscn" id="1"]
[ext_resource type="PackedScene" path="res://marker.tscn" id="2"]
[resource]
scenes/4/scene = ExtResource("2")
scenes/4/display_placeholder = true
scenes/1/scene = ExtResource("1")
'''
TILES = '''[gd_resource type="TileSet" format=3]
[ext_resource type="TileSetScenesCollectionSource" path="res://collection.tres" id="1"]
[resource]
tile_size = Vector2i(12,18)
sources/3 = ExtResource("1")
'''
SCENE = '''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[ext_resource type="TileSet" path="res://tiles.tres" id="2"]
[node name="Stage" type="Node2D"]
script = ExtResource("1")
[node name="Board" type="TileMapLayer" parent="."]
tile_set = ExtResource("2")
tile_map_data = PackedByteArray(0,0, 1,0,2,0, 3,0, 0,0,0,0, 1,80)
[node name="Old" type="TileMap" parent="."]
tile_set = ExtResource("2")
format = 2
layer_0/name = "Base"
layer_0/tile_data = PackedInt32Array(65535,3,262144)
'''
SCRIPT = '''extends Node2D
@onready var board: TileMapLayer = $Board
@onready var old: TileMap = $Old
var reports: Array = []
var tick := 0
var pool: TileSetScenesCollectionSource
var token: PackedScene
var marker: PackedScene
var cell := Vector2i(1,2)

func sample(parent: Node, kind: int):
    var count := parent.get_child_count()
    if count == 0:
        reports.append([tick, kind, count])
        return
    var child := parent.get_child(count-1) as Node2D
    var basis := child.transform
    reports.append([tick, kind, count, parent.get_child(0).is_queued_for_deletion(), child.get_parent() == parent,
        child.get_child_count(), child.position.x, child.position.y, basis.x.x, basis.x.y, basis.y.x, basis.y.y])

func _ready():
    pool = board.tile_set.get_source(3) as TileSetScenesCollectionSource
    token = pool.get_scene_tile_scene(1)
    marker = pool.get_scene_tile_scene(4)
    reports.append([board.get_child_count(), old.get_child_count(), pool.get_tiles_count(),
        pool.get_scene_tiles_count(), pool.get_scene_tile_id(0), pool.get_scene_tile_id(1),
        pool.get_next_scene_tile_id(), pool.get_scene_tile_display_placeholder(4),
        pool.has_scene_tile_id(20481), pool.has_alternative_tile(Vector2i.ZERO,20481),
        pool.get_scene_tile_scene(20481) == token, pool.get_alternative_tiles_count(Vector2i.ZERO),
        pool.get_alternative_tile_id(Vector2i.ZERO,1), pool.has_tile(Vector2i.ZERO),
        board.get_cell_tile_data(cell) == null, old.get_cell_tile_data(0, Vector2i(-1,0)) == null])
    board.update_internals()
    old.update_internals()
    sample(board, 1)
    sample(old, 2)

func _physics_process(_delta: float):
    tick += 1
    sample(board, 1)
    sample(old, 2)
    if tick == 1:
        board.set_cell(cell, 3, Vector2i.ZERO, 4)
        sample(board, 3)
        board.update_internals()
        board.set_cell(cell, 3, Vector2i.ZERO, 4)
        board.update_internals()
        sample(board, 4)
        old.erase_cell(0, Vector2i(-1,0))
        old.update_internals()
        sample(old, 5)
    if tick == 2:
        board.enabled = false
        old.set_cell(0, Vector2i(0,0), 3, Vector2i.ZERO, 8193)
    if tick == 3:
        board.enabled = true
        old.set_layer_enabled(0, false)
    if tick == 4:
        pool.set_scene_tile_scene(4, token)
        old.set_layer_enabled(0, true)
    if tick == 5:
        pool.remove_scene_tile(4)
        board.fix_invalid_tiles()
        reports.append([tick, board.get_used_cells().size(), pool.has_scene_tile_id(4)])
        old.clear()
    if tick == 6:
        var fresh := TileSet.new()
        var scenes := TileSetScenesCollectionSource.new()
        fresh.tile_size = Vector2i(10,20)
        var id := scenes.create_scene_tile(marker)
        scenes.set_scene_tile_id(id, 5)
        scenes.set_scene_tile_display_placeholder(5, true)
        var sid := fresh.add_source(scenes, 7)
        fresh.set_source_id(sid, 8)
        reports.append([id, scenes.get_next_scene_tile_id(), scenes.get_scene_tile_id(0),
            scenes.get_scene_tile_display_placeholder(5), sid, fresh.get_source_id(0), fresh.get_next_source_id()])
        board.tile_set = fresh
        board.set_cell(Vector2i(-1,-2), 8, Vector2i.ZERO, 4101)
    if tick == 7:
        board.tile_set.remove_source(8)
        board.update_internals()
        sample(board, 6)
        board.clear()
'''


def fixture(project, script=SCRIPT):
    project.mkdir()
    for name, data in {
        'project.godot': PROJECT, 'main.gd': script, 'main.tscn': SCENE, 'tiles.tres': TILES,
        'collection.tres': COLLECTION, 'marker.tscn': MARKER, 'token.tscn': TOKEN,
        'token.gd': 'extends Node2D\nfunc _ready():\n    position += Vector2(1,2)\n'
    }.items():
        (project / name).write_text(data, 'utf8')


def native(folder):
    project = folder / 'native'
    fixture(project, script=SCRIPT + '''
    if tick == 8:
        print("TILES=",JSON.stringify(reports))
        get_tree().quit()
''')
    log = source.invoke(source.STOCK, project, folder / 'profile', ['--fixed-fps', '60', '--quit-after', '12'])
    records = json.loads(next(line[6:] for line in log.splitlines() if line.startswith('TILES=')))
    assert len(records) == 25 and records[0][:2] == [0, 0]
    assert records[1][6:8] == [16, 49] and records[2][6:8] == [-10, 14]
    assert records[6][:4] == [1, 4, 2, True] and records[22][:4] == [7, 6, 1, True]
    return records


DRIVER = '''
const stage=pkg.instantiateScene(),room=pkg.entryNode(stage),game=pkg.createGame(stage)
for(let i=0;i<8;i++)game.tree.physicsStep()
console.log(JSON.stringify(room.reports))
'''


def invalid(project, raw, trace):
    for code in ('TILE_SCENE_ID', 'TILE_CELL', 'TILE_SCENE_ROOT', 'TILE_SCENE_CYCLE'):
        broken = deepcopy(raw)
        pool = broken['catalog']['res://collection.tres']
        scenes = broken['scenes']
        if code == 'TILE_SCENE_ID':
            pool['scenes'][0]['id'] = 4096
        elif code == 'TILE_CELL':
            layer = scenes['res://main.tscn']['nodes'][1]
            dict(layer['props'])['tile_map_data']['v']['runs'][4] = 1
        elif code == 'TILE_SCENE_ROOT':
            scenes['res://marker.tscn']['nodes'][0].update(type='Node', props=[])
        else:
            pool['scenes'][1]['scene'] = 'res://main.tscn'
            pool['dependencies'] = ['res://main.tscn', 'res://token.tscn']
        try:
            _, _, errors = link(project, broken, trace)
        except source.Unsupported as err:
            errors = [err.issue]
        assert any(e['code'] == code for e in errors), (code, errors)


def check(folder):
    project = folder / 'project'
    fixture(project)
    expected = native(folder)
    raw, trace, errors = source.extract(project)
    assert not errors, errors
    pool = raw['catalog']['res://collection.tres']
    assert pool['dependencies'] == ['res://marker.tscn', 'res://token.tscn']
    assert 'res://token.gd' in raw['scripts']
    invalid(project, raw, trace)
    ir, files, errors = link(project, raw, trace)
    assert not errors, errors
    ids = {item['id'] for item in ir['features']}
    assert {'tile_scenes', 'tiles', 'tilemap', 'resource_changed'} <= ids, ids
    dest = folder / 'web'
    dest.mkdir()
    build_payload(dest, 'module', ir, files, renderer='webgl2')
    assert 'dist/tile-scenes.js' in source.read(dest / 'report/modules.json')
    compare(replay(dest / 'payload/game.mjs', DRIVER), expected, tolerance=.0002)
    print('PASS', len(expected), 'scene tile records and four invalid combinations')
    small = folder / 'plain'
    small.mkdir()
    (small / 'project.godot').write_text(PROJECT, 'utf8')
    (small / 'main.tscn').write_text('''[gd_scene format=3]
[sub_resource type="TileSet" id="set"]
tile_size = Vector2i(12,18)
[node name="Board" type="TileMapLayer"]
tile_set = SubResource("set")
''', 'utf8')
    result = project_build(small, folder / 'trimmed', 'wechat')
    assert result['status'] == 'built', result['issues']
    assert 'dist/tile-scenes.js' not in result['modules']
    print('PASS ordinary TileMapLayer excludes scene instantiation')


if __name__ == '__main__':
    source.toolcheck()
    base = source.HOME / '.work'
    base.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='tile-scenes-', dir=base) as folder:
        check(Path(folder))

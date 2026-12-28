"""Compare Godot 4.8 TileMap scenes with the exported 2D module."""
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
import os
import shutil

from p5_shared import HOME, TESTS, build_payload, compare, extract, link, oracle, read, replay
from p6_script_profile import profile_program
from registry import Registry


BASE = '''[gd_scene format=3]
[ext_resource type="TileSet" path="res://tiles.tres" id="1"]
[node name="Board" type="TileMap"]
texture_filter = 1
position = Vector2(24, 12)
tile_set = ExtResource("1")
rendering_quadrant_size = 2
format = 2
layer_0/name = "Land"
layer_0/tile_data = PackedInt32Array(131071, 65543, 1, 1, 12, 0, 0, 7, 268500992, 2, 7, 0, 3, 7, 0)
layer_1/name = "Water"
layer_1/modulate = Color(1, 0.5, 0.25, 0.75)
layer_1/tile_data = PackedInt32Array(131073, 65549, 0, 131072, 7, 536870912)
layer_2/name = "Hidden"
layer_2/enabled = false
'''
MAIN = '''[gd_scene format=3]
[ext_resource type="PackedScene" path="res://base.tscn" id="1"]
[ext_resource type="Script" path="res://board.gd" id="2"]
[ext_resource type="Script" path="res://modern.gd" id="3"]
[node name="Board" instance=ExtResource("1")]
layer_1/z_index = -2
layer_2/tile_data = PackedInt32Array(-65539, 7, 1879048192)
script = ExtResource("2")
[node name="Modern" type="TileMapLayer" parent="."]
script = ExtResource("3")
'''
MODERN = '''extends TileMapLayer
func width_of(target: Node2D) -> int:
    if target is TileMap or target.is_class("TileMapLayer"):
        var bounds: Rect2i = target.get_used_rect()
        return bounds.size.x
    return -1

func legacy(target: Node2D) -> bool:
    return target is TileMap
'''
BOARD = '''extends TileMap
var changes := 0
func count_change():
    changes += 1

func snapshot() -> Array:
    var box := get_used_rect()
    var tint := get_layer_modulate(1)
    var cells := get_used_cells(0)
    var data := get_cell_tile_data(0, cells[0], true)
    var p := map_to_local(cells[0])
    var q := local_to_map(Vector2(-12.01, 24))
    var uv := get_cell_atlas_coords(0, cells[0], true)
    return [[get_class(), get_child_count(), get_child_count(true), get_child(0, true).get_class(),
        get_layers_count(), get_layer_name(0), get_layer_name(-1), is_layer_enabled(-1),
        get_layer_z_index(1), tint.g, tint.a, get_rendering_quadrant_size(), tile_set == get_tileset()],
        [box.position.x, box.position.y, box.size.x, box.size.y, p.x, p.y, q.x, q.y],
        [cells.size(), cells[0].x, cells[1].x, get_used_cells_by_id(0, 7, Vector2i.ZERO, 0).size(),
        get_cell_source_id(0, cells[1], true), uv.x, uv.y, data.get_custom_data("kind"),
        get_cell_alternative_tile(0, Vector2i.ZERO, true), is_cell_flipped_h(0, Vector2i.ZERO),
        is_cell_flipped_v(1, Vector2i(0, 2)), is_cell_transposed(-1, Vector2i(-3, -2)),
        get_cell_tile_data(1, Vector2i.ZERO) == null, get_cell_source_id(1, Vector2i.ZERO)]]

func body(cell: Vector2i) -> Array:
    var query := PhysicsPointQueryParameters2D.new()
    query.position = to_global(map_to_local(cell) + Vector2(0, 0.25))
    query.collision_mask = 8
    var hits := get_world_2d().direct_space_state.intersect_point(query, 1)
    if hits.is_empty():
        return []
    var id: RID = hits[0].rid
    var coords := get_coords_for_body_rid(id)
    return [hits[0].collider == self, get_layer_for_body_rid(id), coords.x, coords.y]

func bodies() -> Array:
    return [body(Vector2i(-1, 1)), body(Vector2i(1, 2))]

func edit() -> Array:
    changed.connect(count_change)
    var cells: Array[Vector2i] = [Vector2i(2, 0), Vector2i(3, 0)]
    var pat := get_pattern(0, cells)
    var dest := Vector2i(4, 2)
    var side := get_neighbor_cell(dest, TileSet.CELL_NEIGHBOR_RIGHT_SIDE)
    add_layer(-1)
    set_layer_name(-1, "Paint")
    set_layer_z_index(-1, 2)
    set_layer_modulate(-1, Color(0.5, 1, 1))
    set_pattern(-1, dest, pat)
    move_layer(3, 1)
    erase_cell(1, dest)
    set_cell(1, dest, 7, Vector2i.ZERO, 4096)
    var result := [get_layer_name(1), get_layer_name(2), get_cell_source_id(1, side),
        map_pattern(dest, Vector2i.RIGHT, pat) == side, get_surrounding_cells(side).size(),
        get_used_cells(1)[0].x, get_used_cells_by_id(1).size(), changes]
    set_cell(1, dest)
    clear_layer(0)
    remove_layer(2)
    set_layer_enabled(-1, true)
    clear_layer(-1)
    update_internals()
    result.append([get_layers_count(), get_used_rect().position.x, get_used_rect().size.x,
        get_cell_source_id(1, dest), is_layer_enabled(2), changes])
    var fresh := TileMap.new()
    fresh.set_tileset(tile_set)
    fresh.set_cell(0, Vector2i.ZERO, 7, Vector2i.ZERO)
    result.append([fresh.get_layer_name(0), fresh.get_used_rect().size.x, fresh.get_tileset() == tile_set])
    fresh.add_layer(0)
    fresh.set_layer_y_sort_origin(0, -8)
    fresh.set_layer_navigation_enabled(0, false)
    fresh.move_layer(0, 2)
    result.append([fresh.get_layer_name(1), fresh.get_layer_y_sort_origin(-1), fresh.is_layer_navigation_enabled(1)])
    fresh.clear()
    fresh.remove_layer(1)
    fresh.remove_layer(0)
    result.append([fresh.get_layers_count(), fresh.get_used_rect().size.x, fresh.map_to_local(Vector2i(2, -1)).y])
    fresh.free()
    return result
'''
PROBE = '''extends SceneTree
func _initialize():
    run.call_deferred()
func run():
    var n = load("res://main.tscn").instantiate()
    root.add_child(n)
    await physics_frame
    await physics_frame
    var m = n.get_node("Modern")
    var rows = [n.snapshot(), n.bodies(), [m.width_of(n), m.width_of(m), m.legacy(n), m.legacy(m)], n.edit()]
    FileAccess.open("res://.godot/probe.json", FileAccess.WRITE).store_string(JSON.stringify(rows))
    quit()
'''
DRIVER = '''
const game=pkg.createGame(), n=pkg.entryNode(game.tree.root), m=n.get_node("Modern")
game.tree.physicsStep()
game.tree.physicsStep()
function draws(){
  return game.renderer.collect(game.tree.root).map(c=>[c.texture.source,c.offset.x,c.offset.y,
    c.flipH,c.flipV,c.tint?.r,c.tint?.g,c.tint?.a,c.sampling,c.transform])
}
const before=draws()
game.tree.process(.6)
const later=draws()
const rows=[n.snapshot(),n.bodies(),[m.width_of(n),m.width_of(m),m.legacy(n),m.legacy(m)],n.edit()]
console.log(JSON.stringify({rows,before,later,after:draws()}))
'''


def controls(project, raw, events, work):
    for prop, value, code in (
        ('format', 1, 'TILEMAP_FORMAT'), ('layer_0/z_index', 4097, 'TILEMAP_LAYER'),
        ('layer_4096/name', 'Overflow', 'TILEMAP_LAYER'), ('gdmini_tilemap', [], 'TILEMAP_LAYER'),
        ('collision_animatable', True, 'TILEMAP_COLLISION'), ('layer_1/y_sort_enabled', True, 'TILEMAP_Y_SORT'),
        ('layer_0/tile_data', {'k': 'Data', 'v': {'runs': [0, 0, 1, 999, 0, 0, 0]}}, 'TILE_CELL'),
        ('layer_0/tile_data', {'k': 'Data', 'v': {'runs': [0]}}, 'TILE_DATA')):
        bad = deepcopy(raw)
        bad['scenes']['res://main.tscn']['nodes'][0]['props'].append([prop, value])
        assert code in {issue['code'] for issue in link(project, bad, events)[2]}, prop

    # Reuse the exact compiler records for a migrated, layer-only program.
    # The guarded union still works. An independent legacy probe is rejected.
    small = deepcopy(raw)
    entry = 'res://main.tscn'
    small['scenes'] = {entry: dict(nodes=[dict(name='Modern', path='.', type='TileMapLayer',
                                               script='res://modern.gd', props=[])], connections=[])}
    small['scripts'].pop('res://board.gd')
    small['catalog'], small['textures'] = {}, {}
    small['resourceScope'] = dict(version=1, resources=[entry], includeLinked=False, dynamicMethods=[])
    records = [row for row in events if row['path'] == 'res://modern.gd']
    for case in ('legacy', 'width_of', 'mixed'):
        mixed = case == 'mixed'
        if mixed:
            # A serialized child alone makes both sides of the union live.
            small['scenes'][entry]['nodes'].append(dict(name='Old', path='./Old', type='TileMap', props=[]))
        methods = ('legacy', 'width_of') if mixed else (case,)
        scene, selected = profile_program(deepcopy(small), deepcopy(records), Registry(), methods)
        ir, files, issues = link(project, scene, selected)
        if case == 'legacy':
            assert any(issue['code'] == 'TYPE_TEST' for issue in issues), issues
            continue
        assert not issues and ('tilemap' in {f['id'] for f in ir['features']}) == mixed, issues
        dest = work / case
        dest.mkdir()
        build_payload(dest, 'module' if mixed else 'wechat', ir, files)
        modules = read(dest / 'report/modules.json')
        assert ('dist/tilemap.js' in modules) == mixed
        for name in ('tile-animation', 'tile-pattern', 'tile-details', 'tile-surface', 'physics-space'):
            assert 'dist/' + name + '.js' not in modules, name
        if mixed:
            compare(replay(dest / 'payload/game.mjs', '''
                const n=pkg.entryNode(pkg.createGame().tree.root), o=n.get_node("Old")
                console.log(JSON.stringify([n.legacy(o),n.legacy(n),n.width_of(o),n.width_of(n)]))
            '''), [True, False, 0, 0])


def run(work):
    project = work / 'project'
    project.mkdir()
    for name in ('project.godot', 'atlas.png'):
        shutil.copy(TESTS / 'fixtures/tiles' / name, project)
    shutil.copy(TESTS / 'tile_features/tiles.tres', project)
    for name, body in [('base.tscn', BASE), ('main.tscn', MAIN), ('board.gd', BOARD), ('modern.gd', MODERN)]:
        (project / name).write_text(body, 'utf8')
    expected = oracle(project, PROBE)
    assert expected[1] == [[True, 0, -1, 0], [True, 1, 0, 0]] and expected[2] == [7, 0, True, False], expected
    raw, events, issues = extract(project)
    assert not issues, issues
    ir, files, issues = link(project, raw, events)
    assert not issues, issues
    assert {'tilemap', 'tile_patterns', 'tile_animation', 'tile_bodies'} <= {f['id'] for f in ir['features']}
    assert sum(name.endswith('.png') for name in files) == 1
    dest = work / 'module'
    dest.mkdir()
    build_payload(dest, 'module', ir, files)
    actual = replay(dest / 'payload/game.mjs', DRIVER)
    compare(actual['rows'], expected)
    first, later, last = actual['before'], actual['later'], actual['after']
    assert len(first) == len(later) == 7 and len(last) == 1
    assert first[0] == [[1, 1, 8, 6], 2, 27, False, True, 1, .5, .75, 'nearest', [1, 0, 0, 1, 24, 12]]
    assert first[1][0] == [11, 1, 8, 6] and last[0][1:8] == [62, 27, False, False, .5, 1, 1]
    assert [(a[0], b[0]) for a, b in zip(first, later) if a != b] == [([1, 1, 8, 6], [11, 1, 8, 6])]
    controls(project, raw, events, work)
    print('PASS TileMap native layers, edits, RID ownership, atlas animation, guards and WeChat pruning')


if __name__ == '__main__':
    (HOME / '.work').mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='web-tilemap-', dir=HOME / '.work') as folder:
        os.environ['GDMINI_TEMP'] = folder
        run(Path(folder))

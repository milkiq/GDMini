"""Small Godot 4.8 vs module probe for baked 3D navigation, with no renderer or physics."""
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'build'))
import source
from cli import project_build


def fixture(game):
    game.mkdir()
    (game / 'project.godot').write_text('''config_version=5
[application]
config/name="Navigation Lab"
run/main_scene="res://main.tscn"
config/features=PackedStringArray("4.8", "GL Compatibility")
[navigation]
world/map_use_async_iterations=false
world/region_use_async_iterations=false
3d/default_cell_height=0.125
3d/default_edge_connection_margin=0.15
[rendering]
renderer/rendering_method="gl_compatibility"
''', 'utf8')
    (game / 'tile.tres').write_text('''[gd_resource type="NavigationMesh" format=3]
[resource]
vertices = PackedVector3Array(0,0,0, 0,0,2, 2,0,2, 2,0,0)
polygons = [PackedInt32Array(0,1,2,3)]
agent_radius = 0.375
cell_height = 0.125
geometry_collision_mask = 5
''', 'utf8')
    (game / 'tiles.tres').write_text('''[gd_resource type="MeshLibrary" format=3]
[ext_resource type="NavigationMesh" path="res://tile.tres" id="1"]
[resource]
item/4/name = "Paving"
item/4/mesh_transform = Transform3D(1,0,0,0,1,0,0,0,1,10,0,0)
item/4/navigation_mesh = ExtResource("1")
item/4/navigation_mesh_transform = Transform3D(1,0,0,0,1,0,0,0,1,-1,-1,-1)
item/5/name = "Bridge"
item/5/navigation_mesh = ExtResource("1")
item/5/navigation_mesh_transform = Transform3D(1,0,0,0,1,0,0,0,1,-1,-1,-1)
item/5/navigation_layers = 2
''', 'utf8')
    (game / 'main.tscn').write_text('''[gd_scene format=3]
[ext_resource type="Script" path="res://lab.gd" id="1"]
[ext_resource type="MeshLibrary" path="res://tiles.tres" id="2"]
[ext_resource type="NavigationMesh" path="res://tile.tres" id="3"]
[sub_resource type="NavigationMesh" id="Ramp"]
vertices = PackedVector3Array(0,0,0, 0,0,2, 2,2,2, 2,2,0)
polygons = [PackedInt32Array(0,1,2,3)]
[node name="Lab" type="Node3D"]
script = ExtResource("1")
[node name="Start" type="NavigationRegion3D" parent="."]
position = Vector3(1,0,0)
navigation_mesh = ExtResource("3")
[node name="Ramp" type="NavigationRegion3D" parent="."]
position = Vector3(7,0,2)
navigation_mesh = SubResource("Ramp")
[node name="Floor" type="GridMap" parent="."]
position = Vector3(3,0,0)
mesh_library = ExtResource("2")
bake_navigation = true
data = {"cells": PackedInt32Array(0,0,4, 1,0,1048580, 1,1,4, 131072,0,5)}
''', 'utf8')
    (game / 'lab.gd').write_text('''extends Node3D
@onready var board: GridMap = $Floor
@onready var start: NavigationRegion3D = $Start
var trace: Array = []
var callbacks := 0
func record(v: Vector3):
    trace.append([v.x,v.y,v.z])
func points(path: PackedVector3Array):
    trace.append(path.size())
    for p in path:
        record(p)
func done():
    callbacks += 1
func inspect_lab():
    var nav := NavigationServer3D
    var m := get_world_3d().navigation_map
    var id := start.get_rid()
    var mesh := board.mesh_library.get_item_navigation_mesh(4)
    var a := Vector3(2,0,1)
    var b := Vector3(6,0,3)
    var c := Vector3(4,4,1)
    var high := nav.map_get_closest_point_owner(m,c)
    trace = [nav.map_get_regions(m).size(), m.is_valid(), m == start.get_navigation_map(),
        m == board.get_navigation_map(), m == get_viewport().find_world_3d().get_navigation_map(),
        nav.map_is_active(m), nav.map_get_iteration_id(m)>0, nav.map_get_cell_height(m),
        nav.map_get_edge_connection_margin(m), nav.map_get_use_async_iterations(m),
        board.is_baking_navigation(), mesh == start.navigation_mesh, mesh.get_vertices().size(),
        mesh.get_polygon_count(), mesh.get_polygon(0)[2], mesh.get_collision_mask_value(3),
        mesh.get_agent_radius(), nav.region_get_owner_id(high) == board.get_instance_id(),
        instance_from_id(nav.region_get_owner_id(id)) == start, nav.region_get_navigation_layers(high),
        nav.region_get_map(id) == m, nav.region_owns_point(id,a), start.is_baking()]
    record(nav.region_get_bounds(id).position)
    record(start.get_bounds().size)
    record(nav.map_get_closest_point(m,Vector3(4,3.9,1)))
    record(nav.map_get_closest_point_normal(m,Vector3(8,1,3)))
    record(nav.region_get_closest_point_normal(id,a))
    record(nav.map_get_closest_point_to_segment(m,Vector3(4,9,1),Vector3(4,-1,1),true))
    points(nav.map_get_path(m,a,b,true))
    points(nav.map_get_path(m,a,b,false))
    points(nav.map_get_path(m,a,Vector3(8,1,3),true))
    points(nav.map_get_path(m,a,c,true,3))
    points(nav.map_get_path(m,a,b,true,2))
    points(nav.map_get_path(m,a,b,true,4))
    var q := NavigationPathQueryParameters3D.new()
    var result := NavigationPathQueryResult3D.new()
    q.map = m
    q.start_position = a
    q.target_position = b
    nav.query_path(q,result,done)
    trace.append([callbacks,result.path_length,result.path_types.size(),result.path_rids[0] == id,
        result.path_owner_ids[-1] == board.get_instance_id()])
    q.path_postprocessing = NavigationPathQueryParameters3D.PATH_POSTPROCESSING_NONE
    q.path_return_max_length = 3.5
    q.metadata_flags = NavigationPathQueryParameters3D.PATH_METADATA_INCLUDE_RIDS
    nav.query_path(q,result)
    points(result.path)
    trace.append([result.path_length,result.path_types.size(),result.path_owner_ids.size(),result.path_rids.size()])
    q.path_return_max_length = 0
    q.included_regions = [id]
    nav.query_path(q,result)
    points(result.get_path())
    start.set_navigation_layer_value(32,true)
    start.enter_cost = 2.5
    start.travel_cost = 1.25
    nav.map_force_update(m)
    trace.append([start.get_navigation_layer_value(32),nav.region_get_navigation_layers(id),
        nav.region_get_enter_cost(id),nav.region_get_travel_cost(id)])
    start.enabled = false
    nav.map_force_update(m)
    points(nav.map_get_path(m,a,b,true))
    record(nav.map_get_closest_point(m,a))
    start.enabled = true
    board.set_cell_item(Vector3i(1,0,0),GridMap.INVALID_CELL_ITEM)
func after_edit():
    var m := board.get_navigation_map()
    trace.append(NavigationServer3D.map_get_regions(m).size())
    points(NavigationServer3D.map_get_path(m,Vector3(2,0,1),Vector3(6,0,3),true))
    board.clear()
func after_clear():
    trace.append(NavigationServer3D.map_get_regions(start.get_navigation_map()).size())
''', 'utf8')


def oracle(game, root):
    script = root / 'oracle.gd'
    script.write_text('''extends SceneTree
func _initialize():
    run.call_deferred()
func run():
    var lab = load("res://main.tscn").instantiate()
    root.add_child(lab)
    await process_frame
    await process_frame
    lab.inspect_lab()
    await process_frame
    await process_frame
    lab.after_edit()
    await process_frame
    await process_frame
    lab.after_clear()
    print("NAV3D=",JSON.stringify(lab.trace))
    quit()
''', 'utf8')
    log = source.invoke(source.STOCK, game, root / 'profile',
                        ['--script', str(script), '--fixed-fps', '60', '--quit-after', '10'])
    trace = json.loads(next(s[6:] for s in log.splitlines() if s.startswith('NAV3D=')))
    assert trace[0] == 6 and trace[11] and trace[19] == 2 and trace[-1] == 2, trace
    (root / 'oracle.json').write_text(json.dumps(trace), 'utf8')


def run(root):
    source.toolcheck()
    game = root / 'game'
    fixture(game)
    oracle(game, root)
    output = root / 'export'
    result = project_build(game, output, 'module', renderer='webgl3d')
    assert result['status'] == 'built', result['issues']
    assert {'navigation3d','grid3d'} <= set(result['features']) and 'physics3d' not in result['features']
    assert 'dist/spatial/navigation.js' in result['modules']
    assert 'dist/spatial/physics-bodies.js' not in result['modules']
    subprocess.run(['node', source.HOME / 'tests/spatial_navigation.mjs', output / 'payload/game.mjs',
                    root / 'oracle.json'], cwd=source.HOME, check=True, timeout=15)
    lab = game / 'lab.gd'
    lab.write_text(lab.read_text('utf8') + '\nfunc rebake():\n    start.bake_navigation_mesh(false)\n','utf8')
    blocked = project_build(game, root / 'rebake', 'module', renderer='webgl3d')
    assert any(i['code']=='SPATIAL_NAVIGATION' and 'bake_navigation_mesh' in i['feature']
               for i in blocked['issues']), blocked['issues']
    tile = game / 'tile.tres'
    tile.write_text(tile.read_text('utf8').replace('0,1,2,3','0,1,2,42'), 'utf8')
    blocked = project_build(game, root / 'invalid', 'module', renderer='webgl3d')
    assert any(i['code']=='SCENE_FEATURE' and 'NavigationMesh vertex index' in i['feature']
               for i in blocked['issues']), blocked['issues']
    print('PASS unsupported runtime bake and corrupt NavigationMesh rejected')


if __name__ == '__main__':
    work = source.HOME / '.work'
    work.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='nav3d-', dir=work) as temp:
        run(Path(temp))

"""Compare cross-island navigation and agent metadata with Godot 4.8."""
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from navigation_agent import build_payload, compare, link, source

PROJECT = '''config_version=5
[application]
config/name="Navigation links"
run/main_scene="res://main.tscn"
[navigation]
2d/default_link_connection_radius=3.0
world/map_use_async_iterations=false
world/region_use_async_iterations=false
[rendering]
renderer/rendering_method="gl_compatibility"
'''

SCENE = '''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[sub_resource type="NavigationPolygon" id="Island"]
vertices = PackedVector2Array(0,0, 20,0, 20,20, 0,20)
polygons = Array[PackedInt32Array]([PackedInt32Array(0,1,2,3)])
[node name="Lab" type="Node2D"]
script = ExtResource("1")
[node name="West" type="NavigationRegion2D" parent="."]
navigation_polygon = SubResource("Island")
[node name="East" type="NavigationRegion2D" parent="."]
position = Vector2(60,0)
navigation_polygon = SubResource("Island")
[node name="Bridge" type="NavigationLink2D" parent="."]
position = Vector2(10,4)
start_position = Vector2(12,1)
end_position = Vector2(48,11)
[node name="Actor" type="Node2D" parent="."]
position = Vector2(5,5)
[node name="Agent" type="NavigationAgent2D" parent="Actor"]
path_desired_distance = 0.5
target_desired_distance = 0.25
'''

SCRIPT = '''extends Node2D
@onready var west: NavigationRegion2D = $West
@onready var east: NavigationRegion2D = $East
@onready var bridge: NavigationLink2D = $Bridge
@onready var agent: NavigationAgent2D = $Actor/Agent
@onready var actor: Node2D = $Actor
var start := Vector2(5,5)
var finish := Vector2(75,15)
var reports: Array = []
var events: Array = []
var map: RID
var edge: RID
var alt: RID
var tick := 0

func path(tag: String, reverse: bool, mode: int, layers: int):
    var q := NavigationPathQueryParameters2D.new()
    var result := NavigationPathQueryResult2D.new()
    q.map = map
    q.start_position = start
    q.target_position = finish
    if reverse:
        q.start_position = finish
        q.target_position = start
    q.path_postprocessing = mode
    q.navigation_layers = layers
    if tag == "include":
        q.included_regions = [west.get_rid(),east.get_rid()]
    if tag == "exclude":
        q.excluded_regions = [east.get_rid()]
    NavigationServer2D.query_path(q,result)
    reports.append([tag,result.path.size(),result.path_length])
    for i in range(result.path.size()):
        var p := result.path[i]
        reports.append([p.x,p.y,result.path_types[i],result.path_rids[i] == edge,
            result.path_rids[i] == alt,result.path_owner_ids[i] == bridge.get_instance_id()])

func waypoint(info: Dictionary):
    var p: Vector2 = info.position
    events.append(["waypoint",p.x,p.y,info.get("type",-1),info.size()])

func crossed(info: Dictionary):
    var a: Vector2 = info.get("link_entry_position",Vector2.ZERO)
    var b: Vector2 = info.get("link_exit_position",Vector2.ZERO)
    events.append(["link",a.x,a.y,b.x,b.y,info.get("owner") == bridge,info.get("rid") == edge])

func inspect_routes():
    edge = bridge.get_rid()
    reports.append(["initial",map == west.get_navigation_map(),NavigationServer2D.map_get_links(map).size(),
        NavigationServer2D.link_get_map(edge) == map,NavigationServer2D.link_get_owner_id(edge) == bridge.get_instance_id(),
        bridge.is_enabled(),bridge.is_bidirectional(),bridge.get_global_start_position().x,
        NavigationServer2D.link_get_end_position(edge).x,NavigationServer2D.map_get_link_connection_radius(map)])
    path("forward",false,0,1)
    path("reverse",true,0,1)
    path("center",false,1,1)
    path("raw",true,2,1)
    path("include",false,0,1)
    path("exclude",false,0,1)
    agent.waypoint_reached.connect(waypoint)
    agent.link_reached.connect(crossed)
    agent.target_position = finish
    actor.position = agent.get_next_path_position()
    actor.position = agent.get_next_path_position()
    actor.position = finish
    events.append(["arrived",agent.is_navigation_finished()])
    agent.target_position = start
    actor.position = agent.get_next_path_position()
    actor.position = agent.get_next_path_position()
    for flags in [1,6]:
        actor.position = start
        agent.path_metadata_flags = flags
        agent.target_position = finish
        actor.position = agent.get_next_path_position()
        actor.position = agent.get_next_path_position()
    bridge.bidirectional = false
    reports.append(["queued",bridge.bidirectional,NavigationServer2D.link_is_bidirectional(edge)])
    NavigationServer2D.map_force_update(map)
    path("one-way",true,0,1)
    path("permitted",false,0,1)
    bridge.enabled = false
    NavigationServer2D.map_force_update(map)
    path("off",false,0,1)
    bridge.enabled = true
    bridge.set_navigation_layer_value(1,false)
    bridge.set_navigation_layer_value(2,true)
    NavigationServer2D.map_force_update(map)
    path("mask",false,0,1)
    path("both",false,0,3)
    bridge.navigation_layers = 1
    bridge.set_global_start_position(Vector2(23,5))
    NavigationServer2D.map_force_update(map)
    path("radius",false,0,1)
    NavigationServer2D.map_set_link_connection_radius(map,4.0)
    NavigationServer2D.map_force_update(map)
    path("snap",false,0,1)
    alt = NavigationServer2D.link_create()
    NavigationServer2D.link_set_start_position(alt,Vector2(18,18))
    NavigationServer2D.link_set_end_position(alt,Vector2(62,18))
    NavigationServer2D.link_set_bidirectional(alt,false)
    NavigationServer2D.link_set_owner_id(alt,west.get_instance_id())
    NavigationServer2D.link_set_map(alt,map)
    NavigationServer2D.map_force_update(map)
    reports.append(["manual",NavigationServer2D.map_get_links(map).size(),NavigationServer2D.link_is_bidirectional(alt),
        NavigationServer2D.link_get_enabled(alt),NavigationServer2D.link_get_start_position(alt).y,
        NavigationServer2D.link_get_owner_id(alt) == west.get_instance_id()])
    path("cheaper",false,0,1)
    bridge.travel_cost = 8
    bridge.enter_cost = 0.5
    NavigationServer2D.map_force_update(map)
    path("expensive",false,0,1)
    NavigationServer2D.link_set_travel_cost(alt,10)
    NavigationServer2D.link_set_enter_cost(alt,2)
    NavigationServer2D.map_force_update(map)
    path("restored",false,0,1)
    reports.append(["costs",NavigationServer2D.link_get_travel_cost(edge),NavigationServer2D.link_get_enter_cost(edge),
        NavigationServer2D.link_get_travel_cost(alt),NavigationServer2D.link_get_enter_cost(alt)])
    NavigationServer2D.free_rid(alt)
    bridge.position = Vector2(10,40)
    NavigationServer2D.map_force_update(map)
    path("moved",false,0,1)
    reports.append(["final",NavigationServer2D.map_get_links(map).size(),bridge.get_start_position().x,
        bridge.get_global_end_position().y])

func _physics_process(_delta):
    tick += 1
    if tick == 2:
        map = bridge.get_navigation_map()
        inspect_routes()
    if tick == 4:
        path("synced",false,0,1)
'''

SMALL_SCENE = '''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[node name="Lab" type="Node2D"]
script = ExtResource("1")
'''

SMALL_SCRIPT = '''extends Node2D
var reports: Array = []
var events: Array = []

func _ready():
    var map := NavigationServer2D.map_create()
    var edge := NavigationServer2D.link_create()
    NavigationServer2D.link_set_map(edge,map)
    NavigationServer2D.link_set_navigation_layers(edge,2)
    NavigationServer2D.link_set_end_position(edge,Vector2(24,8))
    NavigationServer2D.map_force_update(map)
    reports.append([NavigationServer2D.link_get_map(edge) == map,NavigationServer2D.map_get_links(map).size(),
        NavigationServer2D.map_get_link_connection_radius(map),NavigationServer2D.link_get_navigation_layers(edge),
        NavigationServer2D.link_get_end_position(edge).x])
    NavigationServer2D.free_rid(edge)
    NavigationServer2D.map_force_update(map)
    reports.append([NavigationServer2D.map_get_links(map).size()])
    NavigationServer2D.free_rid(map)
'''


def fixture(project, scene=SCENE, script=SCRIPT):
    project.mkdir()
    (project / 'project.godot').write_text(PROJECT, 'utf8')
    (project / 'main.tscn').write_text(scene, 'utf8')
    (project / 'main.gd').write_text(script, 'utf8')


def native(folder, small=False):
    scene = folder / 'native'
    pad = '    ' if small else '        '
    fixture(scene, SMALL_SCENE if small else SCENE, (SMALL_SCRIPT if small else SCRIPT) +
            pad + 'print("LINK2D=",JSON.stringify([reports,events]))\n' + pad + 'get_tree().quit()\n')
    lines = source.invoke(source.STOCK, scene, folder / 'profile', ['--fixed-fps', '60', '--quit-after', '12'])
    return json.loads(next(s[7:] for s in lines.splitlines() if s.startswith('LINK2D=')))


def replay(output):
    proc = subprocess.run(['node', '--input-type=module', '-e', """
        import {pathToFileURL} from 'node:url'
        const api=await import(pathToFileURL(process.argv[1]))
        const stage=api.instantiateScene(),room=api.entryNode(stage),game=api.createGame(stage)
        for(let i=0;i<4;i++)game.tree.physicsStep()
        console.log(JSON.stringify([room.reports,room.events]))
    """, output / 'payload/game.mjs'], capture_output=True, timeout=30)
    assert proc.returncode == 0, proc.stderr.decode('utf8', 'replace')[-1500:]
    return json.loads(proc.stdout)


def check(folder, small=False):
    project = folder / 'project'
    fixture(project, SMALL_SCENE if small else SCENE, SMALL_SCRIPT if small else SCRIPT)
    expected = native(folder, small)
    reports, events = expected
    if small:
        assert reports == [[True, 1, 4, 2, 24], [0]], reports
    else:
        assert reports[0][-1] == 3 and ['queued', False, True] in reports
        assert [r[1] for r in reports if r[0] in ('forward', 'one-way', 'mask', 'both', 'radius',
                'snap', 'moved', 'synced')] == [4, 2, 2, 4, 2, 4, 4, 2]
        assert [18, 18, 1, False, True, False] in reports
        assert [r[1:5] for r in events if r[0] == 'link'] == [[22, 5, 58, 15], [58, 15, 22, 5], [0, 0, 0, 0]]
    raw, trace, issues = source.extract(project)
    assert not issues, issues
    ir, files, issues = link(project, raw, trace)
    assert not issues, issues
    features = {f['id'] for f in ir['features']}
    assert {'navigation', 'navigation_link'} <= features and 'physics' not in features, features
    for feature in ('navigation_path', 'navigation_agent', 'navigation_avoidance'):
        assert (feature in features) != small, features
    output = folder / 'module'
    output.mkdir()
    build_payload(output, 'module', ir, files)
    modules = source.read(output / 'report/modules.json')
    assert 'dist/navigation-link.js' in modules
    for path in ('dist/navigation-path.js', 'dist/navigation-agent.js', 'dist/navigation-avoidance.js',
                 'dist/navigation-link-node.js'):
        assert (path in modules) != small, path
    count = compare(replay(output), expected)
    print('PASS', count, 'Godot 2D navigation link values and', 'server-only' if small else 'agent', 'modules')


if __name__ == '__main__':
    source.toolcheck()
    base = source.HOME / '.work'
    base.mkdir(exist_ok=True)
    for server_only in (False, True):
        with TemporaryDirectory(prefix='navigation-link-', dir=base) as work:
            check(Path(work), server_only)

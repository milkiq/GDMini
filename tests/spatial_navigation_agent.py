"""Replay the same 3D agent scripts on Godot 4.8 and linked webgl3d modules."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace

from p5_shared import HOME, STOCK, compare, invoke, replay, stage
from cli import project_build
from source import Unsupported, toolcheck
from spatial_navigation_plan import navigation_plan

PROJECT = '''config_version=5
[application]
config/name="3D agents"
run/main_scene="res://main.tscn"
config/features=PackedStringArray("4.8", "GL Compatibility")
[navigation]
world/map_use_async_iterations=false
world/region_use_async_iterations=false
avoidance/thread_model/avoidance_use_multiple_threads=false
[rendering]
renderer/rendering_method="gl_compatibility"
'''

PATH_SCENE = '''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[sub_resource type="NavigationMesh" id="Floor"]
vertices = PackedVector3Array(0,0,0, 0,0,4, 4,0,4, 4,0,0)
polygons = [PackedInt32Array(0,1,2,3)]
[node name="Lab" type="Node3D"]
script = ExtResource("1")
[node name="West" type="NavigationRegion3D" parent="."]
navigation_mesh = SubResource("Floor")
[node name="East" type="NavigationRegion3D" parent="."]
position = Vector3(4,0,0)
navigation_mesh = SubResource("Floor")
[node name="Actor" type="Node3D" parent="."]
position = Vector3(1,0,2)
[node name="Agent" type="NavigationAgent3D" parent="Actor"]
path_desired_distance = 0.5
target_desired_distance = 0.125
path_postprocessing = 1
'''

PATH_SCRIPT = '''extends Node3D
@onready var actor: Node3D = $Actor
@onready var agent: NavigationAgent3D = $Actor/Agent
@onready var west: NavigationRegion3D = $West
@onready var east: NavigationRegion3D = $East
var trace: Array = []
var result: NavigationPathQueryResult3D
var label := ""

func changed():
    trace.append(["path",label,agent.get_current_navigation_path_index(),agent.get_path_length()])

func waypoint(info: Dictionary):
    var pos: Vector3 = info["position"]
    trace.append(["waypoint",label,pos.x,pos.y,pos.z,agent.get_current_navigation_path_index(),info.size()])
    if info.has("rid"):
        trace.append(["owner",info["rid"] == west.get_rid(),info["owner"] == west,info["type"]])

func target():
    trace.append(["target",label,agent.is_target_reached()])

func finished():
    trace.append(["finish",label,agent.is_target_reached()])

func sample(tag: String, position: Vector3):
    label = tag
    actor.position = position
    var next := agent.get_next_path_position()
    var last := agent.get_final_position()
    var route := agent.get_current_navigation_path()
    trace.append([tag,next.x,next.y,next.z,last.x,last.y,last.z,agent.get_current_navigation_path_index(),
        agent.get_path_length(),agent.distance_to_target(),agent.is_target_reachable(),
        agent.is_target_reached(),agent.is_navigation_finished(),result == agent.get_current_navigation_result(),
        route.size(),result.path_types.size(),result.path_rids.size(),result.path_owner_ids.size(),route[0].y])

func inspect_agent():
    var map := west.get_navigation_map()
    var id := agent.get_rid()
    result = agent.get_current_navigation_result()
    trace.append(["initial",id.is_valid(),agent.get_navigation_map() == map,
        NavigationServer3D.agent_get_map(id) == map,NavigationServer3D.map_get_agents(map).has(id),
        agent.is_navigation_finished(),agent.is_target_reachable(),agent.is_target_reached(),
        agent.get_path_desired_distance(),agent.get_target_desired_distance(),agent.get_navigation_layers(),
        agent.get_path_max_distance(),agent.get_path_postprocessing(),agent.get_path_metadata_flags(),
        agent.get_path_search_max_polygons()])
    agent.path_changed.connect(changed)
    agent.waypoint_reached.connect(waypoint)
    agent.target_reached.connect(target)
    agent.navigation_finished.connect(finished)
    agent.set_target_position(Vector3(7,0,2))
    sample("start",Vector3(1,0,2))
    sample("strict",Vector3(3.5,0,2))
    sample("cross",Vector3(3.75,0,2))
    sample("near",Vector3(6.75,0,2))
    sample("goal",Vector3(7,0,2))
    agent.path_height_offset = 0.5
    agent.path_metadata_flags = 0
    agent.set_path_max_distance(1)
    agent.target_position = Vector3(7,-0.5,2)
    sample("offset",Vector3(1,-0.5,2))
    sample("deviation",Vector3(2,-0.5,3.5))
    agent.target_position = agent.get_target_position()
    sample("resubmit",Vector3(1,-0.5,2))
    east.enabled = false
    NavigationServer3D.map_force_update(map)
    sample("edit",Vector3(1,-0.5,2))
    sample("partial",Vector3(4,-0.5,2))
    east.enabled = true
    NavigationServer3D.map_force_update(map)
    agent.set_navigation_layer_value(32,true)
    agent.set_path_height_offset(0)
    agent.set_path_return_max_length(2)
    agent.set_path_postprocessing(NavigationPathQueryParameters3D.PATH_POSTPROCESSING_CORRIDORFUNNEL)
    agent.simplify_path = true
    agent.simplify_epsilon = 0.01
    agent.path_search_max_distance = 40
    agent.target_position = Vector3(7,0,2)
    sample("limit",Vector3(1,0,2))
    trace.append(["settings",agent.get_navigation_layer_value(32),agent.get_simplify_path(),
        agent.get_simplify_epsilon(),agent.get_path_search_max_distance(),agent.get_path_return_max_length()])
    agent.navigation_layers = 2
    label = "empty"
    var fallback := agent.get_next_path_position()
    trace.append(["empty",fallback.x,fallback.y,fallback.z,agent.get_current_navigation_path().size()])
    agent.set_navigation_layers(1)
    agent.path_return_max_length = 0
    agent.path_return_max_radius = 1.5
    sample("radius",Vector3(1,0,2))
    var custom := NavigationServer3D.map_create()
    var region := NavigationServer3D.region_create()
    NavigationServer3D.region_set_navigation_mesh(region,west.navigation_mesh)
    NavigationServer3D.region_set_map(region,custom)
    agent.set_navigation_map(custom)
    NavigationServer3D.map_force_update(custom)
    agent.path_return_max_radius = 0
    sample("custom",Vector3(1,0,2))
    trace.append(["custom-map",agent.get_navigation_map() == custom,NavigationServer3D.agent_get_map(id) == custom])
    agent.set_navigation_map(map)
    NavigationServer3D.free_rid(region)
    NavigationServer3D.free_rid(custom)
    var other := NavigationAgent3D.new()
    trace.append(["new",other.get_rid().is_valid(),other.get_navigation_map().is_valid()])
    actor.add_child(other)
    trace.append(["added",other.get_navigation_map() == map])
    actor.remove_child(other)
    trace.append(["removed",other.get_navigation_map().is_valid()])
    other.free()
'''

MOTION_SCENE = '''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[node name="Lab" type="Node3D"]
script = ExtResource("1")
[node name="Left" type="Node3D" parent="."]
[node name="Agent" type="NavigationAgent3D" parent="Left"]
avoidance_enabled = true
max_speed = 2.0
[node name="Right" type="Node3D" parent="."]
position = Vector3(4,0,0)
[node name="Agent" type="NavigationAgent3D" parent="Right"]
avoidance_enabled = true
max_speed = 2.0
'''

MOTION_SCRIPT = '''extends Node3D
@onready var left: NavigationAgent3D = $Left/Agent
@onready var right: NavigationAgent3D = $Right/Agent
@onready var body: Node3D = $Right
var trace: Array = []
var tick := 0

func receive(v: Vector3):
    var current := NavigationServer3D.agent_get_velocity(left.get_rid())
    var other := NavigationServer3D.agent_get_velocity(right.get_rid())
    var pos := NavigationServer3D.agent_get_position(right.get_rid())
    trace.append([tick,v.x,v.y,v.z,left.velocity.x,left.velocity.y,left.velocity.z,current.x,current.y,current.z,
        other.x,other.y,other.z,pos.x,pos.y,pos.z])

func _ready():
    trace.append([left.height,left.radius,left.max_neighbors,left.neighbor_distance,left.max_speed,
        left.time_horizon_agents,left.avoidance_priority,left.keep_y_velocity,left.get_avoidance_layer_value(1)])
    left.velocity_computed.connect(receive)
    left.target_position = Vector3(5,0,5)
    right.target_position = Vector3(5,0,5)
    left.set_velocity(Vector3(3,3,0))
    right.velocity = Vector3(-3,0,0)

func _physics_process(_delta: float):
    tick += 1
    if tick == 2:
        body.position = Vector3(4,5,0)
    elif tick == 3:
        body.position = Vector3(4,0,0)
    elif tick == 4:
        left.set_avoidance_mask_value(1,false)
        left.velocity = Vector3(0,4,3)
    elif tick == 5:
        left.keep_y_velocity = false
        left.velocity = Vector3(0,6,1)
    elif tick == 6:
        left.avoidance_enabled = false
    elif tick == 7:
        left.avoidance_enabled = true
        left.keep_y_velocity = true
        left.velocity = Vector3(0,-2,0)
    elif tick == 8:
        left.set_velocity_forced(Vector3(1,2,1))
'''


LINK_SCENE = '''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[sub_resource type="NavigationMesh" id="Island"]
vertices = PackedVector3Array(0,0,0, 0,0,4, 4,0,4, 4,0,0)
polygons = [PackedInt32Array(0,1,2,3)]
[node name="Lab" type="Node3D"]
script = ExtResource("1")
[node name="West" type="NavigationRegion3D" parent="."]
navigation_mesh = SubResource("Island")
[node name="East" type="NavigationRegion3D" parent="."]
position = Vector3(8,2,0)
navigation_mesh = SubResource("Island")
[node name="Bridge" type="NavigationLink3D" parent="."]
position = Vector3(1,0,0)
start_position = Vector3(2.5,0.25,1.5)
end_position = Vector3(7.5,2.25,2.5)
[node name="Actor" type="Node3D" parent="."]
position = Vector3(1,0,1)
[node name="Agent" type="NavigationAgent3D" parent="Actor"]
path_desired_distance = 0.25
target_desired_distance = 0.125
'''

LINK_SCRIPT = '''extends Node3D
@onready var bridge: NavigationLink3D = $Bridge
@onready var actor: Node3D = $Actor
@onready var agent: NavigationAgent3D = $Actor/Agent
@onready var west: NavigationRegion3D = $West
@onready var east: NavigationRegion3D = $East
var trace: Array = []
var start := Vector3(1,0,1)
var finish := Vector3(11,2,3)
var nav := NavigationServer3D
var map: RID
var link: RID
var alt: RID

func path(tag: String, reverse: bool, mode: int, layers: int):
    var q := NavigationPathQueryParameters3D.new()
    var result := NavigationPathQueryResult3D.new()
    q.map = map
    q.start_position = start
    q.target_position = finish
    if reverse:
        q.start_position = finish
        q.target_position = start
    q.navigation_layers = layers
    q.path_postprocessing = mode
    if tag == "include":
        q.included_regions = [west.get_rid(),east.get_rid()]
    if tag == "exclude":
        q.excluded_regions = [east.get_rid()]
    nav.query_path(q,result)
    trace.append([tag,result.path.size(),result.path_length])
    for i in result.path.size():
        var p := result.path[i]
        trace.append([p.x,p.y,p.z,result.path_types[i],result.path_rids[i] == link,
            result.path_rids[i] == alt,result.path_owner_ids[i] == bridge.get_instance_id()])

func waypoint(info: Dictionary):
    var p: Vector3 = info["position"]
    trace.append(["waypoint",p.x,p.y,p.z,info["type"],info.size()])

func crossed(info: Dictionary):
    var a: Vector3 = info["link_entry_position"]
    var b: Vector3 = info["link_exit_position"]
    trace.append(["link",a.x,a.y,a.z,b.x,b.y,b.z,info["owner"] == bridge,info["rid"] == link])

func inspect_agent():
    map = bridge.get_navigation_map()
    link = bridge.get_rid()
    trace.append(["initial",map == west.get_navigation_map(),nav.map_get_links(map).size(),
        nav.link_get_map(link) == map,nav.link_get_owner_id(link) == bridge.get_instance_id(),
        bridge.is_enabled(),bridge.is_bidirectional(),bridge.get_global_start_position().x,
        nav.link_get_end_position(link).x,nav.link_get_navigation_layers(link)])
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
    trace.append(["arrived",agent.is_navigation_finished()])
    agent.target_position = start
    actor.position = agent.get_next_path_position()
    actor.position = agent.get_next_path_position()
    bridge.bidirectional = false
    nav.map_force_update(map)
    path("one-way",true,0,1)
    path("permitted",false,0,1)
    bridge.enabled = false
    nav.map_force_update(map)
    path("off",false,0,1)
    bridge.enabled = true
    bridge.set_navigation_layer_value(1,false)
    bridge.set_navigation_layer_value(2,true)
    nav.map_force_update(map)
    path("mask",false,0,1)
    path("both",false,0,3)
    bridge.navigation_layers = 1
    bridge.set_global_start_position(Vector3(3.5,1,1.5))
    nav.map_force_update(map)
    path("radius",false,0,1)
    nav.map_set_link_connection_radius(map,1.25)
    nav.map_force_update(map)
    path("snap",false,0,1)
    alt = nav.link_create()
    nav.link_set_start_position(alt,Vector3(3,0,3.5))
    nav.link_set_end_position(alt,Vector3(9,2,3.5))
    nav.link_set_bidirectional(alt,false)
    nav.link_set_owner_id(alt,west.get_instance_id())
    nav.link_set_map(alt,map)
    nav.map_force_update(map)
    trace.append(["manual",nav.map_get_links(map).size(),nav.link_is_bidirectional(alt),
        nav.link_get_enabled(alt),nav.link_get_start_position(alt).z,nav.link_get_owner_id(alt) == west.get_instance_id()])
    path("cheaper",false,0,1)
    bridge.travel_cost = 8
    bridge.enter_cost = 0.5
    nav.map_force_update(map)
    path("expensive",false,0,1)
    nav.link_set_travel_cost(alt,10)
    nav.link_set_enter_cost(alt,2)
    nav.map_force_update(map)
    path("restored",false,0,1)
    trace.append(["costs",nav.link_get_travel_cost(link),nav.link_get_enter_cost(link),
        nav.link_get_travel_cost(alt),nav.link_get_enter_cost(alt)])
    nav.free_rid(alt)
    bridge.position = Vector3(1,4,0)
    nav.map_force_update(map)
    path("moved",false,0,1)
    trace.append(["final",nav.map_get_links(map).size(),bridge.get_start_position().y,bridge.get_global_end_position().y])
'''


def fixture(path, tag):
    scene, script = {'path': (PATH_SCENE, PATH_SCRIPT), 'motion': (MOTION_SCENE, MOTION_SCRIPT),
                     'link': (LINK_SCENE, LINK_SCRIPT)}[tag]
    path.mkdir()
    (path / 'project.godot').write_text(PROJECT, 'utf8')
    (path / 'main.tscn').write_text(scene, 'utf8')
    (path / 'main.gd').write_text(script, 'utf8')


def oracle(work, project, motion):
    native = work / 'native'
    stage(project, native)
    if motion:
        script = native / 'main.gd'
        script.write_text(MOTION_SCRIPT + '''
    if tick == 9:
        print("AGENT3D=", JSON.stringify(trace))
        get_tree().quit()
''', 'utf8')
        args = []
    else:
        script = work / 'probe.gd'
        script.write_text('''extends SceneTree
func _initialize():
    run.call_deferred()
func run():
    var lab = load("res://main.tscn").instantiate()
    root.add_child(lab)
    await process_frame
    await process_frame
    lab.inspect_agent()
    print("AGENT3D=", JSON.stringify(lab.trace))
    quit()
''', 'utf8')
        args = ['--script', str(script)]
    text = invoke(STOCK, native, work / 'profile', [*args, '--fixed-fps', '60', '--quit-after', '15'])
    result = json.loads(next(s[8:] for s in text.splitlines() if s.startswith('AGENT3D=')))
    return result


REPLAY = '''
const game=pkg.createGame().startGame()
const room=game.tree.current_scene,motion=process.argv[1]==='motion'
for(let n=0;n<(motion?8:2);n++)game.step(1/60)
if(!motion)room.inspect_agent()
console.log(JSON.stringify(room.trace))
'''


def check_mode(work, tag):
    motion = tag == 'motion'
    project = work / 'project'
    fixture(project, tag)
    expected = oracle(work, project, motion)
    if motion:
        assert [r[0] for r in expected[1:]] == [1, 2, 3, 4, 5, 7, 8], expected
        assert expected[1][1:4] == [1.5, 3.0, 0.0] and expected[2][1] == 2, expected
    elif tag == 'link':
        assert [r[1:4] for r in expected if r[0] == 'link'] == [[3.5, .25, 1.5], [8.5, 2.25, 2.5]], expected
        assert [r[1] for r in expected if r[0] in ('forward', 'one-way', 'off', 'radius', 'snap')] == [4, 2, 2, 2, 4]
        assert any(r[0:4] == [3, 0, 3.5, 1] and r[5] for r in expected)
    else:
        assert [r[1:] for r in expected if r[0] == 'finish'] == [['goal', True], ['partial', False]], expected
        assert ['path', 'edit', 0, 3.0] in expected and ['custom-map', True, True] in expected
    output = work / 'export'
    result = project_build(project, output, 'module', renderer='webgl3d')
    assert result['status'] == 'built', result['issues']
    ids = set(result['features'])
    assert {'navigation3d', 'navigation_agent3d'} <= ids and 'physics3d' not in ids, ids
    assert ('navigation_avoidance3d' in ids) == motion, ids
    assert ('navigation_link3d' in ids) == (tag == 'link'), ids
    modules = result['modules']
    assert 'dist/spatial/navigation-agent.js' in modules and 'dist/spatial/physics-bodies.js' not in modules
    assert ('dist/spatial/navigation-link.js' in modules) == (tag == 'link')
    for module in ('dist/navigation-velocity.js', 'dist/spatial/navigation-agent-avoidance.js'):
        assert (module in modules) == motion, module
    actual = replay(output / 'payload/game.mjs', REPLAY, [tag])
    compare(actual, expected, tolerance=.00002)
    print('PASS 3D agent', tag, len(expected), 'Godot records and conditional modules')


def check_rejections():
    for name in ('use_3d_avoidance', 'debug_enabled', 'agent_create', 'agent_set_velocity', 'obstacle_create'):
        direct = name.startswith(('agent_', 'obstacle_'))
        node = dict(type='NavigationAgent3D', source='lab', props=[] if direct else [(name, True)])
        event = dict(op='write_call_method_bind', method={'class': 'NavigationServer3D', 'name': name})
        compiler = SimpleNamespace(singletons={'NavigationServer3D'}, value_calls=[], bindings=[],
                                   rows=[('lab', None, [event] if direct else [])])
        try:
            navigation_plan({}, {}, {'lab': {'nodes': [node]}}, compiler, {'NavigationAgent3D'})
        except Unsupported as error:
            assert error.issue['code'] == 'SPATIAL_NAVIGATION' and name in error.issue['feature'], error.issue
        else:
            raise AssertionError('Unexpected support for ' + name)
    for write in (
        dict(op='write_set_named', target={'t': 'NavigationAgent3D'}, name='use_3d_avoidance',
             source={'m': 'const', 'i': 0}),
        dict(op='write_call_method_bind', method={'class': 'NavigationAgent3D', 'name': 'set_use_3d_avoidance'},
             arguments=[{'m': 'const', 'i': 0}]),
    ):
        value = dict(op='add_or_get_constant', out=0, constant={'v': True})
        compiler = SimpleNamespace(singletons=set(), value_calls=[], bindings=[], rows=[('lab', None, [value, write])])
        try:
            navigation_plan({}, {}, {}, compiler, {'NavigationAgent3D'})
        except Unsupported as error:
            assert error.issue['code'] == 'SPATIAL_NAVIGATION' and 'use_3d_avoidance' in error.issue['feature']
        else:
            raise AssertionError('Unexpected support for volumetric avoidance')
    print('PASS volumetric avoidance, debug drawing and unsupported server writes rejected')


def check_server_link():
    config, natives = {}, set()
    compiler = SimpleNamespace(singletons={'NavigationServer3D'}, value_calls=[], rows=[],
                               bindings={'NavigationServer3D.link_create'})
    assert navigation_plan(config, {}, {}, compiler, natives)
    assert 'navigation3d' in config and 'navigation_avoidance3d' not in config
    assert natives == {'NavigationLink3D', 'World3D'}
    print('PASS standalone link server requests exclude agents and motion')


if __name__ == '__main__':
    toolcheck()
    check_rejections()
    check_server_link()
    base = HOME / '.work'
    base.mkdir(exist_ok=True)
    for scenario in ('path', 'motion', 'link'):
        with TemporaryDirectory(prefix='agent3d-', dir=base) as folder:
            check_mode(Path(folder), scenario)

"""Compare real Godot 4.8 animation resources and a GDScript trace with a spatial export."""
import argparse
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'build'))
from cli import project_build
from source import HOME, STOCK, invoke, toolcheck


def fixture(root):
    game = root / 'game'
    game.mkdir()
    (game / 'project.godot').write_text('''config_version=5
[application]
config/name="Key Lab"
run/main_scene="res://main.tscn"
config/features=PackedStringArray("4.8", "GL Compatibility")
[display]
window/size/viewport_width=480
window/size/viewport_height=320
[rendering]
renderer/rendering_method="gl_compatibility"
''', 'utf8')
    # Author through the stock API. Rotation, method and Bezier key formats
    # differ on disk and should be read through the engine's track interface.
    author = root / 'author.gd'
    author.write_text('''extends SceneTree

func track(clip, kind, path):
    var index = clip.add_track(kind)
    clip.track_set_path(index, path)
    return index

func _initialize():
    var library := AnimationLibrary.new()
    var clip := Animation.new()
    clip.resource_name = "Flight"
    clip.length = 2.0
    clip.step = 0.125
    clip.add_marker("takeoff", 0.25)
    clip.add_marker("land", 1.75)
    clip.set_marker_color("land", Color.RED)
    var pos = track(clip, Animation.TYPE_POSITION_3D, "Actor")
    clip.position_track_insert_key(pos, 0.0, Vector3(-1,0,0))
    clip.position_track_insert_key(pos, 1.0, Vector3(0,0.6,0))
    clip.position_track_insert_key(pos, 2.0, Vector3(1,0,0))
    clip.track_set_key_transition(pos, 0, 2.0)
    var rot = track(clip, Animation.TYPE_ROTATION_3D, "Actor")
    clip.rotation_track_insert_key(rot, 0, Quaternion(Vector3.UP, deg_to_rad(150.0)))
    clip.rotation_track_insert_key(rot, 2, Quaternion(Vector3.UP, deg_to_rad(-150.0)))
    var sc = track(clip, Animation.TYPE_SCALE_3D, "Actor")
    clip.scale_track_insert_key(sc, 0, Vector3(1,0.5,1))
    clip.scale_track_insert_key(sc, 2, Vector3(1.5,1,0.5))
    var color = track(clip, Animation.TYPE_VALUE, "Actor:material_override:albedo_color")
    clip.track_insert_key(color, 0.0, Color(1,0.25,0.5))
    clip.track_insert_key(color, 2.0, Color(0.3,0.6,1))
    var flag = track(clip, Animation.TYPE_VALUE, "Flag:visible")
    clip.value_track_set_update_mode(flag, Animation.UPDATE_DISCRETE)
    for time in [0.0,0.75,1.5]:
        clip.track_insert_key(flag, time, time != 0.75)
    var y = track(clip, Animation.TYPE_VALUE, "Flag:position:y")
    clip.track_set_interpolation_type(y, Animation.INTERPOLATION_CUBIC)
    for time in [0.0,0.5,1.5,2.0]:
        clip.track_insert_key(y, time, time*time - time)
    var energy = track(clip, Animation.TYPE_BEZIER, "Lamp:light_energy")
    clip.bezier_track_insert_key(energy, 0.0, 0.5, Vector2.ZERO, Vector2(0.35,0.6))
    clip.bezier_track_insert_key(energy, 2.0, 1.25, Vector2(-0.7,0.1))
    var event = track(clip, Animation.TYPE_METHOD, ".")
    for time in [0.0,0.5,1.5,2.0]:
        clip.track_insert_key(event, time, {"method":"mark","args":[time]})
    library.add_animation("flight",clip)
    var landing := Animation.new()
    var idx = track(landing, Animation.TYPE_POSITION_3D, "Actor")
    landing.position_track_insert_key(idx, 0, Vector3(1,0,0))
    landing.position_track_insert_key(idx, 1, Vector3.ZERO)
    library.add_animation("land",landing)
    assert(ResourceSaver.save(library,"res://motions.tres") == OK)
    quit()
''', 'utf8')
    invoke(STOCK, game, root / 'profile', ['--script', str(author), '--quit-after', '5'])
    (game / 'main.tscn').write_text('''[gd_scene format=3]
[ext_resource type="Script" path="res://lab.gd" id="1"]
[ext_resource type="AnimationLibrary" path="res://motions.tres" id="2"]
[sub_resource type="SphereMesh" id="Sphere"]
radial_segments = 24
rings = 12
[sub_resource type="StandardMaterial3D" id="Paint"]
[node name="Lab" type="Node3D"]
script = ExtResource("1")
[node name="Actor" type="MeshInstance3D" parent="."]
material_override = SubResource("Paint")
mesh = SubResource("Sphere")
[node name="Flag" type="Node3D" parent="."]
position = Vector3(4,0,8)
[node name="Lamp" type="DirectionalLight3D" parent="."]
rotation = Vector3(-0.3,0.4,0)
[node name="Camera" type="Camera3D" parent="."]
position = Vector3(0,0,3)
current = true
[node name="Player" type="AnimationPlayer" parent="."]
callback_mode_process = 2
callback_mode_method = 1
libraries/moves = ExtResource("2")
autoplay = "moves/flight"
''', 'utf8')
    (game / 'lab.gd').write_text('''extends Node3D

var trace: Array = []
var events: Array = []

func mark(time):
    events.append(time)

func start_anim(n):
    events.append("start=" + str(n))

func end_anim(n):
    events.append("end=" + str(n))

func switch_anim(a,b):
    events.append("switch=" + str(a) + "/" + str(b))

func changed(n):
    events.append("current=" + str(n))

func record(tag):
    var actor: MeshInstance3D = $Actor
    var color: Color = actor.material_override.albedo_color
    var p: AnimationPlayer = $Player
    var flag: Node3D = $Flag
    trace.append([tag, p.is_playing(), p.is_animation_active(), p.current_animation,
        p.assigned_animation, p.current_animation_position if p.is_animation_active() else 0.0,
        p.get_playing_speed(), p.get_queue(), actor.position.x, actor.position.y, actor.scale.x,
        actor.scale.z, actor.basis.x.x, actor.basis.x.z, color.r, color.b, flag.position.y,
        flag.visible, $Lamp.light_energy, events])
    events = []

func _ready():
    var p: AnimationPlayer = $Player
    p.animation_started.connect(start_anim)
    p.animation_finished.connect(end_anim)
    p.animation_changed.connect(switch_anim)
    p.current_animation_changed.connect(changed)
    record("autoplay")
    var clip := p.get_animation("moves/flight")
    trace.append([clip.resource_name, clip.length, clip.step, clip.get_track_count(),
        clip.track_get_path(0), clip.track_get_key_count(0), clip.track_get_key_transition(0,0),
        clip.method_track_get_name(7,0), clip.get_marker_time("takeoff"), clip.get_marker_color("land").r,
        p.find_animation(clip), p.find_animation_library(clip), p.get_animation_list()])
    p.advance(0.375)
    record("advance")
    p.pause()
    record("pause")
    p.advance(0.25)
    record("manual")
    p.play()
    p.advance(0.25)
    record("resume")
    p.seek(1.25, true, true)
    record("seek")
    p.play_backwards("moves/flight")
    p.advance(0.875)
    record("reverse")
    p.advance(0.5)
    record("start reached")
    p.play("moves/flight")
    p.queue("moves/land")
    p.advance(0.25)
    record("queued")
    p.advance(1.8)
    record("switch")
    p.advance(0.375)
    record("next")
    p.stop(true)
    record("keep")
    p.play_section_with_markers("moves/flight", "takeoff", "land")
    p.advance(0.25)
    record("markers")
    p.advance(1.35)
    record("section end")
    p.stop()
    record("reset")
    var dynamic_clip := Animation.new()
    var track := dynamic_clip.add_track(Animation.TYPE_ROTATION_3D)
    dynamic_clip.track_set_path(track, "Actor")
    dynamic_clip.rotation_track_insert_key(track, 0.0, Quaternion.IDENTITY)
    dynamic_clip.rotation_track_insert_key(track, 1.0, Quaternion(Vector3.UP, 1.2))
    dynamic_clip.loop_mode = Animation.LOOP_PINGPONG
    var lib := AnimationLibrary.new()
    lib.add_animation("sway", dynamic_clip)
    p.add_animation_library("", lib)
    p.play("sway")
    p.advance(0.75)
    record("sway")
    p.advance(0.5)
    record("turn")
    p.advance(0.5)
    record("return")
    p.stop(true)
    trace.append([dynamic_clip.rotation_track_interpolate(0, 0.5).get_angle(),
        Quaternion.from_euler(Vector3(0.0, 0.7, 0.0)).get_euler().y, lib.get_animation_list_size()])
''', 'utf8')
    return game


def run(root, targets=()):
    toolcheck()
    game = fixture(root)
    oracle = root / 'oracle.gd'
    oracle.write_text('''extends SceneTree
func _initialize():
    run.call_deferred()
func run():
    var scene = load("res://main.tscn").instantiate()
    root.add_child(scene)
    print("KEY_LAB=",JSON.stringify(scene.trace))
    quit()
''', 'utf8')
    log = invoke(STOCK, game, root / 'profile', ['--script', str(oracle), '--quit-after', '5'])
    trace = json.loads(next(line[8:] for line in log.splitlines() if line.startswith('KEY_LAB=')))
    (root / 'oracle.json').write_text(json.dumps(trace), 'utf8')
    for target in ['module', *targets]:
        out = root / target
        result = project_build(game, out, target, renderer='webgl3d')
        assert result['status'] == 'built', result.get('issues')
        assert 'animation3d' in result['features']
        if target == 'module':
            modules = json.loads((out / 'report/modules.json').read_text('utf8'))
            assert not modules.get('dist/spatial/skeleton.js') and not modules.get('dist/spatial/skin-gpu.js')
            subprocess.run(['node', HOME / 'tests/spatial_animation.mjs', out / 'payload/game.mjs',
                            root / 'oracle.json'], cwd=HOME, check=True)
        else:
            subprocess.run(['node', HOME / 'compat/spatial.cjs', out / 'payload', target, '--restore'],
                           cwd=HOME, check=True, timeout=150)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--chrome', action='store_true')
    parser.add_argument('--mini', action='store_true')
    args = parser.parse_args()
    work = HOME / '.work'
    work.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='anim3d-', dir=work) as temp:
        run(Path(temp), (['browser'] if args.chrome or args.mini else []) +
            (['wechat', 'douyin', 'taptap'] if args.mini else []))

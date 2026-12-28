"""Replay a 2D rig on the pinned Godot runtime and the exported Web module."""
import copy
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from rigid2d import build_payload, link, project_build, source
from p5_shared import compare, replay


PROJECT = '''config_version=5
[application]
config/name="Canvas rig"
run/main_scene="res://main.tscn"
config/features=PackedStringArray("4.8", "GL Compatibility")
[rendering]
renderer/rendering_method="gl_compatibility"
'''

SCENE = '''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[sub_resource type="SkeletonModificationStack2D" id="stack"]
strength = 0.625
[sub_resource type="Animation" id="bend"]
length = 1.0
tracks/0/type = "value"
tracks/0/path = NodePath("Rig/Hip:position")
tracks/0/keys = {"times": PackedFloat32Array(0,1), "transitions": PackedFloat32Array(1,1), "update": 0, "values": [Vector2(3,4),Vector2(11,8)]}
tracks/1/type = "value"
tracks/1/path = NodePath("Rig/Hip/Tip:rotation")
tracks/1/keys = {"times": PackedFloat32Array(0,1), "transitions": PackedFloat32Array(1,1), "update": 0, "values": [0.0,1.5707963268]}
[sub_resource type="AnimationLibrary" id="book"]
_data = {&"bend": SubResource("bend")}
[node name="Stage" type="Node2D"]
script = ExtResource("1")
[node name="Rig" type="Skeleton2D" parent="."]
position = Vector2(12,18)
rotation = 0.25
modification_stack = SubResource("stack")
[node name="Hip" type="Bone2D" parent="Rig"]
position = Vector2(3,4)
rest = Transform2D(1,0,0,1,3,4)
editor_settings/show_bone_gizmo = false
[node name="Tip" type="Bone2D" parent="Rig/Hip"]
position = Vector2(8,6)
rest = Transform2D(1,0,0,1,8,6)
auto_calculate_length_and_angle = false
length = 7.5
bone_angle = 45.0
[node name="Socket" type="Node2D" parent="Rig/Hip/Tip"]
position = Vector2(2,3)
[node name="Loose" type="Bone2D" parent="Rig/Hip/Tip/Socket"]
rest = Transform2D(1,0,0,1,0,0)
auto_calculate_length_and_angle = false
[node name="Mesh" type="Polygon2D" parent="."]
position = Vector2(13,19)
scale = Vector2(1.5,0.75)
offset = Vector2(2,-1)
polygon = PackedVector2Array(0,0, 9,0, 9,9, 0,9)
uv = PackedVector2Array(0,0, 1,0, 1,1, 0,1)
polygons = [PackedInt32Array(0,1,2), PackedInt32Array(0,2,3)]
skeleton = NodePath("../Rig")
bones = ["Hip", PackedFloat32Array(1,1,0,1), "Hip/Tip", PackedFloat32Array(0,3,1,1)]
[node name="Player" type="AnimationPlayer" parent="."]
libraries/ = SubResource("book")
callback_mode_process = 2
'''

SCRIPT = '''extends Node2D
@onready var rig: Skeleton2D = $Rig
@onready var hip: Bone2D = $Rig/Hip
@onready var tip: Bone2D = $Rig/Hip/Tip
@onready var socket: Node2D = $Rig/Hip/Tip/Socket
@onready var mesh: Polygon2D = $Mesh
@onready var player: AnimationPlayer = $Player
var reports: Array = []
var setups := 0

func rebuilt():
    setups += 1

func record():
    var rest := tip.get_skeleton_rest()
    reports.append([rig.get_bone_count(), hip.get_index_in_skeleton(), tip.get_index_in_skeleton(),
        rig.get_bone(0) == hip, setups, hip.position.x, hip.position.y, tip.rotation,
        rest.origin.x, rest.origin.y, socket.global_position.x, socket.global_position.y])

func _ready():
    rig.bone_setup_changed.connect(rebuilt)
    var stack := rig.get_modification_stack()
    reports.append([rig.get_skeleton() == rig.get_skeleton(), stack.get_skeleton() == rig, stack.get_is_setup(),
        stack.get_enabled(), stack.strength, hip.get_autocalculate_length_and_angle(), hip.get_length(),
        hip.get_bone_angle(), tip.get_length(), tip.get_bone_angle(),
        rig.get_bone_local_pose_override(1).origin.x, rig.get_bone_local_pose_override(1).origin.y])
    record()
    tip.position = Vector2(6,8)
    hip.set_autocalculate_length_and_angle(true)
    tip.set_bone_angle(0.5)
    tip.set_length(12.0)
    reports.append([hip.get_length(), hip.get_bone_angle(), tip.get_length(), tip.get_bone_angle()])
    tip.apply_rest()
    var extra := Bone2D.new()
    extra.name = "Other"
    extra.set_autocalculate_length_and_angle(false)
    extra.set_rest(Transform2D(0.0, Vector2(5,6)))
    rig.add_child(extra)
    record()
    rig.move_child(extra, 0)
    record()
    rig.remove_child(extra)
    record()
    extra.free()
    var bind := hip.get_rest()
    hip.rest = Transform2D(0.0, Vector2(8,9))
    hip.apply_rest()
    record()
    hip.rest = bind
    hip.apply_rest()
    record()
    var pose := Transform2D(0.0, Vector2(15,20))
    rig.set_modification_stack(null)
    rig.set_bone_local_pose_override(0, pose, 0.5, false)
    rig.execute_modifications(0.1, 0)
    reports.append([stack.get_is_setup(), rig.get_bone_local_pose_override(0).origin.x, hip.position.x])
    rig.set_modification_stack(stack)
    rig.execute_modifications(0.1, 1)
    record()
    rig.execute_modifications(0.1, 0)
    record()
    rig.execute_modifications(0.1, 0)
    record()
    hip.position = Vector2(13,20)
    rig.set_bone_local_pose_override(0, pose, 0.5, true)
    rig.execute_modifications(0.1, 0)
    record()
    rig.execute_modifications(0.1, 0)
    record()
    reports.append([mesh.get_skeleton() == ^"../Rig", mesh.get_bone_count(), mesh.get_bone_path(0) == ^"Hip",
        mesh.get_bone_weights(1)[1], mesh.bones.size()])
    mesh.add_bone(^"Hip", PackedFloat32Array([0.0, 0.0, 0.0, 0.0]))
    mesh.set_bone_path(2, ^"Hip/Tip")
    mesh.set_bone_weights(2, PackedFloat32Array([2.0, 0.0, 0.0, 0.0]))
    reports.append([mesh.get_bone_count(), mesh.get_bone_path(2) == ^"Hip/Tip", mesh.get_bone_weights(2)[0]])
    mesh.erase_bone(2)
    player.play(&"bend")
    player.advance(0.5)
    record()
    player.seek(1.0, true)
    record()
'''

# Use native Node2D and Bone2D matrices and the compatibility renderer's
# 16-bit weight conversion. The exported comparison reads actual draw commands.
NATIVE = '''
    var to_mesh := mesh.global_transform.affine_inverse() * rig.global_transform
    var first := hip.transform * hip.get_skeleton_rest().affine_inverse()
    var second := hip.transform * tip.transform * tip.get_skeleton_rest().affine_inverse()
    for i in mesh.polygon.size():
        var source := to_mesh.affine_inverse() * (mesh.polygon[i] + mesh.offset)
        var a := mesh.get_bone_weights(0)[i]
        var b := mesh.get_bone_weights(1)[i]
        var p := to_mesh * ((first * source) * (floorf(65535.0*a/(a+b))/65535.0)
            + (second * source) * (floorf(65535.0*b/(a+b))/65535.0))
        reports.append([p.x, p.y])
    print("RIG2D=",JSON.stringify(reports))
    get_tree().quit()
'''

DRIVER = '''
const stage=pkg.instantiateScene(),room=pkg.entryNode(stage),game=pkg.createGame(stage)
const commands=[]
room.mesh.drawCommands([1,0,0,1,0,0],commands)
const command=commands[0]
if(command.mesh.indices.length!==6||command.mesh.uv.length!==4)throw Error("invalid mesh")
for(const p of command.points)room.reports.push([p.x,p.y])
console.log(JSON.stringify(room.reports))
'''


def fixture(project, scene=SCENE, script=SCRIPT):
    project.mkdir()
    (project / 'project.godot').write_text(PROJECT, 'utf8')
    (project / 'main.tscn').write_text(scene, 'utf8')
    (project / 'main.gd').write_text(script, 'utf8')


def native(folder):
    project = folder / 'native'
    fixture(project, script=SCRIPT + NATIVE)
    log = source.invoke(source.STOCK, project, folder / 'profile', ['--fixed-fps', '60', '--quit-after', '3'])
    rows = json.loads(next(line[6:] for line in log.splitlines() if line.startswith('RIG2D=')))
    assert len(rows) == 22 and rows[4][:5] == [3, 1, 2, False, 2]
    assert [r[5] for r in rows[9:14]] == [3, 9, 9, 14, 13]
    return rows


def invalid(project, raw, trace):
    for name, key, value, code in [
        ('Tip', 'rest', {'k': 'Transform2D', 'v': [1, 0, 2, 0, 0, 0]}, 'SKELETON_BIND_POSE'),
        ('Mesh', 'bones', {'k': 'Array', 'v': ['Hip']}, 'SKELETON_WEIGHTS'),
        ('Mesh', 'skeleton', '../Rig/Hip', 'SKELETON_PATH'),
        ('Rig', 'modification_stack', 'bad', 'SKELETON_STACK'),
    ]:
        broken = copy.deepcopy(raw)
        nodes = broken['scenes']['res://main.tscn']['nodes']
        next(n for n in nodes if n['name'] == name)['props'].append([key, value])
        try:
            _, _, errors = link(project, broken, trace)
        except source.Unsupported as err:
            errors = [err.issue]
        assert any(e['code'] == code for e in errors), (code, errors)


def check(folder):
    project = folder / 'project'
    fixture(project)
    expected = native(folder)
    raw, trace, issues = source.extract(project)
    assert not issues, issues
    invalid(project, raw, trace)
    ir, files, issues = link(project, raw, trace)
    assert not issues, issues
    ids = {item['id'] for item in ir['features']}
    assert {'polygon_skin2d', 'polygon_mesh', 'skeleton2d', 'skeleton_stack'} <= ids, ids
    for renderer in ('canvas2d', 'webgl2'):
        out = folder / renderer
        out.mkdir()
        build_payload(out, 'module', ir, files, renderer=renderer)
        modules = source.read(out / 'report/modules.json')
        assert all('dist/' + name + '.js' in modules for name in ('skeleton', 'polygon-skin'))
        actual = replay(out / 'payload/game.mjs', DRIVER)
        compare(actual, expected, tolerance=.0002)
        print('PASS', renderer, len(actual), '2D skeleton, socket, animation and skinning records')
    small = folder / 'plain'
    fixture(small, '''[gd_scene format=3]
[node name="Mesh" type="Polygon2D"]
polygon = PackedVector2Array(0,0, 5,0, 2,5)
''', 'extends Polygon2D\n')
    result = project_build(small, folder / 'trimmed', 'wechat')
    assert result['status'] == 'built', result['issues']
    assert not any('dist/' + name + '.js' in result['modules'] for name in ('skeleton', 'polygon-skin'))
    print('PASS plain polygon excludes the 2D skeleton and CPU skinning')


if __name__ == '__main__':
    source.toolcheck()
    base = source.HOME / '.work'
    base.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='skeleton2d-', dir=base) as folder:
        check(Path(folder))

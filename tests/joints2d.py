"""Run the same joint scene on the pinned Godot engine and both 2D exports."""
import copy
import json
import math
from pathlib import Path
from tempfile import TemporaryDirectory

from rigid2d import build_payload, link, project_build, replay, source

PROJECT = '''config_version=5
[application]
config/name="Joint constraints"
run/main_scene="res://main.tscn"
config/features=PackedStringArray("4.8", "GL Compatibility")
[physics]
2d/default_gravity=0.0
2d/default_linear_damp=0.0
2d/default_angular_damp=0.0
[rendering]
renderer/rendering_method="gl_compatibility"
'''

SCENE = '''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[sub_resource type="CircleShape2D" id="disk"]
radius = 1.0
[node name="Lab" type="Node2D"]
script = ExtResource("1")
[node name="Pin" type="PinJoint2D" parent="."]
position = Vector2(16,0)
node_a = NodePath("../Base")
node_b = NodePath("../Wheel")
motor_enabled = true
motor_target_velocity = 3.0
[node name="Base" type="StaticBody2D" parent="."]
[node name="Wheel" type="RigidBody2D" parent="."]
position = Vector2(16,0)
inertia = 4.0
can_sleep = false
linear_velocity = Vector2(42,0)
[node name="Shape" type="CollisionShape2D" parent="Wheel"]
shape = SubResource("disk")
[node name="Swing" type="RigidBody2D" parent="."]
position = Vector2(20,16)
inertia = 48.0
can_sleep = false
linear_velocity = Vector2(18,0)
[node name="Shape" type="CollisionShape2D" parent="Swing"]
shape = SubResource("disk")
[node name="Hinge" type="PinJoint2D" parent="."]
position = Vector2(20,0)
node_a = NodePath("../Base")
node_b = NodePath("../Swing")
softness = 0.08
angular_limit_enabled = true
angular_limit_lower = -0.03
angular_limit_upper = 0.03
[node name="Bob" type="RigidBody2D" parent="."]
position = Vector2(100,40)
mass = 2.0
can_sleep = false
[node name="Shape" type="CollisionShape2D" parent="Bob"]
shape = SubResource("disk")
[node name="Spring" type="DampedSpringJoint2D" parent="."]
position = Vector2(100,0)
node_a = NodePath("../Base")
node_b = NodePath("../Bob")
length = 40.0
rest_length = 24.0
stiffness = 18.0
damping = 1.5
[node name="Slider" type="RigidBody2D" parent="."]
position = Vector2(200,24)
can_sleep = false
linear_velocity = Vector2(30,180)
[node name="Shape" type="CollisionShape2D" parent="Slider"]
shape = SubResource("disk")
[node name="Track" type="GrooveJoint2D" parent="."]
position = Vector2(200,0)
node_a = NodePath("../Base")
node_b = NodePath("../Slider")
length = 36.0
initial_offset = 24.0
[node name="Left" type="RigidBody2D" parent="."]
position = Vector2(290,0)
lock_rotation = true
can_sleep = false
linear_velocity = Vector2(40,0)
[node name="Right" type="RigidBody2D" parent="."]
position = Vector2(310,0)
mass = 3.0
lock_rotation = true
can_sleep = false
linear_velocity = Vector2(-20,0)
'''

SCRIPT = '''extends Node2D
@onready var pin: PinJoint2D = $Pin
@onready var hinge: PinJoint2D = $Hinge
@onready var wheel: RigidBody2D = $Wheel
@onready var swing: RigidBody2D = $Swing
@onready var bob: RigidBody2D = $Bob
@onready var slider: RigidBody2D = $Slider
@onready var spring: DampedSpringJoint2D = $Spring
@onready var track: GrooveJoint2D = $Track
@onready var left: RigidBody2D = $Left
@onready var right: RigidBody2D = $Right
var pair := PinJoint2D.new()
var tick := 0
var reports: Array = []

func bindings():
    reports.append([tick, pair.get_rid().is_valid(), PhysicsServer2D.joint_get_type(pair.get_rid()),
        left.get_collision_exceptions().size(), right.get_collision_exceptions().size(),
        pair.get_exclude_nodes_from_collision(), PhysicsServer2D.joint_is_disabled_collisions_between_bodies(pair.get_rid())])

func _ready():
    reports.append([pin.node_a == ^"../Base", pin.get_node_b() == ^"../Wheel", pin.is_motor_enabled(),
        pin.motor_target_velocity, hinge.is_angular_limit_enabled(), hinge.softness, hinge.angular_limit_lower,
        hinge.angular_limit_upper, spring.length, spring.rest_length, spring.stiffness, spring.damping,
        track.length, track.initial_offset, PhysicsServer2D.joint_get_type(pin.get_rid()),
        PhysicsServer2D.joint_get_type(spring.get_rid()), PhysicsServer2D.joint_get_type(track.get_rid())])
    pair.position = Vector2(300,0)
    pair.node_a = ^"../Left"
    pair.set_node_b(^"../Right")
    pair.bias = 0.4
    bindings()
    add_child(pair)
    bindings()

func sample(body: RigidBody2D, index: int):
    reports.append([tick,index,body.position.x,body.position.y,body.rotation,
        body.linear_velocity.x,body.linear_velocity.y,body.angular_velocity])

func _physics_process(_delta: float):
    tick += 1
    sample(wheel,0)
    sample(swing,1)
    sample(bob,2)
    sample(slider,3)
    sample(left,4)
    sample(right,5)
    if tick == 2:
        var rid := pin.get_rid()
        PhysicsServer2D.pin_joint_set_param(rid,PhysicsServer2D.PIN_JOINT_MOTOR_TARGET_VELOCITY,-2.0)
        PhysicsServer2D.joint_set_param(rid,PhysicsServer2D.JOINT_PARAM_BIAS,0.7)
        reports.append([tick,pin.motor_target_velocity,pin.bias,
            PhysicsServer2D.pin_joint_get_param(rid,PhysicsServer2D.PIN_JOINT_MOTOR_TARGET_VELOCITY),
            PhysicsServer2D.joint_get_param(rid,PhysicsServer2D.JOINT_PARAM_BIAS)])
    if tick == 3:
        spring.rest_length = 18.0
        spring.set_stiffness(28.0)
        spring.damping = 2.0
        pair.disable_collision = false
        bindings()
    if tick == 4:
        spring.length = 48.0
        track.length = 64.0
        pair.node_b = NodePath()
        bindings()
        right.linear_velocity = Vector2(30,0)
    if tick == 5:
        pair.node_b = ^"../Right"
        pair.set_exclude_nodes_from_collision(true)
        bindings()
        pin.set_motor_enabled(false)
        reports.append([tick, PhysicsServer2D.pin_joint_get_flag(pin.get_rid(),PhysicsServer2D.PIN_JOINT_FLAG_MOTOR_ENABLED)])
    if tick == 6:
        remove_child(right)
        bindings()
        add_child(right)
        pair.node_b = ^"../Right"
        bindings()
        pair.node_b = NodePath()
        pair.node_b = ^"../Right"
        bindings()
    if tick == 7:
        remove_child(pair)
        bindings()
        add_child(pair)
        bindings()
        spring.rest_length = 0.0
        reports.append([tick, spring.rest_length,
            PhysicsServer2D.damped_spring_joint_get_param(spring.get_rid(),PhysicsServer2D.DAMPED_SPRING_REST_LENGTH)])
    if tick == 8:
        slider.linear_velocity = Vector2(9,-60)
        PhysicsServer2D.damped_spring_joint_set_param(spring.get_rid(),PhysicsServer2D.DAMPED_SPRING_DAMPING,4.0)
        reports.append([tick,spring.damping,
            PhysicsServer2D.damped_spring_joint_get_param(spring.get_rid(),PhysicsServer2D.DAMPED_SPRING_DAMPING)])
    if tick == 9:
        pair.queue_free()
        hinge.angular_limit_enabled = false
    if tick == 10:
        reports.append([tick,left.get_collision_exceptions().size(),right.get_collision_exceptions().size()])
'''


def fixture(project, scene=SCENE, script=SCRIPT):
    project.mkdir()
    (project / 'project.godot').write_text(PROJECT, 'utf8')
    (project / 'main.tscn').write_text(scene, 'utf8')
    (project / 'main.gd').write_text(script, 'utf8')


def native(folder):
    path = folder / 'native'
    fixture(path, script=SCRIPT + '''
    if tick == 12:
        print("JOINT2D=",JSON.stringify(reports))
        get_tree().quit()
''')
    log = source.invoke(source.STOCK, path, folder / 'profile', ['--fixed-fps', '60', '--quit-after', '16'])
    records = json.loads(next(row[8:] for row in log.splitlines() if row.startswith('JOINT2D=')))
    assert records[0][-3:] == [0, 2, 1] and records[1][2:5] == [3, 0, 0] and records[2][2:5] == [0, 1, 1]
    assert [r[2] for r in records if len(r) == 7 and r[0] == 6] == [3, 3, 0]
    assert [7, 0, 48] in records and [10, 0, 0] in records
    return records


def compare(actual, expected):
    count = 0
    assert len(actual) == len(expected), (len(actual), len(expected))
    for i, (row, reference) in enumerate(zip(actual, expected)):
        assert len(row) == len(reference), (i, row, reference)
        for x, y in zip(row, reference):
            if isinstance(y, bool):
                assert x is y, (i, row, reference)
            else:
                assert type(x) in (int, float) and math.isclose(x, y, abs_tol=.0002), (i, row, reference)
            count += 1
    return count


def check(folder):
    project = folder / 'project'
    fixture(project)
    expected = native(folder)
    raw, trace, issues = source.extract(project)
    assert not issues, issues
    ir, files, issues = link(project, raw, trace)
    assert not issues, issues
    features = {item['id'] for item in ir['features']}
    assert {'rigid', 'joints2d', 'joint_server2d'} <= features, features
    for field, value, code in [('bias', 'invalid', 'JOINT_PARAMETER'), ('node_a', 0, 'JOINT_PATH')]:
        broken = copy.deepcopy(raw)
        nodes = broken['scenes']['res://main.tscn']['nodes']
        next(n for n in nodes if n['path'] == './Pin')['props'].append([field, value])
        try:
            _, _, errors = link(project, broken, trace)
        except source.Unsupported as error:
            errors = [error.issue]
        assert any(e['code'] == code for e in errors), errors
    for backend in ('planck', 'rapier'):
        output = folder / backend
        output.mkdir()
        build_payload(output, 'module', ir, files, physics=backend)
        modules = source.read(output / 'report/modules.json')
        assert all('dist/' + name + '.js' in modules for name in
                   ('joint', 'joint-pin', 'joint-spring', 'joint-groove', 'joint-step', 'joint-server'))
        count = compare(replay(output), expected)
        print('PASS', backend, count, 'Godot joint values across', len(expected), 'records')
    # A single authored pin needs neither server accessors nor the other solvers.
    small = folder / 'pin'
    fixture(small, SCENE.split('[node name="Swing"')[0], 'extends Node2D\n')
    result = project_build(small, folder / 'trimmed', 'wechat')
    assert result['status'] == 'built', result['issues']
    assert 'dist/joint-pin.js' in result['modules']
    assert not any('dist/joint-' + name + '.js' in result['modules'] for name in ('groove', 'spring', 'server'))
    print('PASS single pin keeps only its joint type')


if __name__ == '__main__':
    source.toolcheck()
    base = source.HOME / '.work'
    base.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='joints2d-', dir=base) as folder:
        check(Path(folder))

"""Compare serialized, nested and inherited SceneState rows before instantiation."""
from pathlib import Path
import os
import shutil
from tempfile import TemporaryDirectory

from p5_shared import HOME, TESTS, compare, oracle, replay
from web_preloader import DRIVER, NATIVE
from cli import project_build
from source import toolcheck

FILES = {
    'main.tscn': '''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[node name="Main" type="Node"]
script = ExtResource("1")
''',
    'main.gd': '''extends Node

const LEVEL := preload("res://level.tscn")
const BASE := preload("res://base.tscn")
const NESTED := preload("res://nested.tscn")

func exercise():
    var data: SceneState = LEVEL.get_state()
    var base := data.get_base_scene_state()
    var rows := [[data == LEVEL.get_state(), base == BASE.get_state(), base.get_base_scene_state() == null,
        data is SceneState, data.get_class(), data.get_node_instance(0) == BASE]]
    for packed: PackedScene in [LEVEL, BASE, NESTED]:
        var state := packed.get_state()
        rows.append([state.get_path(), state.get_node_count(), state.get_connection_count()])
        for i in state.get_node_count():
            var instance := state.get_node_instance(i)
            var groups := state.get_node_groups(i)
            groups.append("extra")
            rows.append([i, state.get_node_name(i), state.get_node_type(i), str(state.get_node_path(i)),
                str(state.get_node_path(i, true)), str(state.get_node_owner_path(i)), state.get_node_index(i),
                state.get_node_groups(i), state.is_node_instance_placeholder(i), state.get_node_instance_placeholder(i),
                instance == NESTED, instance == null, state.get_node_property_count(i)])
            for j in state.get_node_property_count(i):
                var key := state.get_node_property_name(i, j)
                var value: Variant = state.get_node_property_value(i, j)
                if key == &"script":
                    rows.append([key, (value as Resource).resource_path])
                elif key == &"prefab":
                    rows.append([key, value == NESTED])
                else:
                    rows.append([key, str(value)])
        for i in state.get_connection_count():
            rows.append([str(state.get_connection_source(i)), state.get_connection_signal(i),
                str(state.get_connection_target(i)), state.get_connection_method(i),
                state.get_connection_flags(i), state.get_connection_binds(i), state.get_connection_unbinds(i)])
    return rows
''',
    'level.tscn': '''[gd_scene format=3]
[ext_resource type="PackedScene" path="res://base.tscn" id="1"]
[node name="Level" instance=ExtResource("1")]
score = 11
[node name="Target" parent="." index="0"]
position = Vector2(24, 5)
[node name="New" type="Node" parent="." groups=["late"]]
''',
    'base.tscn': '''[gd_scene format=3]
[ext_resource type="Script" path="res://base.gd" id="1"]
[ext_resource type="PackedScene" path="res://nested.tscn" id="2"]
[node name="Base" type="Node" groups=["entry"]]
script = ExtResource("1")
score = 4
prefab = ExtResource("2")
tint = Color(0.25, 0.5, 0.75, 1)
items = [1, 2, "blue"]
[node name="Target" type="Node2D" parent="." groups=["a", "geometry"]]
unique_name_in_owner = true
position = Vector2(3, 4)
[node name="Alarm" type="Timer" parent="Target"]
wait_time = 1.5
one_shot = true
[node name="Child" parent="." instance=ExtResource("2")]
[connection signal="timeout" from="Target/Alarm" to="." method="wake" flags=6]
''',
    'base.gd': '''extends Node
@export var score: int
@export var tint: Color
@export var items: Array
@export var prefab: PackedScene
func wake():
    score += 1
''',
    'nested.tscn': '''[gd_scene format=3]
[node name="Nested" type="Node"]
[node name="Leaf" type="Node" parent="."]
''',
}


def fixture(project):
    project.mkdir()
    shutil.copy(TESTS / 'web_services/project.godot', project)
    for name, content in FILES.items():
        (project / name).write_text(content, 'utf8')


def run(work):
    project = work / 'project'
    fixture(project)
    expected = oracle(project, NATIVE)
    assert expected[0] == [True, True, True, True, 'SceneState', True], expected
    assert any('timeout' in row and 'wake' in row and 6 in row for row in expected), expected
    for renderer in ('webgl2', 'webgl3d'):
        out = work / renderer
        result = project_build(project, out, 'module', renderer=renderer, single_package=True)
        assert result['status'] == 'built', result.get('issues', result)
        assert 'dist/scene-state.js' in result['modules'], result['modules']
        compare(replay(out / 'payload/game.mjs', DRIVER), expected, renderer)
        print('PASS', renderer, len(expected), 'authored SceneState rows including inherited and nested scenes')


if __name__ == '__main__':
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with TemporaryDirectory(dir=HOME / '.work', prefix='web-scene-state-') as folder:
        os.environ['GDMINI_TEMP'] = folder
        run(Path(folder))

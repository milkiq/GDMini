"""Native ClassDB metadata filtered to the portable runtime surface."""
from pathlib import Path
from tempfile import TemporaryDirectory
import os
import shutil

from p5_shared import HOME, TESTS, compare, oracle, replay
from web_preloader import DRIVER, NATIVE
from cli import project_build
from source import toolcheck

MAIN = '''extends Node

func exercise():
    var rows := []
    var names := ClassDB.get_class_list()
    var nodes := ClassDB.get_inheriters_from_class(&"Node")
    rows.append([names.has("CanvasItem"), names.has("Timer"), nodes.has("Node2D"),
        nodes.has("Timer"), nodes.has("Node"), nodes.has("Resource")])
    for key: StringName in [&"Node", &"Node2D", &"Timer", &"Sprite2D"]:
        rows.append([key, ClassDB.class_exists(key), ClassDB.is_parent_class(key, &"Node"),
            ClassDB.is_parent_class(key, &"Object"), ClassDB.get_parent_class(key),
            ClassDB.can_instantiate(key), ClassDB.is_class_exposed(key), ClassDB.is_class_enabled(key),
            ClassDB.class_get_api_type(key)])
    rows.append([ClassDB.class_exists(&"__proto__"), ClassDB.class_exists(&"constructor"),
        ClassDB.class_exists(&"MissingGameClass"), ClassDB.is_parent_class(&"Object", &"Node")])
    rows.append([ClassDB.class_has_method(&"Node2D", &"add_child"),
        ClassDB.class_has_method(&"Node2D", &"add_child", true),
        ClassDB.class_has_method(&"Timer", &"start", true),
        ClassDB.class_has_method(&"Timer", &"bad"),
        ClassDB.class_get_method_argument_count(&"Timer", &"start"),
        ClassDB.class_get_method_argument_count(&"Node2D", &"add_child"),
        ClassDB.class_get_method_argument_count(&"Node2D", &"get_parent")])
    rows.append([ClassDB.class_get_property_getter(&"Sprite2D", &"position"),
        ClassDB.class_get_property_setter(&"Node2D", &"position"),
        ClassDB.class_get_property_getter(&"Timer", &"wait_time"),
        ClassDB.class_get_property_setter(&"Timer", &"wait_time")])
    var signal_info := ClassDB.class_get_signal(&"Timer", &"timeout")
    var own := ClassDB.class_get_signal_list(&"Timer", true)
    rows.append([ClassDB.class_has_signal(&"Timer", &"ready"), ClassDB.class_has_signal(&"Timer", &"timeout"),
        ClassDB.class_has_signal(&"Sprite2D", &"timeout"), signal_info["name"], signal_info["args"].size(),
        own.size(), own[0]["name"]])
    rows.append([ClassDB.class_has_integer_constant(&"Timer", &"TIMER_PROCESS_IDLE"),
        ClassDB.class_get_integer_constant(&"Timer", &"TIMER_PROCESS_IDLE"),
        ClassDB.class_get_integer_constant_list(&"Timer", true),
        ClassDB.class_has_enum(&"Timer", &"TimerProcessCallback"),
        ClassDB.class_get_enum_list(&"Timer", true),
        ClassDB.class_get_enum_constants(&"Timer", &"TimerProcessCallback"),
        ClassDB.class_get_integer_constant_enum(&"Timer", &"TIMER_PROCESS_IDLE"),
        ClassDB.is_class_enum_bitfield(&"Timer", &"TimerProcessCallback"),
        ClassDB.is_class_enum_bitfield(&"Node", &"ConnectFlags")])
    return rows
'''


def fixture(project):
    project.mkdir()
    shutil.copy(TESTS / 'web_services/project.godot', project)
    (project / 'main.tscn').write_text('''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[node name="Main" type="Node"]
script = ExtResource("1")
''', 'utf8')
    (project / 'main.gd').write_text(MAIN, 'utf8')


def run(work):
    project = work / 'project'
    fixture(project)
    expected = oracle(project, NATIVE)
    assert expected[0] == [True, True, True, True, False, False], expected
    assert expected[6][:4] == [True, False, True, False], expected
    for renderer in ('webgl2', 'webgl3d'):
        out = work / renderer
        result = project_build(project, out, 'module', renderer=renderer, single_package=True)
        assert result['status'] == 'built', result.get('issues', result)
        assert 'dist/class-database.js' in result['modules'], result['modules']
        compare(replay(out / 'payload/game.mjs', DRIVER), expected, renderer)
        assert 'EditorInterface' not in (out / 'payload/game.mjs').read_text('utf8')
        print('PASS', renderer, len(expected), 'class, method, property, signal and enum queries')


if __name__ == '__main__':
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with TemporaryDirectory(dir=HOME / '.work', prefix='web-class-db-') as folder:
        os.environ['GDMINI_TEMP'] = folder
        run(Path(folder))

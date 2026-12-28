"""A ResourcePreloader is the sole owner of both scene dependencies."""
from pathlib import Path
from tempfile import TemporaryDirectory
import os
import shutil

from p5_shared import HOME, TESTS, compare, oracle, replay
from cli import project_build
from source import Unsupported, toolcheck


SCENE = '''[gd_scene load_steps=4 format=3]

[ext_resource type="Script" path="res://main.gd" id="1"]
[ext_resource type="PackedScene" path="res://first.tscn" id="2"]
[ext_resource type="PackedScene" path="res://second.tscn" id="3"]

[node name="Main" type="Node"]
script = ExtResource("1")

[node name="Shelf" type="ResourcePreloader" parent="."]
resources = [PackedStringArray("alpha", "beta"), [ExtResource("2"), ExtResource("3")]]
'''

SCRIPT = '''extends Node

func exercise():
    var rows := []
    var shelf := $Shelf as ResourcePreloader
    var a := shelf.get_resource("alpha") as PackedScene
    var b := shelf.get_resource("beta") as PackedScene
    var item := b.instantiate()
    rows.append([shelf.get_resource_list(), shelf.has_resource("beta"), a != b, item.name, item.scene_file_path])
    item.free()
    var other := ResourcePreloader.new()
    other.add_resource("z", a)
    other.add_resource("x", b)
    other.add_resource("z", b)
    other.add_resource("z", a)
    rows.append([other.get_resource_list(), other.get_resource("z") == a,
        other.get_resource("z 2") == b, other.get_resource("z 3") == a])
    other.rename_resource("x", "z")
    other.rename_resource("z", "A")
    other.add_resource("__proto__", b)
    rows.append([other.get_resource_list(), other.get_resource("z 4") == b, other.has_resource("x")])
    var table: Array = other.resources
    var copy := ResourcePreloader.new()
    copy.resources = table
    other.remove_resource("z 2")
    other.remove_resource("A")
    rows.append([other.get_resource_list(), copy.get_resource_list(),
        copy.get_resource("A") == a, copy.get_resource("__proto__") == b])
    var names := copy.get_resource_list()
    names.clear()
    rows.append([copy.has_resource("A"), copy.get_resource_list(), shelf.get_resource_list()])
    copy.free()
    other.free()
    return rows
'''

NATIVE = '''extends SceneTree

func _initialize():
    call_deferred("go")

func go():
    var page = load("res://main.tscn").instantiate()
    root.add_child(page)
    var out := FileAccess.open("res://.godot/probe.json", FileAccess.WRITE)
    out.store_string(JSON.stringify(page.exercise()))
    out.close()
    quit()
'''

DRIVER = '''
const spatial=!pkg.entryNode,game=spatial?pkg.createGame({}).startGame():pkg.createGame()
const root=spatial?game.tree.current_scene:pkg.entryNode(game.tree.root)
console.log(JSON.stringify(root.exercise()))
'''


def fixture(project):
    project.mkdir()
    shutil.copy(TESTS / 'web_services/project.godot', project)
    (project / 'main.tscn').write_text(SCENE, 'utf8')
    (project / 'main.gd').write_text(SCRIPT, 'utf8')
    for name in ('First', 'Second'):
        (project / (name.lower() + '.tscn')).write_text(
            f'[gd_scene format=3]\n[node name="{name}" type="Node"]\n', 'utf8')


def add_shape_fixture(project):
    scene = SCENE.replace('load_steps=4', 'load_steps=5').replace('[node name="Main"',
        '[sub_resource type="RectangleShape2D" id="box"]\nsize = Vector2(6, 9)\n\n[node name="Main"')
    scene += '''
[node name="Shapes" type="ResourcePreloader" parent="."]
resources = [PackedStringArray("box"), [SubResource("box")]]
'''
    script = SCRIPT.replace('    return rows', '''    var shapes := $Shapes as ResourcePreloader
    var copied := shapes.duplicate() as ResourcePreloader
    var shape := copied.get_resource("box") as RectangleShape2D
    rows.append([copied.get_resource_list(), shape == shapes.get_resource("box"), shape.size.x, shape.size.y])
    copied.free()
    return rows''')
    (project / 'main.tscn').write_text(scene, 'utf8')
    (project / 'main.gd').write_text(script, 'utf8')


def check_tables():
    from dependencies import validate_preloader
    spec = {'scenes': {'res://first.tscn': {}}}
    scene = {'k': 'PackedScene', 'path': 'res://first.tscn'}
    def table(names, resources):
        return {'k': 'Array', 'v': [{'k': 'Array', 'v': names}, {'k': 'Array', 'v': resources}]}
    assert validate_preloader(table(['hero'], [scene]), spec, 'Shelf') == [scene]
    for bad in (None, table([], [scene]), table(['bad'], [None]), table([5], [scene]),
                table(['bad'], [{'k': 'PackedScene', 'path': 'res://unknown.tscn'}]),
                table(['bad'], [{'k': 'Texture2D', 'path': 'res://first.tscn'}])):
        try:
            validate_preloader(bad, spec, 'Shelf')
        except Unsupported as exc:
            assert exc.issue['code'] == 'PRELOADER_RESOURCES', exc.issue
        else:
            raise AssertionError('invalid preload table accepted')


def run(work):
    check_tables()
    project = work / 'project'
    fixture(project)
    expected = oracle(project, NATIVE)
    assert expected[0] == [['alpha', 'beta'], True, True, 'Second', 'res://second.tscn'], expected
    for renderer in ('webgl3d', 'webgl2'):
        if renderer == 'webgl2':
            add_shape_fixture(project)
            expected = oracle(project, NATIVE)
            assert expected[-1] == [['box'], True, 6, 9], expected
        out = work / renderer
        result = project_build(project, out, 'module', renderer=renderer, single_package=True)
        assert result['status'] == 'built', result.get('issues', result)
        assert 'dist/resource-preloader.js' in result['modules'], result['modules']
        assert 'resource_preloader' in result['features'], result['features']
        actual = replay(out / 'payload/game.mjs', DRIVER)
        compare(actual, expected, renderer)
        print('PASS', renderer, 'preloaded-only scenes, duplicate names, shared handles and fresh lists')


if __name__ == '__main__':
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with TemporaryDirectory(dir=HOME / '.work', prefix='web-preloader-') as folder:
        os.environ['GDMINI_TEMP'] = folder
        run(Path(folder))

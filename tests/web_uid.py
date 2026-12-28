"""Persistent scene UIDs, text APIs on narrow hosts and exact int64 lookups."""
import os
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory

from p5_shared import HOME, TESTS, compare, oracle, replay
from web_preloader import DRIVER, NATIVE
from cli import project_build
from source import toolcheck

UIDS = ['uid://cabcdefghijka', 'uid://cabcdefghijkb']
MAIN = '''extends Node

const A := preload("res://first.tscn")
const B := preload("res://second.tscn")
const CONFIG := preload("res://data.tres")

func exercise():
    var rows := []
    var a := ResourceLoader.get_resource_uid(A.resource_path)
    var b := ResourceLoader.get_resource_uid("second.tscn")
    rows.append([str(a), str(b), typeof(a), a == b, a != ResourceUID.INVALID_ID,
        ResourceUID.has_id(a), ResourceUID.has_id(b), ResourceUID.has_id(-1)])
    rows.append([ResourceUID.get_id_path(a), ResourceUID.get_id_path(b),
        ResourceUID.uid_to_path("uid://cabcdefghijka"), ResourceUID.ensure_path("uid://cabcdefghijkb"),
        ResourceUID.path_to_uid(A.resource_path), ResourceUID.path_to_uid("./second.tscn")])
    rows.append([ResourceUID.ensure_path("no_uid"), ResourceUID.path_to_uid("res://missing.tscn"),
        ResourceLoader.get_resource_uid("res://missing.tscn"), ResourceUID.id_to_text(-1),
        ResourceUID.path_to_uid("uid://cabcdefghijka"), ResourceLoader.get_resource_uid("uid://cabcdefghijkb") == b])
    rows.append([ResourceUID.path_to_uid("res://main.gd"), ResourceUID.path_to_uid(CONFIG.resource_path),
        ResourceUID.has_id(ResourceLoader.get_resource_uid(CONFIG.resource_path)),
        ResourceUID.uid_to_path("uid://babcdefghijka"), ResourceUID.uid_to_path("uid://babcdefghijkb")])
    for key: String in ["uid://cabcdefghijka", "uid://cabcdefghijkb", "uid://d4n4ub6itg400",
            "uid://a", "uid://z", "uid://9", "uid://abc", "uid://0000000000000000000000000",
            "uid://", "uid://<invalid>", "uid://UPPER", "uid://bad/path", ""]:
        var id := ResourceUID.text_to_id(key)
        rows.append([key, str(id), ResourceUID.id_to_text(id), id == a, id == b, ResourceUID.has_id(id)])
    return rows
'''


def fixture(project):
    project.mkdir()
    shutil.copy(TESTS / 'web_services/project.godot', project)
    (project / 'main.tscn').write_text('''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[node name="Root" type="Node"]
script = ExtResource("1")
''', 'utf8')
    (project / 'main.gd').write_text(MAIN, 'utf8')
    (project / 'main.gd.uid').write_text('uid://babcdefghijka\n', 'utf8')
    (project / 'data.gd').write_text('extends Resource\n@export var score: int = 0\n', 'utf8')
    (project / 'data.tres').write_text('''[gd_resource type="Resource" format=3 uid="uid://babcdefghijkb"]
[ext_resource type="Script" path="res://data.gd" id="1"]
[resource]
script = ExtResource("1")
score = 3
''', 'utf8')
    for name, uid in zip(('first', 'second'), UIDS):
        (project / (name + '.tscn')).write_text(
            f'[gd_scene format=3 uid="{uid}"]\n[node name="{name}" type="Node"]\n', 'utf8')


def run(work):
    project = work / 'project'
    fixture(project)
    expected = oracle(project, NATIVE)
    assert int(expected[0][0]) + 1 == int(expected[0][1]) > 2**53, expected
    assert expected[1][:2] == ['res://first.tscn', 'res://second.tscn'], expected
    assert expected[3] == ['uid://babcdefghijka', 'uid://babcdefghijkb', True, 'res://main.gd', 'res://data.tres'], expected
    for renderer in ('webgl2', 'webgl3d'):
        out = work / renderer
        result = project_build(project, out, 'module', renderer=renderer, single_package=True)
        assert result['status'] == 'built', result.get('issues', result)
        assert 'dist/resource-uid.js' in result['modules'], result['modules']
        compare(replay(out / 'payload/game.mjs', DRIVER), expected, renderer)
        print('PASS', renderer, len(expected), 'ResourceUID rows, exact adjacent IDs and aliases')


if __name__ == '__main__':
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with TemporaryDirectory(dir=HOME / '.work', prefix='web-uid-') as folder:
        os.environ['GDMINI_TEMP'] = folder
        run(Path(folder))

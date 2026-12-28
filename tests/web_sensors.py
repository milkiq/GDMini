"""Compare sensor readback with the pinned Godot, including non-unit quaternions."""
from pathlib import Path
import os
import shutil
import tempfile

from p5_shared import HOME, TESTS, compare, extract, link, oracle, read, replay
from cli import build_payload, project_build
from input_bindings import SENSORS, sensor_usage
from source import toolcheck


SCENE = '''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[node name="Root" type="Node"]
script = ExtResource("1")
'''

SCRIPT = '''extends Node

func snapshot() -> Array:
    var a: Vector3 = Input.get_accelerometer()
    var g: Vector3 = Input.get_gravity()
    var r: Vector3 = Input.get_gyroscope()
    var m: Vector3 = Input.get_magnetometer()
    var q: Quaternion = Input.get_device_orientation()
    return [a.x, a.y, a.z, g.x, g.y, g.z, r.x, r.y, r.z, m.x, m.y, m.z, q.x, q.y, q.z, q.w]

func exercise() -> Array:
    var rows := [snapshot()]
    Input.set_accelerometer(Vector3(-0.1234, 2.25, -9.81))
    Input.set_gravity(Vector3(0, -9.80665, 0))
    Input.set_gyroscope(Vector3(PI, -PI, 0.125))
    Input.set_magnetometer(Vector3(27, 8, -13))
    Input.set_device_orientation(Quaternion(1, 2, 3, 4))
    rows.append(snapshot())
    var previous := Input.get_gravity()
    Input.set_gravity(Vector3.ZERO)
    Input.set_accelerometer(previous)
    Input.set_device_orientation(Quaternion.IDENTITY)
    rows.append(snapshot())
    return rows
'''

PROBE = '''extends SceneTree
func _initialize():
    run.call_deferred()

func run():
    var instance = load("res://main.tscn").instantiate()
    root.add_child(instance)
    var rows = instance.exercise()
    var out = FileAccess.open("res://.godot/probe.json", FileAccess.WRITE)
    out.store_string(JSON.stringify(rows, "", true, true))
    out.close()
    quit()
'''

DRIVER = '''
const spatial=!pkg.entryNode,game=spatial?pkg.createGame({}).startGame():pkg.createGame()
const root=spatial?game.tree.current_scene:pkg.entryNode(game.tree.root)
console.log(JSON.stringify(root.exercise()))
'''


def fixture(path):
    path.mkdir()
    shutil.copy(TESTS / 'web_services/project.godot', path)
    with (path / 'project.godot').open('a', encoding='utf8') as cfg:
        cfg.write('\n[input_devices]\nsensors/enable_gravity=false\nsensors/enable_gyroscope=true\n')
    (path / 'main.tscn').write_text(SCENE, 'utf8')
    (path / 'main.gd').write_text(SCRIPT, 'utf8')


def run(work):
    project = work / 'source'
    fixture(project)
    expected = oracle(project, PROBE)
    assert expected[0] == [0] * 15 + [1] and expected[1][-4:] == [1, 2, 3, 4], expected
    for calls in (['Input.set_gyroscope'], ['Input.get_gravity@0'], ['CharacterBody3D.get_gravity']):
        sample = {}
        assert sensor_usage(project, calls, sample) == calls[0].startswith('Input.')
        assert 'sensorFeeds' not in sample
    raw, events, issues = extract(project)
    assert not issues, issues
    ir, files, issues = link(project, raw, events)
    assert not issues, issues
    assert 'input_sensors' in {feature['id'] for feature in ir['features']}
    assert set(ir['sensorFeeds']) == set(SENSORS) - {'gravity'}, ir.get('sensorFeeds')
    for target in ('module', 'browser', 'wechat'):
        dest = work / target
        dest.mkdir()
        build_payload(dest, target, ir, files, renderer='webgl2')
        modules = set(read(dest / 'report/modules.json'))
        assert 'dist/input-sensors.js' in modules, modules
        assert ('hosts/sensors.mjs' in modules) == (target != 'module'), modules
        if target == 'module':
            compare(replay(dest / 'payload/game.mjs', DRIVER), expected, target, tolerance=1e-6)
    for target in ('module', 'browser', 'wechat'):
        dest = work / ('spatial-' + target)
        result = project_build(project, dest, target, renderer='webgl3d', single_package=True)
        assert result['status'] == 'built', result.get('issues', result)
        assert 'input_sensors' in result['features'] and 'dist/input-sensors.js' in result['modules'], result
        assert ('hosts/sensors.mjs' in result['modules']) == (target != 'module'), result['modules']
        if target == 'module':
            compare(replay(dest / 'payload/game.mjs', DRIVER), expected, 'spatial', tolerance=1e-6)
    print('PASS Input sensor defaults, injection, 2D/3D readback and browser/mini host selection')


if __name__ == '__main__':
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=HOME / '.work', prefix='web-sensors-') as folder:
        os.environ['GDMINI_TEMP'] = folder
        run(Path(folder))

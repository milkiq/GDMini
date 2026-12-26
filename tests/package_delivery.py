"""Export actual 2D/3D projects and exercise generated games, with no external game input."""
from pathlib import Path
import argparse
import json
import sys
import subprocess
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'build'))
from source import HOME, read, toolcheck
from p6_image_optimize import png


def fixture(root):
    root.mkdir()
    (root / 'project.godot').write_text('''config_version=5
[application]
run/main_scene="res://first.tscn"
[display]
window/size/viewport_width=800
window/size/viewport_height=600
[rendering]
renderer/rendering_method="gl_compatibility"
''', 'utf8')
    (root / 'first.tscn').write_text('''[gd_scene format=3]
[ext_resource type="Script" path="res://first.gd" id="1"]
[ext_resource type="Texture2D" path="res://first.png" id="2"]
[node name="First" type="Node3D"]
script = ExtResource("1")
[node name="Camera" type="Camera3D" parent="."]
position = Vector3(0,0,4)
[node name="Left" type="Sprite3D" parent="."]
position = Vector3(-1,0,0)
texture = ExtResource("2")
''', 'utf8')
    (root / 'first.gd').write_text('''extends Node3D

const DEST = "res://later.tscn"
var ticks := 0
var waiting := false

func _process(_delta):
    ticks += 1
    if ticks == 5:
        waiting = ResourceLoader.load_threaded_request(DEST, "PackedScene") == OK
    if waiting and ResourceLoader.load_threaded_get_status(DEST) == ResourceLoader.THREAD_LOAD_LOADED:
        var scene := ResourceLoader.load_threaded_get(DEST) as PackedScene
        get_tree().change_scene_to_packed(scene)
        waiting = false
''', 'utf8')
    (root / 'later.tscn').write_text('''[gd_scene format=3]
[ext_resource type="Texture2D" path="res://right.png" id="1"]
[sub_resource type="BoxMesh" id="Box"]
[node name="Later" type="Node3D"]
[node name="Camera" type="Camera3D" parent="."]
position = Vector3(0,0,4)
[node name="Sprite" type="Sprite3D" parent="."]
position = Vector3(1,0,0)
texture = ExtResource("1")
[node name="Box" type="MeshInstance3D" parent="."]
position = Vector3(0,0,-3)
mesh = SubResource("Box")
''', 'utf8')
    (root / 'first.png').write_bytes(png())
    (root / 'right.png').write_bytes(png(alpha=True))


def run(dest, chrome=False):
    toolcheck()
    scene = dest / 'source'
    fixture(scene)

    def build(label, project, target, *args):
        out = dest / label
        completed = subprocess.run([sys.executable, '-B', '-X', 'utf8', HOME/'build/cli.py', project,
                                    '--target', target, '--out', out, *args],
                                   cwd=HOME, capture_output=True, encoding='utf8', timeout=150)
        if completed.returncode:
            raise AssertionError((label, completed.stdout[:1900], completed.stderr[-1000:]))
        report = read(out/'report/packages.json')
        graph = read(out/'report/dependencies.json')
        assert len(graph) == report['dependencies']['resources']
        assert report['dependencies']['threaded'] == 1
        assert report['startup_bytes'] + report['deferred_bytes'] == report['total_bytes']
        return report

    for label, project, args in [('2d', HOME/'examples/island-hop', ['--package-strategy', 'auto']),
                                 ('spatial', scene, ['--renderer', 'webgl3d'])]:
        report = build(label, project, 'module', *args)
        assert len(report['inferred']) == 1 and report['deferred_bytes'] > 0
        assert not report['prefetch']
        subprocess.run(['node', HOME/'tests/package_delivery.mjs', dest/label/'payload',label],
                       check=True, cwd=HOME, timeout=45)
    config = dest/'rules.json'
    config.write_text(json.dumps(dict(renderer='webgl3d', packages={'strategy': 'auto',
                      'startup_pack_bytes': 36000})), encoding='utf8')
    wx = build('wechat', scene, 'wechat', '--config', config)
    name = wx['inferred'][0]['name']
    assert len(wx['mounts'][name]) == 2
    assert all(g['bytes'] <= 36000 for key,g in wx['packages'].items() if key != 'main')
    assert wx['resources']['res://right.png']['chain'] == ['res://later.tscn', 'res://right.png']
    assert wx['resources']['res://first.png']['package'] == 'main'
    geometry = [item for item in wx['files'].values() if 'mesh' in item['roles']]
    assert len(geometry) == 1 and geometry[0]['package'] in wx['mounts'][name]
    assert wx['deferred_bytes'] == sum(wx['packages'][p]['bytes'] for p in wx['mounts'][name])
    eager = build('startup', scene, 'wechat', '--config', config, '--package-strategy', 'startup')
    assert not eager['deferred_bytes'] and not eager['inferred']
    assert eager['startup_bytes'] > wx['startup_bytes']
    assert 'dist/packages.js' not in read(dest/'startup/report/modules.json')
    assert 'dist/packages.js' in read(dest/'wechat/report/modules.json')
    print('PASS WeChat startup', eager['startup_bytes'], '→', wx['startup_bytes'],
          'bytes, deferred payload', wx['deferred_bytes'], 'bytes', flush=True)
    if chrome:
        # Compare the actual auto layout to the existing Godot reference, including a
        # failed SDK download. The port must keep responding before a successful retry.
        sys.path.insert(0, str(HOME/'compat/p6'))
        from evidence import golden, verify_images
        reference = golden()
        tasks = []
        for label, mode in [('island-offline', 'manual'), ('island-prefetch', 'first_present')]:
            report = build(label, HOME/'examples/island-hop', 'wechat', '--package-strategy', 'auto',
                           '--package-prefetch', mode)
            assert report['startup'] and len(report['inferred']) == 1 and report['deferred_bytes'] > 0
            assert bool(report['prefetch']) == (mode == 'first_present')
            tasks.append(dict(dir=str(dest/label), dest=str(dest/(label+'-frames')), offline=mode == 'manual'))
        jobs = dest/'island-jobs.json'
        jobs.write_text(json.dumps(tasks), 'utf8')
        subprocess.run(['node', HOME/'compat/p6/browser.cjs', jobs], check=True, cwd=HOME, timeout=120)
        for task in tasks:
            verify_images(Path(task['dest']), reference, task['offline'])
        print('PASS 2D WeChat automatic groups, offline retry, prefetch and reference frames', flush=True)
        for label, args in [('wechat', []), ('prefetch', ['--package-prefetch', 'first_present'])]:
            if args:
                auto = build(label, scene, 'wechat', '--config', config, *args)
                assert auto['prefetch'] == [name]
            subprocess.run(['node', HOME/'compat/spatial.cjs', dest/label/'payload', 'wechat', '--deferred',
                            '--restore', *(['--prefetch'] if args else [])], check=True, cwd=HOME, timeout=130)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--chrome', action='store_true', help='exercise the WeChat host in headless Chrome')
    args = parser.parse_args()
    work = HOME/'.work'
    work.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='packages-', dir=work) as temp:
        run(Path(temp), args.chrome)

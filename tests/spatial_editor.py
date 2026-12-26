"""Exercise 3D dependency grouping and both compression overrides in stock Godot."""
import json
from pathlib import Path
import shutil
import sys
import tempfile
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'build'))
from p6_image_optimize import png
from source import HOME, STOCK, invoke, toolcheck


def run():
    toolcheck()
    root = HOME / '.work/spatial/editor'
    root.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=root) as temp:
        base = Path(temp)
        project = base / 'project'
        shutil.copytree(HOME / 'addons/gdmini', project / 'addons/gdmini')
        (project / 'project.godot').write_text('''config_version=5
[application]
config/name="Spatial fixture"
run/main_scene="res://scene.tscn"
[rendering]
renderer/rendering_method="gl_compatibility"
[editor_plugins]
enabled=PackedStringArray("res://addons/gdmini/plugin.cfg")
''', 'utf8')
        (project / 'scene.tscn').write_text('''[gd_scene format=3]
[ext_resource type="Texture2D" path="res://sample.png" id="1"]
[ext_resource type="Script" path="res://entry.gd" id="2"]
[sub_resource type="BoxMesh" id="Box"]
[node name="Scene" type="Node3D"]
script = ExtResource("2")
[node name="Camera" parent="." type="Camera3D"]
position = Vector3(0,0,4)
[node name="Box" parent="." type="MeshInstance3D"]
mesh = SubResource("Box")
[node name="Sprite" parent="." type="Sprite3D"]
texture = ExtResource("1")
''', 'utf8')
        (project / 'entry.gd').write_text('''extends Node3D

func request_bonus():
    return ResourceLoader.load_threaded_request("res://bonus.tscn")
''', 'utf8')
        (project / 'bonus.tscn').write_text('''[gd_scene format=3]
[ext_resource type="Texture2D" path="res://star.png" id="1"]
[node name="Bonus" type="Sprite3D"]
texture = ExtResource("1")
''', 'utf8')
        original = png()
        star = png(alpha=True)
        (project / 'sample.png').write_bytes(original)
        (project / 'star.png').write_bytes(star)
        presets = [('browser', 'on'), ('wechat', 'off'), ('module', 'auto')]
        (project / 'export_presets.cfg').write_text('\n'.join(f'''[preset.{i}]
name="Spatial {host}"
platform="GDMini 3D"
export_filter="all_resources"
include_filter=""
exclude_filter=""
export_path="../{host}.zip"

[preset.{i}.options]
gdmini/host="{host}"
gdmini/compact_3d="{compact}"
''' for i, (host, compact) in enumerate(presets)), 'utf8')
        env = dict(GDMINI_SDK=str(HOME), PYTHONUTF8='1', TMP=temp, TEMP=temp, GDMINI_TEMP=temp)
        def godot(*args):
            return invoke(STOCK, project, base / 'profile', list(args), env)

        godot('--editor', '--import')
        panel = godot('--script', HOME / 'tests/spatial_panel.gd', '--quit-after', '12000', '--max-fps', '120')
        assert 'SPATIAL_WORKBENCH_OK' in panel, panel[-1000:]
        config = (project / 'gdmini.json').read_bytes()
        saved = json.loads(config)
        assert saved['renderer'] == 'webgl3d'
        assert saved['packages']['strategy'] == 'auto' and saved['packages']['prefetch'] == 'first_present'
        for host, mode in presets:
            archive = base / ('preset-' + host + '.zip')
            result = godot('--export-release', 'Spatial ' + host, archive)
            assert 'GDMINI_EXPORT_OK ' + host in result
            with zipfile.ZipFile(archive) as z:
                assert z.testzip() is None
                assets = [p for p in z.namelist() if '/assets/' in '/' + p]
                assert len(assets) == 2, assets
                late = [p for p in assets if p.startswith('packs/') and not p.startswith('packs/gmboot')]
                assert len(late) == 1, assets
                if mode == 'on':
                    assert all(p.endswith('.webp') for p in assets) and b'webgl2' in z.read('game.js')
                    assert b'<title>Spatial fixture</title>' in z.read('index.html')
                else:
                    assert z.read(late[0]) == star
                    assert z.read(next(p for p in assets if p not in late)) == original
                if host == 'wechat':
                    names = {p['name'] for p in json.loads(z.read('game.json'))['subpackages']}
                    assert names == {'gmboot1', late[0].split('/')[1]}, names
                if host == 'module':
                    assert b'SpatialGame' in z.read('game.mjs') and 'game.js' not in z.namelist()
                    assert archive.read_bytes() == (base / 'module.zip').read_bytes()
        assert (project / 'sample.png').read_bytes() == original
        assert (project / 'star.png').read_bytes() == star
        assert (project / 'gdmini.json').read_bytes() == config
        assert not list(base.glob('gdmini-*.json'))
        print('3D workbench, dependency scan, automatic groups and browser, WeChat, module presets passed')


if __name__ == '__main__':
    run()

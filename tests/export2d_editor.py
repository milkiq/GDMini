"""Round-trip a 2D variant through stock Godot's workbench and build a real ZIP."""
import argparse
import json
from pathlib import Path
import shutil
import tempfile
import zipfile

from p6_image_optimize import png
from source import HOME, STOCK, invoke, save, toolcheck


def run(plugin):
    toolcheck()
    workspace = HOME / '.work'
    workspace.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='export2d-editor-', dir=workspace) as temp:
        base = Path(temp)
        project = base / 'project'
        shutil.copytree(plugin, project/'addons/gdmini', ignore=shutil.ignore_patterns('__pycache__'))
        (project/'project.godot').write_text('''config_version=5
[application]
config/name="Paper"
run/main_scene="res://scene.tscn"
[display]
window/size/viewport_width=390
window/size/viewport_height=844
[rendering]
renderer/rendering_method="gl_compatibility"
[editor_plugins]
enabled=PackedStringArray("res://addons/gdmini/plugin.cfg")
''', 'utf8')
        scene = '''[gd_scene format=3]

[ext_resource type="Texture2D" path="res://sample.png" id="1"]

[node name="Board" type="Node2D"]

[node name="Card" parent="." type="Sprite2D"]
position = Vector2(4, 4)
texture = ExtResource("1")
'''
        original = png()
        (project/'scene.tscn').write_text(scene, 'utf8')
        (project/'sample.png').write_bytes(original)
        variant = dict(version=1, settings={'gdmini/rendering/defer_texture_uploads': True},
                       patches={'res://scene.tscn':[dict(before='Vector2(4, 4)',after='Vector2(18, 32)')]})
        save(project/'tools/release.json', variant)
        (project/'tools/.gdignore').write_bytes(b'')
        save(project/'gdmini.json', dict(version=1, target='taptap', renderer='webgl2', physics='planck',
            output=dict(dir='../mini', zip=True), options=dict(variant='res://tools/release.json',trusted_plugins=False),
            packages=dict(version=1, strict=True, media=dict(images=dict(webp_quality=82,min_bytes=0)),packages=[])))
        env = dict(GDMINI_SDK=str(HOME), PYTHONUTF8='1', TMP=temp, TEMP=temp, GDMINI_TEMP=temp)
        invoke(STOCK,project,base/'profile',['--editor','--import'],env)
        log = invoke(STOCK,project,base/'profile',
                     ['--script',HOME/'tests/export2d_editor.gd','--quit-after','12000','--max-fps','120'],env)
        assert 'EXPORT2D_EDITOR_OK' in log, log[-1800:]
        config = json.loads((project/'gdmini.json').read_bytes())
        assert config['options']['variant'] == 'res://tools/release.json'
        assert config['packages']['media']['images'] == dict(webp_quality=82,min_bytes=0)
        assert (project/'sample.png').read_bytes() == original
        assert (project/'scene.tscn').read_text('utf8') == scene
        with zipfile.ZipFile(base/'mini.zip') as z:
            assert z.testzip() is None
            assert any(p.endswith('.webp') for p in z.namelist())
            assert z.read('game.js') == (base/'mini/game.js').read_bytes()
            assert b'defer_texture_uploads' in z.read('game.js')
            assert json.loads(z.read('game.json'))['deviceOrientation'] == 'portrait'
        print('PASS 2D editor option round-trip, preflight and ZIP with isolated variant, WebP and deferred upload')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--plugin', type=Path, default=HOME/'addons/gdmini')
    run(parser.parse_args().plugin)

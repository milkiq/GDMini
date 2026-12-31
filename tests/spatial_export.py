"""Stock editor + pinned Recorder, without a dependency on a private game."""
import base64
import json
from io import BytesIO
from pathlib import Path
import subprocess
import struct
import sys
import tempfile
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'build'))
from cli import project_build
from source import HOME, Unsupported, read, toolcheck
from spatial import shader_includes
from spatial_media import deliver


def check_mesh_delivery(root, wx):
    for name in ('surface-tool', 'multi-mesh', 'instance-gpu', 'animation', 'tracks', 'clips', 'playback',
                 'skeleton', 'skin-gpu', 'morph', 'particles', 'particle-parameters', 'ramps',
                 'sky', 'sky-render', 'sky-shader', 'hdr', 'tonemap', 'solid-fog',
                 'grid-map', 'csg', 'path'):
        assert not wx['modules'].get(f'dist/spatial/{name}.js'), (name, 'unexpected optional module')
    assert wx['modules']['dist/spatial/mesh-data.js'] > 0
    original = read(root / 'module/report/linked.json')
    packed = read(root / 'wechat/report/linked.json')
    assert not original.get('packedMeshes') and packed['packedMeshes']
    rows = read(root / 'wechat/report/packages.json')['media']['encodings']
    channels = [item for item in rows if item['codec'].startswith('mesh-')]
    assert sum(item['before'] - item['after'] for item in channels) > 50000
    for item in channels:
        def channel(ir):
            return ir['catalog'][item['path']]['surfaces'][item['surface']][item['channel']]
        encoded = channel(packed)
        data = base64.b64decode(encoded[1:], validate=True)
        assert [x for x, in struct.iter_unpack('<' + encoded[0], data)] == channel(original)
    print('PASS compact mesh delivery retains exact Godot channels and prunes unused 3D features')


def check_wechat_images(root):
    from PIL import Image, ImageChops
    from p6_image_optimize import png
    from spatial_media import wechat_image

    # The mini-game packager filters WebP even when the source image was
    # already WebP and the user opted out of lossy compression.
    image = Image.open(BytesIO(png(alpha=True)))
    encoded = BytesIO()
    image.save(encoded, 'WEBP', lossless=True)
    texture = 'res://sprite.webp'
    dimensions = dict(zip(('width', 'height'), image.size))
    suffix, body, mask = wechat_image(encoded.getvalue(), texture, dimensions, '.webp', False)
    assert suffix == '.png' and mask is None
    assert Image.open(BytesIO(body)).convert('RGBA').tobytes() == Image.open(BytesIO(encoded.getvalue())).convert('RGBA').tobytes()

    source = root / 'sprite.webp'
    source.write_bytes(encoded.getvalue())
    entry = 'res://main.tscn'
    ir = dict(project={'entry': entry}, scenes={entry: {'nodes': []}}, textures={texture: dimensions.copy()}, catalog={})
    from packages import export_rules
    graph = {entry: dict(kind='PackedScene', dependencies=[texture]), texture: dict(kind='Texture2D')}
    files, report = deliver(ir, '', graph, {texture: source}, 'wechat',
                            export_rules(None, 'wechat', spatial=True), True)
    item = ir['textures'][texture]
    assert item['file'].endswith('.jpg') and item['alpha_file'].endswith('.png')
    assert Image.open(BytesIO(files[item['file']])).size == image.size
    alpha = Image.open(BytesIO(files[item['alpha_file']]))
    assert alpha.mode == 'L' and not ImageChops.difference(alpha, image.getchannel('A')).getbbox()
    assert all(Path(f).suffix in ('.js', '.jpg', '.png') for f in files)
    assert report['total_bytes'] == sum(map(len, files.values()))
    assert sum(group['decoded_bytes'] for group in report['packages'].values()) == image.width * image.height * 4
    assert source.read_bytes() == encoded.getvalue()
    print('PASS WeChat JPEG + exact alpha, PNG fallback and package accounting')


def check_wechat_rejection(root):
    # Test the actual packer, including files it does not bundle itself.
    stage = root / 'wechat'
    pack = stage / 'payload/packs/probe'
    pack.mkdir(parents=True)
    for name, content, reason in [('game.js', 'log(value?.name ?? null)', 'WeChat ES2015 syntax'),
                                  ('unknown.bin', 'unused', 'Unsupported WeChat 3D file type'),
                                  ('sprite.webp', 'unused', 'Unsupported WeChat 3D file type'),
                                  ('font.otf', 'unused', 'Unsupported WeChat 3D file type')]:
        file = pack / name
        file.write_text(content, 'utf8')
        result = subprocess.run(['node', HOME / 'build/pack.mjs', stage, 'wechat', 'webgl3d'],
                                cwd=HOME, capture_output=True, text=True, encoding='utf8', timeout=45)
        assert result.returncode and reason in result.stderr and name in result.stderr, result.stderr[:520]
        file.unlink()
    print('PASS WeChat preflight rejects incompatible subpackage script and media')


def check_script_constants(root):
    from source import STOCK, invoke
    game = root / 'prices'
    game.mkdir()
    (game / 'project.godot').write_text((HOME / 'examples/spatial/project.godot').read_text('utf8'), 'utf8')
    (game / 'main.tscn').write_text('''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[node name="Root" type="Node3D"]
script = ExtResource("1")
''', 'utf8')
    (game / 'base.gd').write_text('extends Node2D\nconst PRICE := 17\n', 'utf8')
    (game / 'item.gd').write_text('extends "res://base.gd"\nconst TINT := Color.RED\n', 'utf8')
    (game / 'main.gd').write_text('''extends Node3D
const Item = preload("res://item.gd")
var probe: Array

func read_value(item):
    return [item.PRICE, item.TINT.r, item.TINT.g]

func _ready():
    var item = Item.new()
    add_child(item)
    probe = read_value(item)
    print("price=", probe[0], " red=", probe[1], " green=", probe[2])
''', 'utf8')
    log = invoke(STOCK, game, root / 'profile', ['--quit-after', '2'])
    assert 'price=17 red=1.0 green=0.0' in log, log[-1000:]
    output = root / 'constants'
    result = project_build(game, output, 'module', renderer='webgl3d')
    assert result['status'] == 'built', result['issues']
    subprocess.run(['node', '--input-type=module', '-e', '''
        import assert from 'node:assert/strict'
        import {pathToFileURL} from 'node:url'
        const {createGame}=await import(pathToFileURL(process.argv[1]))
        const game=createGame().startGame(),root=game.tree.current_scene,item=root.get_child(0)
        assert.deepEqual(root.probe,[17,1,0])
        assert.throws(()=>game.set(item,'PRICE',8),TypeError)
        assert.equal(game.get(item,'PRICE'),17)
        assert.throws(()=>game.get(item,'MISSING'),/Unknown property/)
    ''', output / 'payload/game.mjs'], check=True)
    print('PASS native and exported dynamic access to inherited and local script constants')


def run():
    toolcheck()
    parent = HOME / '.work/spatial'
    parent.mkdir(parents=True, exist_ok=True)
    sample = HOME / 'examples/spatial'
    with tempfile.TemporaryDirectory(dir=parent) as work:
        root = Path(work)

        def build(label, target, src=sample, **kwargs):
            output = root / label
            result = project_build(src, output, target, renderer='webgl3d', **kwargs)
            assert result['profile'] == 'spatial' and result['physics'] == 'none'
            if result['status'] != 'built':
                assert not (output / 'payload').exists() and not (output / 'export.zip').exists()
            else:
                with zipfile.ZipFile(output / 'export.zip') as files:
                    assert not files.testzip()
                    assert sorted(files.namelist()) == sorted(result['files'])
                    assert not any(Path(f).suffix in ('.gd', '.tscn', '.gdshader', '.wasm') for f in files.namelist())
            return result

        check_script_constants(root)
        mod = build('module', 'module')
        assert mod['status'] == 'built', mod['issues']
        assert mod['spatial']['meshes'] == 2 and mod['spatial']['shaders'] == 1
        assert 'dist/spatial/renderer.js' not in mod['modules']
        assert mod['renderer'] == 'none'
        subprocess.run(['node', '--input-type=module', '-e', '''
            import assert from 'node:assert/strict'
            import {pathToFileURL} from 'node:url'
            const game=await import(pathToFileURL(process.argv[1]))
            const a=game.createGame().startGame(),b=game.createGame().startGame()
            const orbit=a.tree.current_scene,root=b.tree.current_scene
            assert.equal(orbit.rotor.get_child_count(),9)
            assert.equal(orbit.lens.current,true)
            assert.equal(orbit.get_node('Base').mesh.size.x,Math.fround(6.2))
            assert.ok(orbit.rotor.get_node('Core').mesh.get_surfaces()[0][0].length>100)
            assert.equal(orbit.rotor.get_child(1).mesh,orbit.rotor.get_child(2).mesh)
            assert.notEqual(orbit.rotor.get_child(1).mesh,root.rotor.get_child(1).mesh)
            for(let i=0;i<10;i++)a.step(1/60)
            assert.ok(orbit.rotor.rotation.y>0)
            assert.equal(root.rotor.rotation.y,0)
            a.dispatch(new game.InputEventScreenTouch(new game.Vector2(300,200),0,true))
            assert.equal(orbit.direction,-1)
            assert.equal(root.direction,1)
            for(let i=0;i<10;i++)a.step(1/60)
            assert.ok(Math.abs(orbit.rotor.rotation.y)<.00001)
        ''', root / 'module/payload/game.mjs'], check=True)
        print('PASS module, scene resources, script-created meshes, touch and isolated sessions')

        review = build('review', 'wechat', only_check=True)
        assert review['status'] == 'checked', review['issues']
        assert review['spatial']['compact'] and review['renderer'] == 'webgl3d'
        assert 'dist/spatial/renderer.js' in review['modules']
        assert review['packages']['main']['bytes'] > 0
        wx = build('wechat', 'wechat')
        assert wx['status'] == 'built', wx['issues']
        check_mesh_delivery(root, wx)
        assert wx['packages']['main']['bytes'] == review['packages']['main']['bytes']
        assert not any('acorn' in name for name in wx['modules'])
        subprocess.run(['node', '--input-type=module', '-e', '''
            import {readFileSync} from 'node:fs'
            import {parse} from 'acorn'
            parse(readFileSync(process.argv[1], 'utf8'), {ecmaVersion:2015, sourceType:'script'})
        ''', root / 'wechat/payload/game.js'], cwd=HOME, check=True)
        print('PASS WeChat device-debug syntax in a complete spatial build')
        check_wechat_images(root)
        check_wechat_rejection(root)
        budget = build('limited', 'wechat', rules_override={'main_budget': 10})
        assert budget['status'] == 'blocked' and budget['issues'][0]['code'] == 'PACKAGE_BUDGET', budget['issues']
        layout = read(root / 'limited/report/packages.json')
        assert layout['main_bytes'] == review['packages']['main']['bytes']
        assert layout['main_bytes'] == sum(entry['bytes'] for entry in layout['members'].values())
        bad = build('bad', 'browser', physics='rapier')
        assert bad['status'] == 'blocked' and bad['issues'][0]['code'] == 'SPATIAL_OPTIONS'
        for invalid in (['images'], 'png', {'images': {'quality': 70}}):
            try:
                deliver({}, '', {}, {}, 'wechat', {'media': invalid}, True)
            except Unsupported as error:
                assert error.issue['code'] == 'PACKAGE_RULE'
            else:
                raise AssertionError('accepted invalid 2D media settings')
        print('PASS actual preflight size, blocked oversize package and conflicting 2D options')

        tiny = root / 'tiny'
        tiny.mkdir()
        (tiny / 'project.godot').write_text((sample / 'project.godot').read_text('utf8'), 'utf8')
        scene = tiny / 'main.tscn'
        scene.write_text('[gd_scene format=3]\n[node name="Root" type="Node3D"]\n', 'utf8')
        empty = build('empty', 'browser', tiny)
        assert empty['status'] == 'built', empty['issues']
        assert empty['scripts'] == 0 and empty['spatial']['textures'] == 0
        assert not empty['modules'].get('dist/spatial/mesh-data.js')
        assert read(root / 'empty/report/linked.json')['catalog'] == {}
        scene.write_text('[gd_scene format=3]\n[node name="Body" type="RigidBody3D"]\n', 'utf8')
        body = build('body', 'browser', tiny)
        assert body['status'] == 'blocked' and 'RigidBody3D' in json.dumps(body['issues']), body['issues']
        print('PASS empty 3D project and unsupported physics node')

        inc = tiny / 'first.gdshaderinc'
        inc.write_text('#include "first.gdshaderinc"\n', 'utf8')
        for name in ('first.gdshaderinc', '../outside.gdshaderinc'):
            try:
                shader_includes(f'#include "{name}"', 'res://test.gdshader', {'res://first.gdshaderinc': inc})
            except Unsupported as error:
                assert error.issue['code'] == 'SPATIAL_SHADER'
            else:
                raise AssertionError('accepted invalid include ' + name)
        print('PASS shader include scope and cycle detection')


if __name__ == '__main__':
    run()

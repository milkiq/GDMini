"""Compare Sprite3D and animated sprite playback with Godot 4.8."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'build'))
from cli import project_build
from source import HOME, STOCK, import_assets, invoke, toolcheck


def fixture(game):
    from PIL import Image
    shutil.copytree(HOME / 'tests/spatial_sprites', game)
    image = Image.new('RGB', (64, 32), (255, 0, 0))
    image.paste((0, 255, 0), (32, 0, 40, 16))
    image.paste((0, 0, 255), (40, 0, 48, 16))
    image.paste((255, 255, 0), (32, 16, 48, 24))
    image.paste((255, 0, 255), (32, 24, 48, 32))
    for y in range(16):
        for x in range(38, 42):
            image.putpixel((x, y), ((x - 38) * 70, y * 16, 180))
    image.save(game / 'sheet.png')


def oracle(root):
    game = root / 'game'
    import_assets(game, root / 'profile', None)
    script = root / 'oracle.gd'
    script.write_text('''extends SceneTree
func _initialize():
    run.call_deferred()
func run():
    var scene = load("res://main.tscn").instantiate()
    root.add_child(scene)
    while scene.ticks < 38:
        await process_frame
    assert(ResourceSaver.save(scene.actor.sprite_frames, "res://book.res", ResourceSaver.FLAG_COMPRESS) == OK)
    print("SPRITES=", JSON.stringify({"trace": scene.trace, "deltas": scene.deltas}, "", true, true))
    quit()
''', 'utf8')
    log = invoke(STOCK, game, root / 'profile', ['--script', str(script), '--fixed-fps', '20', '--quit-after', '50'])
    report = json.loads(next(line[8:] for line in log.splitlines() if line.startswith('SPRITES=')))
    assert len(report['deltas']) == 38 and len(report['trace']) > 190, report
    assert all(event in report['trace'] for event in ('step', 'frames', 'clip', 'loop', 'finish')), report
    (root / 'oracle.json').write_text(json.dumps(report), 'utf8')


def pixels(root, target, native):
    from PIL import Image, ImageChops
    black, blue, green = (0, 0, 0), (0, 0, 255), (0, 255, 0)
    yellow, magenta = (255, 255, 0), (255, 0, 255)
    samples = [
        (145, 200, black), (160, 200, blue), (215, 200, green), (235, 200, black),
        (170, 150, black), (170, 160, blue), (170, 240, black),
        (540, 180, magenta), (540, 220, yellow), (540, 250, black),
        (630, 450, green), (670, 450, blue), (150, 430, yellow), (150, 470, magenta),
        (340, 445, black), (365, 445, green), (415, 445, blue), (440, 445, black),
        (350, 405, green), (360, 100, green), (439, 100, blue),
    ]
    with Image.open(root / f'{target}-start.png') as start, Image.open(root / f'{target}-restored.png') as restored:
        assert start.size == restored.size == (800, 600)
        assert start.tobytes() == restored.tobytes()
        for x, y, expected in samples:
            actual = start.getpixel((x, y))[:3]
            assert max(abs(a - b) for a, b in zip(actual, expected)) <= 4, (target, x, y, actual, expected)
        if native:
            with Image.open(root / 'stock/start.png') as stock:
                a, b = stock.convert('RGB'), start.convert('RGB')
                assert a.getbbox() == b.getbbox()
                diff = ImageChops.difference(a, b)
                peak = max(hi for _, hi in diff.getextrema())
                assert peak <= 8, (target, peak, diff.getbbox())
                print('PASS native vs', target, 'sprite frame, maximum RGB difference', peak)
    print('PASS', target, 'sprite atlas margins, flips, Y-billboard, plane axes, Canvas and context restoration')


def run(root, targets=(), native=False):
    toolcheck()
    game = root / 'game'
    fixture(game)
    oracle(root)
    if native:
        sys.path.insert(0, str(HOME / 'compat/p6'))
        import canvas
        canvas.native(game, root / 'stock', [800, 600], [dict(name='start')])
    for target in ['module', *targets]:
        out = root / target
        result = project_build(game, out, target, renderer='webgl3d')
        assert result['status'] == 'built', result['issues']
        assert 'sprites3d' in result['features'] and 'animation3d' not in result['features'], result['features']
        assert {'dist/sprite-playback.js', 'dist/sprite-sheet.js', 'dist/sprite-frames.js'} <= set(result['modules'])
        assert 'dist/animated-sprite.js' not in result['modules']
        if target == 'module':
            subprocess.run(['node', HOME / 'tests/spatial_sprites.mjs', out / 'payload/game.mjs',
                            root / 'oracle.json'], cwd=HOME, check=True)
        else:
            subprocess.run(['node', HOME / 'compat/spatial.cjs', out / 'payload', target, '--restore'],
                           cwd=HOME, check=True, timeout=150, env=dict(os.environ, GDMINI_CAPTURE=str(root)))
            pixels(root, target, native)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--chrome', action='store_true')
    parser.add_argument('--mini', action='store_true')
    parser.add_argument('--native-window', action='store_true')
    args = parser.parse_args()
    work = HOME / '.work'
    work.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='sprites3d-', dir=work) as temp:
        run(Path(temp), (['browser'] if args.chrome or args.mini or args.native_window else []) +
            (['wechat', 'douyin', 'taptap'] if args.mini else []), args.native_window)

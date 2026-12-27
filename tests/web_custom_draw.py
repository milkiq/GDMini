"""Isolated CanvasItem draw scripts, real Compatibility frames and browser comparisons."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
from tempfile import mkdtemp

from p5_shared import HOME, TESTS, STOCK, build_payload, compare, extract, invoke, link, replay, save
from registry import Registry
from source import PIN, Unsupported, set_temp_root, stage, toolcheck

BASE = HOME / '.work/web-custom-draw'
SIZE = (512, 352)
PROJECT = """config_version=5
[application]
config/name="Custom drawing probe"
run/main_scene="res://main.tscn"
[display]
window/size/viewport_width=512
window/size/viewport_height=352
window/stretch/mode="canvas_items"
[rendering]
renderer/rendering_method="gl_compatibility"
textures/canvas_textures/default_texture_filter=0
environment/defaults/default_clear_color=Color(0,0,0,1)
"""
SEED = """extends SceneTree
func _initialize():
    var label = Label.new()
    var face = label.get_theme_font("font")
    if face is FontVariation:
        face = face.base_font
    FileAccess.open("res://local.woff2",FileAccess.WRITE).store_buffer(face.data)
    label.free()
    var image = Image.create(8,8,false,Image.FORMAT_RGBA8)
    image.fill(Color.RED)
    image.fill_rect(Rect2i(4,0,4,4),Color.GREEN)
    image.fill_rect(Rect2i(0,4,4,4),Color.BLUE)
    image.fill_rect(Rect2i(4,4,4,4),Color.YELLOW)
    image.save_png("res://tile.png")
    quit()
"""
OBSERVE = """extends SceneTree
func _initialize(): run.call_deferred()
func run():
    var scene = load("res://main.tscn").instantiate()
    root.add_child(scene)
    current_scene = scene
    var rows = []
    for i in 3:
        if i:
            scene.advance()
        await process_frame
        await process_frame
        rows.append(scene.state())
    var data = {"states": rows}
    if DisplayServer.get_name() != "headless":
        data.method = RenderingServer.get_current_rendering_method()
        data.driver = RenderingServer.get_current_rendering_driver_name()
        data.size = [root.size.x, root.size.y]
        data.samples = []
        for i in 9:
            await RenderingServer.frame_post_draw
            var image = root.get_texture().get_image()
            var key = "red" if image.get_pixel(24,214).r > 0.75 else "blue"
            if not data.samples.has(key):
                if image.save_png("res://.godot/" + key + ".png") != OK:
                    quit(2)
                    return
            data.samples.append(key)
    FileAccess.open("res://.godot/state.json",FileAccess.WRITE).store_string(JSON.stringify(data))
    quit()
"""
REPLAY = """
import assert from 'node:assert/strict'
const game=pkg.createGame(),node=pkg.entryNode(game.tree.root),rows=[]
for(let i=0;i<3;i++){
  if(i)node.advance()
  const commands=game.frame(1/8)
  game.frame(1/8)
  rows.push(node.state())
  const glyphs=commands.filter(c=>c.kind==='image')
  assert.ok(glyphs.length>25&&glyphs.every(c=>c.texture.source&&pkg.assets.includes(c.texture.asset)))
  assert.ok(commands.some(c=>c.kind==='polygon'&&c.mesh?.texture===node.tile))
  assert.ok(commands.some(c=>c.clip&&c.clip.join(',')==='370,226,128,108'))
}
assert.equal(node.visits,3)
console.log(JSON.stringify(rows))
"""


def fixture(work):
    project = work / 'source'
    project.mkdir()
    cfg = project / 'project.godot'
    cfg.write_text('config_version=5\n', 'utf8')
    seed = work / 'seed.gd'
    seed.write_text(SEED, 'utf8')
    invoke(STOCK, project, work / 'profile', ['--script', str(seed), '--quit-after', '5'])
    cfg.write_text(PROJECT, 'utf8')
    for name in ('board.gd', 'clip.gd', 'main.tscn'):
        shutil.copyfile(TESTS / 'web_custom_draw' / name, project / name)
    return project


def native(project, work, window):
    src, user = work / 'stock', work / 'stock-profile'
    stage(project, src)
    invoke(STOCK, src, user, ['--editor', '--import'])
    probe = work / 'observe.gd'
    probe.write_text(OBSERVE, 'utf8')
    args = ['--script', str(probe), '--fixed-fps', '8', '--quit-after', '40']
    if window:
        cmd = [STOCK, '--path', src, '--position', '-12000,-12000', '--resolution', '512x352',
               '--rendering-method', 'gl_compatibility', '--disable-vsync', '--audio-driver', 'Dummy',
               '--log-file', work / 'stock.log', '--verbose', *args]
        proc = subprocess.run(cmd, cwd=src, capture_output=True, timeout=70,
                              creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0),
                              env=dict(os.environ, APPDATA=str(user), LOCALAPPDATA=str(user)))
        log = (proc.stdout + proc.stderr).decode('utf8', 'replace')
        (work / 'stock-stdout.log').write_text(log, 'utf8')
        errors = [s for s in log.splitlines() if 'ERROR:' in s]
        assert proc.returncode == 0 and not errors and PIN['editor_version'] in log, (errors, log[-700:])
    else:
        invoke(STOCK, src, user, args)
    data = json.loads((src / '.godot/state.json').read_text('utf8'))
    if window:
        assert data['method'] == 'gl_compatibility' and data['driver'].startswith('opengl3'), data
        assert data['size'] == list(SIZE) and set(data['samples']) == {'red', 'blue'}, data
        assert data['samples'][0] == data['samples'][-1], data
    print('PASS Godot', PIN['editor_version'], data, flush=True)
    return data


def prepare():
    BASE.mkdir(exist_ok=True, parents=True)
    work = Path(mkdtemp(prefix='probe-', dir=BASE))
    print('Custom draw output', work, flush=True)
    os.environ['GDMINI_TEMP'] = str(work)
    set_temp_root(work)
    toolcheck()
    return work


METHODS = {
    'custom_shapes': ('draw_dashed_line', 'draw_multiline', 'draw_multiline_colors',
                      'draw_polyline_colors', 'draw_ellipse', 'draw_ellipse_arc', 'draw_primitive'),
    'custom_slices': ('draw_animation_slice', 'draw_end_animation'),
    'custom_text': ('draw_char', 'draw_char_outline'),
    'custom_paragraphs': ('draw_multiline_string', 'draw_multiline_string_outline'),
}


def verify_bindings(ir):
    features = {f['id'] for f in ir['features']}
    assert {*METHODS, 'custom_draw', 'custom_paint', 'fonts', 'lines'} <= features, features
    disabled = Registry(disabled=list(METHODS))
    for feature, methods in METHODS.items():
        for method in methods:
            name = 'CanvasItem.' + method
            assert any(k.startswith(name + '@') for k in ir['bindings']), name
            assert disabled.member_modules[name] == feature, name
            try:
                disabled.member('CanvasItem', method, 'draw regression')
            except Unsupported as e:
                assert e.issue['code'] == 'MODULE_DISABLED' and e.issue['feature'] == feature, e.issue
            else:
                raise AssertionError('Accepted disabled ' + name)
    tables = {(f['size'], f.get('outlineSize', 0)): f for f in ir['ui']['fonts']}
    assert {'|Blue', '|Green', '|Red', '|B', '|C', '|D', '|First', '|Hidden'} <= tables[16, 0]['runs'].keys()
    assert {'|Gold', '|Mint'} <= tables[18, 2]['runs'].keys()
    assert '|A' in tables[25, 2]['runs']
    assert all(len(glyph) >= 4 for glyph in tables[18, 2]['runs']['|Gold'][2])


def metrics(stock, drawn, rect):
    a, b = stock.crop(rect).tobytes(), drawn.crop(rect).tobytes()
    diff = [abs(x-y) for x, y in zip(a, b)]
    bad = sum(max(diff[i:i+3]) > 3 for i in range(0, len(diff), 3))
    return dict(peak=max(diff), mae=round(sum(diff)/len(diff), 5), bad=bad, pixels=len(diff)//3)


def images(work, jobs, has_stock):
    from PIL import Image
    regions = {
        'full': (0, 0, *SIZE), 'dashes': (0, 0, 251, 48), 'pairs': (0, 48, 251, 70),
        'gradients': (0, 70, 251, 140), 'ellipses': (251, 0, 512, 63),
        'arcs': (251, 63, 512, 140), 'primitives': (0, 140, 323, 201),
        'thin': (323, 140, 512, 201), 'animation': (0, 201, 316, 232),
        'chars': (0, 232, 66, 352), 'paragraph': (66, 232, 142, 352),
        'outline': (142, 232, 234, 352), 'wrap': (234, 232, 360, 352),
        'clip': (360, 210, 512, 352),
    }
    summary = {}
    for job in jobs:
        dest = Path(job['dir'])
        for phase in ('red', 'blue'):
            with Image.open(dest / (phase + '.png')) as img:
                assert img.size == SIZE
                frame = img.convert('RGB')
            # Probe interiors, gaps and both sides of each clipping boundary.
            for xy, expected in [
                    ((13, 12), (255, 51, 26)), ((24, 12), (0, 0, 0)), ((117, 12), (255, 51, 26)),
                    ((235, 12), (0, 0, 0)), ((140, 35), (255, 255, 255)),
                    ((298, 31), (26, 128, 255)), ((384, 31), (0, 0, 0)),
                    ((185, 156), (255, 0, 0)), ((225, 156), (0, 255, 0)),
                    ((185, 189), (0, 0, 255)), ((225, 189), (255, 255, 0)),
                    ((335, 154), (255, 51, 26)), ((445, 170), (255, 51, 26)),
                    ((445, 171), (0, 0, 0)), ((445, 185), (26, 128, 255)),
                    ((369, 228), (0, 0, 0)), ((370, 225), (0, 0, 0)),
                    ((370, 226), (163, 102, 0)), ((498, 278), (0, 0, 0)), ((400, 334), (0, 0, 0))]:
                actual = frame.getpixel(xy)
                assert max(abs(a-b) for a, b in zip(actual, expected)) <= 2, (dest, phase, xy, actual)
            assert frame.crop((140, 334, 224, 352)).getbbox() is None
            assert frame.crop((142, 232, 232, 290)).getbbox()
            if has_stock:
                with Image.open(work / 'stock/.godot' / (phase + '.png')) as native_image:
                    reference = native_image.convert('RGB')
                key = dest.name + '/' + phase
                summary[key] = {k: metrics(reference, frame, box) for k, box in regions.items()}
                print(key, summary[key]['full'], flush=True)
            if job['target'] != 'browser':
                with Image.open(work / ('browser-' + job['renderer']) / (phase + '.png')) as same:
                    assert frame.tobytes() == same.convert('RGB').tobytes(), (dest, phase)
    save(work / 'pixels.json', summary)
    for key, stats in summary.items():
        for name, m in stats.items():
            if name == 'animation':
                assert m['peak'] <= 2, (key, name, m)
            else:
                assert m['bad'] <= m['pixels']*.01 and m['mae'] <= 1, (key, name, m)


def run(work, chrome, window, mini):
    project = fixture(work)
    data = native(project, work, window)
    raw, events, issues = extract(project)
    assert not issues, issues
    save(work / 'capture.json', [raw, events])
    ir, files, issues = link(project, raw, events)
    assert not issues, issues
    verify_bindings(ir)
    out = work / 'module'
    out.mkdir()
    build_payload(out, 'module', ir, files)
    result = replay(out / 'payload/game.mjs', REPLAY)
    compare(result, data['states'], tolerance=1e-4)
    print('PASS linked script state, disabled features, drawing cache and baked glyphs', flush=True)
    if chrome or mini:
        jobs = []
        for target in ['browser'] + (['wechat', 'douyin', 'taptap'] if mini else []):
            for renderer in ('canvas2d', 'webgl2'):
                dest = work / (target + '-' + renderer)
                dest.mkdir()
                build_payload(dest, target, ir, files, renderer)
                jobs.append(dict(dir=str(dest), target=target, renderer=renderer))
        save(work / 'jobs.json', jobs)
        subprocess.run(['node', TESTS / 'web-custom-draw-browser.cjs', work / 'jobs.json'],
                       cwd=HOME, check=True, timeout=60*len(jobs))
        images(work, jobs, window)
        print('PASS custom drawing probes and image comparisons', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--chrome', action='store_true')
    parser.add_argument('--native-window', action='store_true', help='compare with real Godot OpenGL pixels')
    parser.add_argument('--mini', action='store_true', help='run mini-game bundles against local SDK shims')
    args = parser.parse_args()
    run(prepare(), args.chrome or args.native_window, args.native_window, args.mini)

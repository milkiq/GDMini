"""Export the single Route Lab project, replay touch events and inspect actual package renders."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'build'))
from source import HOME, PIN, STOCK, extract, files as source_files, invoke, read, save, sha, stage
from link import link
from cli import build_payload

PROJECT = HOME / 'examples/route-lab'
TESTS = HOME / 'tests'
FPS = (13, 60, 121)
JOBS = (
    ('module', 'module', 'canvas2d'),
    ('canvas2d', 'browser', 'canvas2d'),
    ('webgl2', 'browser', 'webgl2'),
    ('douyin-canvas2d', 'douyin', 'canvas2d'),
    ('douyin-webgl2', 'douyin', 'webgl2'),
)


def check(ok, *details):
    if not ok:
        raise AssertionError(details)


def node(name, *args):
    proc = subprocess.run(['node', TESTS / name, *args], cwd=HOME, capture_output=True, timeout=130)
    check(not proc.returncode, name, proc.stderr.decode('utf8', 'replace')[-3000:])
    return json.loads(proc.stdout)


def fingerprint():
    return {p.relative_to(PROJECT).as_posix(): sha(p.read_bytes()) for p in source_files(PROJECT)}


def export(out, raw, trace):
    ir, files, issues = link(PROJECT, raw, trace)
    check(not issues, issues)
    active = {f['id'] for f in ir['features']}
    check(active.issuperset({'tiles', 'physics', 'character', 'animated', 'pathfinding', 'sprite',
                            'atlas', 'fonts', 'ui_button', 'ui_label', 'touch'}), active)
    atlas = (PROJECT / 'route.png').read_bytes()
    check(list(files.values()).count(atlas) == 1, 'missing or duplicated shared atlas')
    result = {}
    for name, target, renderer in JOBS:
        dest = out / name
        dest.mkdir()
        members = build_payload(dest, target, ir, files, renderer)
        modules = read(dest / 'report/modules.json')
        generated = (dest / 'report/generated.mjs').read_text('utf8')
        for unit in ('tiles', 'animated-sprite', 'astar-grid', 'character', 'physics-space', 'font', 'ui-button'):
            check('dist/' + unit + '.js' in modules, name, unit)
        check(('dist/webgl.js' in modules) == (renderer == 'webgl2'), name, renderer)
        check(('dist/raster.js' in modules) == (target != 'module' and renderer == 'canvas2d'), name, renderer)
        check('get_used_cells_by_id' in generated and 'move_and_collide' in generated
              and 'move_and_slide' in generated and 'get_id_path' in generated, name)
        check(not any(k.endswith('.wasm') for k in members), name, list(members))
        if target == 'douyin':
            check(read(dest / 'payload/game.json')['deviceOrientation'] == 'landscape', name)
            check(not (dest / 'report/image-urls.json').exists(), name)
            check(b'data:image/' not in (dest / 'payload/game.js').read_bytes(), name)
            for key, data in files.items():
                check(members[key]['sha256'] == sha(data), name, key)
        result[name] = {'generated': sha(generated.encode('utf8')), 'files': len(members),
                        'uncompressedBytes': sum(m['bytes'] for m in members.values()),
                        'archiveBytes': (dest / 'export.zip').stat().st_size}
    check(len({v['generated'] for v in result.values()}) == 1, result)
    return result


def native_capture(src, profile, out):
    cmd = [STOCK, '--path', src, '--log-file', profile / 'visual.log', '--script', 'res://oracle.gd',
           '--position', '-12000,-12000', '--resolution', '800x448', '--fixed-fps', '60',
           '--rendering-method', 'gl_compatibility', '--disable-vsync', '--audio-driver', 'Dummy',
           '--quit-after', '860', '--verbose', '--', '--visual']
    proc = subprocess.run(cmd, cwd=src, env=dict(os.environ, APPDATA=str(profile), LOCALAPPDATA=str(profile),
                          GDMINI_TRACE_FILE=''), capture_output=True, timeout=100,
                          creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    text = (proc.stdout + proc.stderr).decode('utf8', 'replace')
    (out / 'visual.log').write_text(text, 'utf8')
    errors = [line.strip() for line in text.splitlines() if 'ERROR:' in line or 'Parse Error' in line]
    if 'platform/windows/os_windows.cpp:' in text and 'Loaded builtin CA certificates' in text:
        ca = 'ERROR: Failed to read the root certificate store.'
        if errors.count(ca) == 1:
            errors.remove(ca)
    check(not proc.returncode and not errors and 'Godot Engine v' + PIN['editor_version'] in text,
          proc.returncode, errors, text[-800:])
    baseline = out / 'godot'
    baseline.mkdir()
    meta = baseline / 'route.json'
    shutil.copyfile(src / '.godot/route.json', meta)
    capture = read(meta)
    check(capture['method'] == 'gl_compatibility' and capture['driver'], capture)
    check(capture['photos'] == [photo[0] for photo in read(TESTS / 'route_steps.json')['photos']], capture)
    for name in capture['photos']:
        shutil.copyfile(src / '.godot' / (name + '.png'), baseline / (name + '.png'))
    return meta


def inspect_visual(meta):
    from PIL import Image, ImageChops
    out = meta.parent.parent
    capture = read(meta)
    browser = node('route_browser.mjs', out / 'canvas2d', out / 'webgl2')
    index = dict(capture['rows'])
    atlas = Image.open(PROJECT / 'route.png').convert('RGBA')
    tiles = [atlas.crop((40*i, 0, 40*(i+1), 40)) for i in range(8)]
    # Isolate only the known round-rect antialiasing corners. The rest of
    # the UI, including all baked text and the centre badge, has tolerance 1.
    controls = [(528, 96, 248, 320, 10), (616, 108, 72, 54, 6), (538, 168, 72, 54, 6),
                (694, 168, 72, 54, 6), (616, 228, 72, 54, 6), (538, 296, 228, 52, 6),
                (538, 354, 228, 52, 6)]
    corners = [(a, b, a+r, b+r) for x, y, w, h, r in controls
               for a in (x, x+w-r) for b in (y, y+h-r)]
    nonboard = [(0, 0, 800, 96), (0, 416, 800, 448), (0, 96, 24, 416), (504, 96, 800, 416)]

    def board_frame(image, name, renderer):
        # Validate the whole board independently against the source atlas,
        # including the courier. Hover phase may differ, position may not.
        state = index[name]
        frame = None
        for x, y, tile, _solid in capture['cells']:
            base = tiles[tile]
            if [x, y] == index['delivery']['cell']:
                base = Image.alpha_composite(base, tiles[3])
            if [x, y] == index['collect']['cell'] and state['pickup']:
                base = Image.alpha_composite(base, tiles[2])
            left, top = 24 + 40*x, 96 + 40*y
            actual = image.crop((left, top, left+40, top+40)).tobytes()
            if [x, y] == state['cell']:
                matches = [i for i, sprite in enumerate(tiles[4:])
                           if actual == Image.alpha_composite(base, sprite).convert('RGB').tobytes()]
                check(len(matches) == 1, name, renderer, 'animated courier pose', x, y)
                frame = matches[0]
            else:
                check(actual == base.convert('RGB').tobytes(), name, renderer, 'board', x, y)
        check(frame is not None, name, renderer, 'courier absent')
        return frame

    def count_above(diff, rects, threshold):
        return sum(sum(diff.crop(rect).histogram()[threshold+1:]) for rect in rects)

    reports = {}
    for name in capture['photos']:
        expected = Image.open(meta.parent / (name + '.png')).convert('RGB')
        check(expected.size == (800, 448), expected.size)
        reports[name] = {'nativePose': board_frame(expected, name, 'godot')}
        for renderer in ('canvas2d', 'webgl2'):
            actual = Image.open(out / renderer / 'shots' / (name + '.png')).convert('RGB')
            check(actual.size == expected.size, name, renderer, actual.size)
            pose = board_frame(actual, name, renderer)
            r, g, b = ImageChops.difference(expected, actual).split()
            diff = ImageChops.lighter(ImageChops.lighter(r, g), b)
            normal = count_above(diff, nonboard, 1) - count_above(diff, corners, 1)
            aa = count_above(diff, corners, 10)
            peak = max(diff.crop(rect).getextrema()[1] for rect in corners)
            check(normal == 0 and aa <= 20 and peak <= 48, name, renderer,
                  'UI pixels above 1 outside corners / corner pixels above 10 / peak', normal, aa, peak)
            reports[name][renderer] = {'pose': pose, 'cornerPixelsAbove10': aa, 'cornerPeak': peak,
                                       'uiAbove1OutsideCorners': normal, 'exactBoardCells': len(capture['cells'])}
    return {'engine': capture['driver'], **browser, 'events': reports}


def run(out, raw, trace, visual):
    summary = {'godot': PIN['editor_version'], 'builds': export(out, raw, trace)}
    with tempfile.TemporaryDirectory(prefix='.r-', dir=HOME) as tmp:
        src, profile = Path(tmp) / 'src', Path(tmp) / 'p'
        stage(PROJECT, src)
        invoke(STOCK, src, profile, ['--editor', '--import'])
        for name in ('oracle.gd', 'steps.json'):
            shutil.copyfile(TESTS / ('route_' + name), src / name)
        logs = []
        for fps in FPS:
            invoke(STOCK, src, profile, ['--script', 'res://oracle.gd', '--fixed-fps', str(fps), '--quit-after', '860'])
            logs.append(out / ('godot-' + str(fps) + '.json'))
            shutil.copyfile(src / '.godot/route.json', logs[-1])
        if visual:
            logs.append(native_capture(src, profile, out))
        summary['events'] = node('route_replay.mjs', out / 'module/payload/game.mjs', *logs)
    if visual:
        summary['visual'] = inspect_visual(logs[-1])
    summary['status'] = 'passed' if visual else 'passed-without-visual'
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out', type=Path)
    parser.add_argument('--no-visual', action='store_true')
    args = parser.parse_args()
    out = args.out.resolve()
    check(not out.is_relative_to(PROJECT), out)
    out.mkdir(parents=True)
    before = fingerprint()
    raw, trace, issues = extract(PROJECT)
    check(not issues, issues)
    summary = run(out, raw, trace, not args.no_visual)
    check(before == fingerprint(), 'export or probe modified project files')
    summary['source'] = before
    save(out / 'summary.json', summary)
    print(json.dumps({k: summary[k] for k in ('status', 'events')}))


if __name__ == '__main__':
    main()

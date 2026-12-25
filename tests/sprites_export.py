"""Build one native fixture, replay Godot event slices and compare shipping renderers."""
import argparse
from copy import deepcopy
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'build'))
from source import HOME, PIN, STOCK, Unsupported, extract, invoke, read, save, sha, stage
from link import link
from cli import build_payload

TESTS = HOME / 'tests'
PROJECT = TESTS / 'fixtures/sprites'
FPS = (8, 29, 60)


def check(ok, *details):
    if not ok:
        raise AssertionError(details)


def node(name, *args):
    proc = subprocess.run(['node', TESTS / name, *args], cwd=HOME, capture_output=True, timeout=100)
    check(not proc.returncode, name, proc.stderr.decode('utf8', 'replace')[:3000])
    return json.loads(proc.stdout)


def export(out, jobs, raw, trace):
    ir, files, issues = link(PROJECT, raw, trace)
    check(not issues, issues)
    graph = ir['graph']
    check(all(s['startup'] and s['preloads'] == s['dependencies'] for s in graph.values()), graph)
    for kind, count in {'Texture2D': 1, 'AtlasTexture': 4, 'SpriteFrames': 2}.items():
        check(sum(v['kind'] == kind for v in graph.values()) == count, kind)
    check(len(files) == 1, list(files))
    key, = files
    check(files[key] == (PROJECT / 'tiles.png').read_bytes(), key)
    builds = {}
    for name, target, backend in jobs:
        dest = out / name
        dest.mkdir()
        members = build_payload(dest, target, ir, files, backend)
        modules = read(dest / 'report/modules.json')
        code = (dest / 'report/generated.mjs').read_bytes()
        for unit in ('sprite', 'atlas', 'sprite-frames', 'animated-sprite'):
            check('dist/' + unit + '.js' in modules, name, unit)
        check(('dist/webgl.js' in modules) == (backend == 'webgl2'), name)
        check(('dist/raster.js' in modules) == (target != 'module' and backend == 'canvas2d'), name)
        embedded = dest / 'report/image-urls.json'
        if embedded.exists():
            import base64
            images = read(embedded)
            check(list(images) == [key] and key not in members, name, images.keys())
            check(base64.b64decode(images[key].split(',')[1]) == files[key], name)
        else:
            check(members[key]['sha256'] == sha(files[key]), name)
        if target == 'douyin':
            check(not embedded.exists() and b'data:image/' not in (dest / 'payload/game.js').read_bytes(), name)
        builds[name] = {'generated': sha(code), 'archiveBytes': (dest / 'export.zip').stat().st_size,
                        'texture': key, 'standalonePNG': key in members}
    check(len({b['generated'] for b in builds.values()}) == 1, builds)
    return builds


def negatives(raw, trace):
    result = {}
    for case, code in {
        'cols': 'SPRITE_GRID', 'frame': 'SPRITE_FRAME', 'region': 'SPRITE_REGION',
        'crop': 'SPRITE_REGION', 'clip': 'ATLAS_FILTER', 'margin': 'ATLAS_MARGIN',
        'cycle': 'RESOURCE_CYCLE', 'library': 'SPRITE_DEPENDENCIES',
        'duration': 'SPRITE_DURATION', 'loop': 'SPRITE_ANIMATION', 'missing': 'SPRITE_ANIMATION',
        'atlas': 'MODULE_DISABLED', 'animated': 'MODULE_DISABLED', 'sprite': 'MODULE_DISABLED',
    }.items():
        scene = deepcopy(raw)
        cat = scene['catalog']
        crop = cat['res://crop.tres']
        book = cat['res://book.tres']
        nodes = {n['name']: n for n in scene['scenes']['res://main.tscn']['nodes']}

        def set_prop(name, field, value):
            props = nodes[name]['props']
            check(field in dict(props), name, field)
            nodes[name]['props'] = [[k, value if k == field else v] for k, v in props]

        disabled = ()
        if case == 'cols':
            set_prop('Strip', 'hframes', 0)
        elif case == 'frame':
            set_prop('Strip', 'frame', 6)
        elif case == 'region':
            set_prop('Region', 'region_rect', {'k': 'Rect2', 'v': [16, 8, 8.1, 8]})
        elif case == 'crop':
            crop['region'][2] = 16.2
        elif case == 'clip':
            crop['filterClip'] = 1
        elif case == 'margin':
            crop['margin'][0] = 1
        elif case == 'cycle':
            crop.update(atlas='res://crop.tres', dependencies=['res://crop.tres'])
        elif case == 'library':
            book['dependencies'].pop()
        elif case == 'duration':
            book['animations'][0]['frames'][0][1] = 0
        elif case == 'loop':
            book['animations'][0]['loop'] = 3
        elif case == 'missing':
            set_prop('Major', 'autoplay', 'absent')
        else:
            disabled = (case,)
        try:
            _, _, issues = link(PROJECT, scene, trace, disabled)
        except Unsupported as exc:
            issues = [exc.issue]
        check(any(e['code'] == code for e in issues), case, code, issues)
        result[case] = code
    return result


def timelines(src, profile, out):
    recordings = []
    for fps in FPS:
        invoke(STOCK, src, profile, ['--script', 'res://oracle.gd', '--fixed-fps', str(fps), '--quit-after', '115'])
        log = out / ('godot-' + str(fps) + '.json')
        shutil.copyfile(src / '.godot/sprite-oracle.json', log)
        recordings.append(log)
    runs = node('sprites_replay.mjs', out / 'module/payload/game.mjs', *recordings)
    check(len(runs) == len(FPS) and all(r['events'] > 0 for r in runs), runs)
    return dict(zip(FPS, runs))


def native_capture(src, profile, out):
    cmd = [STOCK, '--path', src, '--log-file', profile / 'visual.log', '--script', 'res://capture.gd',
           '--position', '-12000,-12000', '--resolution', '256x144', '--fixed-fps', '60',
           '--rendering-method', 'gl_compatibility', '--disable-vsync', '--audio-driver', 'Dummy',
           '--quit-after', '145', '--verbose']
    proc = subprocess.run(cmd, cwd=src, env=dict(os.environ, APPDATA=str(profile), LOCALAPPDATA=str(profile),
                          GDMINI_TRACE_FILE=''), capture_output=True, timeout=90,
                          creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    text = (proc.stdout + proc.stderr).decode('utf8', 'replace')
    (out / 'visual.log').write_text(text, 'utf8')
    errors = [l for l in text.splitlines() if 'ERROR:' in l or 'Parse Error' in l]
    if 'platform/windows/os_windows.cpp:' in text and 'Loaded builtin CA certificates' in text:
        ca = 'ERROR: Failed to read the root certificate store.'
        if errors.count(ca) == 1:
            errors.remove(ca)
    check(not proc.returncode and not errors and 'Godot Engine v' + PIN['editor_version'] in text,
          proc.returncode, errors, text[-800:])
    baseline = out / 'godot'
    baseline.mkdir()
    meta = baseline / 'visual.json'
    shutil.copyfile(src / '.godot/visual.json', meta)
    info = read(meta)
    check(info['method'] == 'gl_compatibility' and info['steps'] == 120 and info['size'] == [256, 144], info)
    states = [s['frames'] for s in info['events']]
    for i, values in enumerate(({0, 1, 2}, {0, 1, 2}, {0, 1}, {3, 4})):
        check({s[i] for s in states} == values, i, states)
    for name in info['shots'].values():
        shutil.copyfile(src / '.godot' / name, baseline / name)
    return meta


def pixels(meta, backends):
    from PIL import Image, ImageChops
    out = meta.parent.parent
    info = read(meta)
    browser = node('sprites_browser.mjs', meta, *(out / b for b in backends))
    distinct = set()
    for name in info['shots'].values():
        expected = Image.open(meta.parent / name).convert('RGBA')
        distinct.add(sha(expected.tobytes()))
        check(expected.size == tuple(info['size']), name, expected.size)
        for backend in backends:
            actual = Image.open(out / backend / 'shots' / name).convert('RGBA')
            check(actual.size == expected.size, name, backend, actual.size)
            diff = ImageChops.difference(expected, actual)
            bounds = [band.getbbox() for band in diff.split()]
            if any(bounds):
                diff.convert('RGB').save(out / backend / ('diff-' + name))
                raise AssertionError((backend, name, bounds, diff.getextrema()))
    check(len(distinct) >= 6, distinct)
    return {'size': info['size'], 'events': len(info['events']), 'godot': info['driver'],
            'shots': len(info['shots']), 'distinct': len(distinct), 'differentPixels': 0, **browser}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out', type=Path)
    parser.add_argument('--no-visual', action='store_true', help='Only run link, export and native event tests.')
    args = parser.parse_args()
    out = args.out.resolve()
    check(not out.is_relative_to(PROJECT), out)
    out.mkdir(parents=True)
    jobs = [('module', 'module', 'canvas2d'), ('canvas2d', 'browser', 'canvas2d'),
            ('webgl2', 'browser', 'webgl2'), ('douyin', 'douyin', 'webgl2')]
    fingerprint = {p.name: sha(p.read_bytes()) for p in PROJECT.iterdir() if p.is_file()}
    raw, trace, issues = extract(PROJECT)
    check(not issues, issues)
    summary = {'godot': PIN['editor_version'], 'fixture': fingerprint, 'builds': export(out, jobs, raw, trace),
               'rejections': negatives(raw, trace)}
    # Godot stores shader fingerprints in extra-long nested paths on Windows.
    # Keep the disposable profile close to the SDK regardless of the report path.
    with tempfile.TemporaryDirectory(prefix='.s-', dir=HOME) as tmp:
        src = Path(tmp) / 'project'
        profile = Path(tmp) / 'p'
        stage(PROJECT, src)
        invoke(STOCK, src, profile, ['--editor', '--import'])
        for name in ('sprites_oracle.gd', 'sprites_steps.json', 'sprites_capture.gd'):
            shutil.copyfile(TESTS / name, src / name.removeprefix('sprites_'))
        summary['timelines'] = timelines(src, profile, out)
        if not args.no_visual:
            meta = native_capture(src, profile, out)
            summary['visual'] = pixels(meta, ['canvas2d', 'webgl2'])
    check(fingerprint == {p.name: sha(p.read_bytes()) for p in PROJECT.iterdir() if p.is_file()}, 'changed fixture')
    summary['status'] = 'passed' if not args.no_visual else 'passed-without-visual'
    save(out / 'summary.json', summary)
    print(json.dumps({k: summary.get(k) for k in ('status', 'timelines', 'visual')}))


if __name__ == '__main__':
    main()

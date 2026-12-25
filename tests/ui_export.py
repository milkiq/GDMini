"""Compare official Godot 4.8 controls, text masks and packaged browser gestures."""
import argparse
from copy import deepcopy
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

from p5_shared import HOME, TESTS, STOCK, build_payload, compare, extract, invoke, link, read, save, stage
from source import PIN, Unsupported, sha, toolcheck
from cli import project_build
from ui import BUILTIN_FONT_SHA

PROJECT = TESTS / 'fixtures/ui'
BACKENDS = ('webgl2', 'canvas2d')


def require(ok, *details):
    if not ok:
        raise AssertionError(details)


def node(script, *args):
    result = subprocess.run(['node', TESTS / script, *args], cwd=HOME, capture_output=True, timeout=90)
    require(not result.returncode, script, result.stderr.decode('utf8', 'replace')[-2100:])
    return json.loads(result.stdout)


def prepare(out):
    raw, trace, issues = extract(PROJECT)
    require(not issues, issues)
    ir, files, issues = link(PROJECT, deepcopy(raw), trace)
    require(not issues, issues)
    require({'ui', 'ui_box', 'ui_label', 'ui_texture', 'ui_button', 'fonts', 'touch', 'tint'}
            <= {f['id'] for f in ir['features']}, ir['features'])
    ui = ir['ui']
    require(len(ui['fonts']) == len(ui['images']) == 2, 'unexpected font count')
    require([(f['size'], f['units']) for f in ui['fonts']] == [(16, 4), (20, 2)], 'font phases')
    require(set(ui['images']) <= set(files), 'missing startup atlas')
    require(files['assets/OpenSans-OFL.txt'] == (HOME / 'build/codecs/ui-OpenSans-OFL.txt').read_bytes(),
            'font license missing')
    require('|Score: 8' in ui['fonts'][0]['runs'] and '|Victory!' in ui['fonts'][0]['runs'], 'runtime vocabulary')
    require(len(ui['fonts'][1]['runs']['|office fi'][2]) < len('office fi'), 'lost ligature shaping')
    jobs = [('module', 'module', 'canvas2d'), ('douyin', 'douyin', 'webgl2')]
    jobs.extend((name, 'browser', name) for name in BACKENDS)
    exports = {}
    for name, target, renderer in jobs:
        dest = out / name
        dest.mkdir()
        result = build_payload(dest, target, ir, files, renderer)
        require('assets/OpenSans-OFL.txt' in result, name, 'missing OFL notice')
        modules = read(dest / 'report/modules.json')
        require(all('dist/' + unit + '.js' in modules for unit in ['font', 'ui', 'label', 'ui-button']), modules)
        if name == 'douyin':
            require(set(files) <= set(result) and b'data:image/' not in (dest / 'payload/game.js').read_bytes(),
                    'Douyin must load independent assets')
        require(not any(p.endswith(('.woff2', '.otf', '.ttf')) for p in result), 'source font included')
        exports[name] = {'archiveBytes': (dest / 'export.zip').stat().st_size,
                         'source': sha((dest / 'report/generated.mjs').read_bytes())}
    require(len({o['source'] for o in exports.values()}) == 1, 'different generated games')
    return raw, trace, {'exports': exports, 'atlasBytes': sum(len(files[p]) for p in ui['images']),
                        'glyphs': [len(f['glyphs']) for f in ui['fonts']]}


def native_window(src, profile):
    # This optional job requires an actual display and compatibility GL.
    cmd = [STOCK, '--path', src, '--log-file', profile / 'visual.log', '--script', 'res://capture.gd',
           '--position', '-12000,-12000', '--resolution', '320x180', '--fixed-fps', '60',
           '--rendering-method', 'gl_compatibility', '--disable-vsync', '--audio-driver', 'Dummy',
           '--quit-after', '160', '--verbose', '--', '--visual']
    proc = subprocess.run(cmd, cwd=src, env=dict(os.environ, APPDATA=str(profile), LOCALAPPDATA=str(profile),
                          GDMINI_TRACE_FILE=''), capture_output=True, timeout=90,
                          creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    text = (proc.stdout + proc.stderr).decode('utf8', 'replace')
    errors = [x for x in text.splitlines() if 'ERROR:' in x or 'Parse Error' in x]
    require(not proc.returncode and not errors and 'Godot Engine v' + PIN['editor_version'] in text,
            proc.returncode, errors, text[-500:])


def oracle(out, tmp, window):
    src = tmp / 'source'
    stage(PROJECT, src)
    profile = tmp / 'profile'
    invoke(STOCK, src, profile, ['--editor', '--import'])
    for name, destination in [('ui_oracle.gd', 'capture.gd'), ('ui_steps.json', 'steps.json'), ('ui_masks.gd', 'masks.gd')]:
        shutil.copyfile(TESTS / name, src / destination)
    if window:
        native_window(src, profile)
    else:
        invoke(STOCK, src, profile, ['--script', 'res://capture.gd', '--quit-after', '160'])
    result = read(src / '.godot/probe.json')
    if window:
        require(result.pop('method') == 'gl_compatibility', 'unexpected Godot graphics method')
        require(result.pop('driver').startswith('opengl3'), 'expected native compatibility GL')
    require(result['size'] == [320, 180] and len(result['rows']) == len(read(TESTS / 'ui_steps.json')), 'missing state')
    expected = out / 'godot'
    expected.mkdir()
    for path in (src / '.godot').glob('*.png'):
        if path.name.startswith(('mask-', 'event-')):
            shutil.copyfile(path, expected / path.name)
    save(expected / 'state.json', result)
    actual = node('ui_replay.mjs', out / 'module/payload/game.mjs')
    save(out / 'module/state.json', actual)
    compare(actual, result)
    rows = actual['rows']
    require(rows[2]['taps'] == 0 and rows[4]['taps'] == rows[6]['taps'] == 1 and rows[8]['taps'] == 2,
            'wrong cancellation, disabled or toggle semantics')
    require(rows[12]['text'] == 'Victory!' and rows[4]['text'] == 'Score: 8', 'UI updates absent')
    require(len(list(expected.glob('mask-*.png'))) == 4, 'missing independent text masks')
    return rows, src / '.godot/project-font.woff2'


def custom_font(tmp, font, main):
    # Construct a real project-local WOFF2 from the pinned stock editor in the
    # temporary test scope. No dependency on C:/Windows/Fonts or a test game's font.
    require(sha(font.read_bytes()) == BUILTIN_FONT_SHA, 'unexpected source for project font')
    src = tmp / 'custom-source'
    src.mkdir()
    shutil.copyfile(font, src / 'local.woff2')
    shutil.copyfile(PROJECT / 'project.godot', src / 'project.godot')
    shutil.copyfile(PROJECT / 'vocabulary.txt', src / 'vocabulary.txt')
    (src / 'main.tscn').write_text("""[gd_scene load_steps=2 format=3]

[ext_resource type="FontFile" path="res://local.woff2" id="1"]

[node name="Root" type="Label"]
theme_override_fonts/font = ExtResource("1")
theme_override_font_sizes/font_size = 16
text = "Score: 7"
""", 'utf8')
    notice = b'Project glyph test. Open Sans. See assets/OpenSans-OFL.txt.'
    (src / 'local.woff2.LICENSE.txt').write_bytes(notice)
    dest = tmp / 'font-package'
    report = project_build(src, dest, 'douyin', renderer='webgl2')
    require(report['status'] == 'built', report.get('issues'))
    require('assets/OpenSans-OFL.txt' in report['files'] and
            'assets/font-' + sha(notice) + '.txt' in report['files'], 'font notices missing')
    require(not any(p.endswith('.woff2') for p in report['files']), 'source font shipped')
    require(not set(report['modules']).intersection({'dist/ui.js', 'dist/ui-button.js'}),
            'Label-only game retained unrelated UI code')
    data = read(dest / 'report/linked.json')['ui']['fonts'][0]
    ref = read(main / 'report/linked.json')['ui']['fonts'][0]
    compare(data['runs']['|Score: 7'], ref['runs']['|Score: 7'])
    return {'format': 'woff2', 'sourceBytes': font.stat().st_size, 'sameRun': True}


def negatives(raw, trace):
    caught = {}
    for case, code in [('font-module', 'MODULE_DISABLED'), ('missing-glyph', 'FONT_GLYPH'),
                       ('multiline-button', 'UI_TEXT'), ('tile', 'UI_MODE'), ('fill-alignment', 'UI_MODE'),
                       ('private-slot', 'UI_FIELD'), ('bad-size', 'FONT_SIZE')]:
        copy = deepcopy(raw)
        nodes = {n['name']: n for n in copy['scenes']['res://main.tscn']['nodes']}
        if case == 'missing-glyph':
            nodes['Score']['props'].append(['text', '\u4e2d'])
        if case == 'multiline-button':
            nodes['Action']['props'].append(['text', 'Line\nBreak'])
        if case == 'tile':
            nodes['Icon']['props'].append(['stretch_mode', 1])
        if case == 'fill-alignment':
            nodes['Score']['props'].append(['horizontal_alignment', 3])
        if case == 'private-slot':
            nodes['Score']['props'].append(['gdmini_ui', 42])
        if case == 'bad-size':
            nodes['Score'].setdefault('ui', {})['font_size'] = 500
        try:
            _, _, issues = link(PROJECT, copy, trace, ('fonts',) if case == 'font-module' else ())
        except Unsupported as exc:
            issues = [exc.issue]
        require(any(i['code'] == code for i in issues), 'mutation did not fail as expected', case, issues)
        caught[case] = code
    return caught


def pixels(out, rows, window):
    from PIL import Image, ImageChops
    report = node('ui_browser.cjs', out)
    save(out / 'drivers.json', report)
    count = report['webgl2']['count']
    require(count == report['canvas2d']['count'] == 9, 'incomplete gesture run')
    results = {}

    def compare_images(a, b, key, limit=1):
        require(a.size == b.size, 'pixel dimensions', key)
        diff = ImageChops.difference(a, b)
        peak = max(c[1] for c in diff.getextrema())
        if peak > limit:
            diff.save(out / ('diff-' + key + '.png'))
            raise AssertionError((key, peak, diff.getbbox()))
        results[key] = peak

    for index in range(1, count + 1):
        name = 'event-%02d.png' % index
        shots = {backend: Image.open(out / backend / name).convert('RGB') for backend in BACKENDS}
        require(all(pic.size == (320, 180) for pic in shots.values()), 'unexpected viewport size')
        compare_images(*shots.values(), 'backends-' + str(index))
        if window:
            ref = Image.open(out / 'godot' / name).convert('RGB')
            for backend, img in shots.items():
                compare_images(ref, img, 'native-' + backend + '-' + str(index), 2)
        for j, color in [(1, (255, 207, 128)), (6, (255, 255, 255))]:
            # These two labels occupy solid, independently specified backgrounds.
            step = 1 if index < 5 else 5
            mask = Image.open(out / 'godot' / f'mask-{step}-{j}.png').getchannel('A')
            x, y = map(int, rows[index-1]['geometry'][j][4])
            require(mask.getbbox() and mask.getextrema()[1] == 255, 'empty glyph reference')
            expected = Image.composite(Image.new('RGB', mask.size, color), Image.new('RGB', mask.size, (32, 48, 80)), mask)
            for backend, img in shots.items():
                actual = img.crop((x, y, x + mask.width, y + mask.height))
                compare_images(actual, expected, f'mask-{backend}-{index}-{j}')
                # Prove that a one-pixel placement regression cannot be hidden
                # by a large, flat, unchanged background.
                shifted = ImageChops.offset(actual, 1, 0)
                require(max(v[1] for v in ImageChops.difference(shifted, expected).getextrema()) > 1,
                        'ineffective glyph fault control')
    for backend in BACKENDS:
        hashes = [sha((out / backend / ('event-%02d.png' % i)).read_bytes()) for i in range(1, count + 1)]
        require(hashes[0] == hashes[2] and hashes[1] == hashes[3] and hashes[4] == hashes[5] == hashes[6]
                and hashes[7] == hashes[8] and len(set(hashes)) == 4, 'wrong visual gesture sequence', backend)
    return {'gestures': count, 'screenPairs': count, 'nativeWindowPairs': 2 * count if window else 0,
            'labelPairs': count * 4, 'differences': results}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out', type=Path)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument('--no-browser', action='store_true', help='State and export diagnostics only.')
    modes.add_argument('--native-window', action='store_true', help='Also compare native OpenGL window frames.')
    args = parser.parse_args()
    out = args.out.resolve()
    require(not out.is_relative_to(PROJECT), out)
    out.mkdir(parents=True)
    toolcheck()
    raw, trace, summary = prepare(out)
    with tempfile.TemporaryDirectory(dir=out) as directory:
        tmp = Path(directory)
        rows, font = oracle(out, tmp, args.native_window)
        summary['states'] = len(rows)
        summary['font'] = custom_font(tmp, font, out / 'module')
    summary['negative'] = negatives(raw, trace)
    if not args.no_browser:
        summary['visual'] = pixels(out, rows, args.native_window)
    summary['status'] = 'pass-without-browser' if args.no_browser else 'pass'
    save(out / 'summary.json', summary)
    print('PASS UI', summary['states'], 'events,', len(summary['negative']), 'negative controls,',
          len(summary.get('visual', {}).get('differences', {})), 'image pairs')


if __name__ == '__main__':
    main()

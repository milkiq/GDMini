"""Validate CanvasItemMaterial state and pixels on packaged Chrome and Godot 4.8."""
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

FIXTURE = TESTS / 'material_fixture'
BACKENDS = ('webgl2', 'canvas2d')
STEPS = 7


def require(value, *details):
    if not value:
        raise AssertionError(details)


def node(script, *args):
    proc = subprocess.run(['node', TESTS / script, *args], cwd=HOME, capture_output=True, timeout=90)
    require(not proc.returncode, script, proc.stderr.decode('utf8', 'replace')[-1800:])
    return json.loads(proc.stdout)


def native(src, profile):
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


def capture(tmp, dest, visual):
    src, profile = tmp / 'source', tmp / 'u'
    stage(FIXTURE, src)
    invoke(STOCK, src, profile, ['--editor', '--import'])
    shutil.copyfile(TESTS / 'material_oracle.gd', src / 'capture.gd')
    if visual:
        native(src, profile)
    else:
        invoke(STOCK, src, profile, ['--script', 'res://capture.gd', '--quit-after', '160'])
    result = read(src / '.godot/probe.json')
    require([r['taps'] for r in result['rows']] == list(range(STEPS)), 'incomplete native gesture sequence')
    dest.mkdir()
    if visual:
        require(result['method'] == 'gl_compatibility' and result['driver'].startswith('opengl3'), result)
        for i in range(STEPS):
            key = f'event-{i}.png'
            shutil.copyfile(src / '.godot' / key, dest / key)
    save(dest / 'state.json', result)
    return result


def modes(i):
    # Explicit truth table, independent of the JS scene walk. The inherited
    # child at index 10 has its own ADD but its immediate parent owns null.
    shared = int(i in (0, 1, 4, 5))
    branch = int(i in (0, 1, 3, 5))
    changing = int(i in (1, 2))
    return [shared, 0, shared, shared, changing, shared, shared, branch, branch,
            branch, 0, shared, 0, shared, shared]


def expected(index):
    """Independent RGB formula on an opaque surface. All edges are integral."""
    from PIL import Image
    result = Image.new('RGB', (320, 180), (32, 64, 96))
    mix = modes(index)
    solid = (0.5, 0.25, 0.125)
    other = (0.25, 0.5, 0.75)
    inherited = (0.25, 0.25, 0.125)

    def over(idx, box, rgb=solid, alpha=0.5):
        scale = 1 if mix[idx] else 1 - alpha
        lut = [min(255, int(255 * s * alpha + d * scale + 0.5)) for s in rgb for d in range(256)]
        result.paste(result.crop(box).point(lut), box)

    for i in range(5):
        over(i, (16 + i * 40, 16, 48 + i * 40, 48))
    over(5, (216, 16, 248, 48), (1, 0, 1), 1)
    over(6, (256, 16, 288, 48), (1, 0, 1), 0)
    over(7, (16, 64, 64, 88), inherited, 0.25)
    # Opaque, half, quarter and zero alpha texture strips after modulation.
    over(8, (96, 64, 112, 96), (0.5, 0, 0), 0.5)
    over(8, (112, 64, 128, 96), (0, 1, 0), 64 / 255)
    over(8, (128, 64, 144, 96), (0, 0, 1), 32 / 255)
    over(9, (192, 64, 224, 96), inherited, 0.25)
    over(10, (256, 64, 288, 96))
    over(11, (16, 112, 96, 152), other)
    over(12, (48, 112, 128, 152))
    over(13, (112, 112, 160, 152), other)
    over(14, (192, 112, 224, 152))
    return result.convert('RGBA')


def images(out, visual):
    from PIL import Image, ImageChops
    result = {}

    def pair(name, a, b):
        require(a.size == b.size == (320, 180), name, a.size, b.size)
        diff = ImageChops.difference(a, b)
        peak = [v[1] for v in diff.getextrema()]
        if max(peak) > 1 or peak[3] != 0 or a.getchannel('A').getextrema() != (255, 255):
            diff.convert('RGB').save(out / ('error-' + name + '.png'))
            raise AssertionError((name, peak))
        result[name] = peak

    def shot(group, i):
        return Image.open(out / group / f'event-{i}.png').convert('RGBA')

    for i in range(STEPS):
        ideal, gl, canvas = expected(i), shot('webgl2', i), shot('canvas2d', i)
        ideal.save(out / f'expected-{i}.png')
        pair(f'formula-gl-{i}', ideal, gl)
        pair(f'formula-canvas-{i}', ideal, canvas)
        pair(f'gl-canvas-{i}', gl, canvas)
        if visual:
            official = shot('godot', i)
            pair(f'godot-gl-{i}', official, gl)
            pair(f'godot-canvas-{i}', official, canvas)
            pair(f'godot-formula-{i}', official, ideal)
    wrong = shot('fault', 0)
    delta = ImageChops.difference(wrong, expected(0)).convert('RGB')
    delta.save(out / 'forced-mix-diff.png')
    values = delta.get_flattened_data() if hasattr(delta, 'get_flattened_data') else delta.getdata()
    changed = sum(max(p) > 1 for p in values)
    require(changed > 1000, 'failed to detect forced MIX', changed)
    return {'comparisons': len(result), 'maxRGBA': [max(v[j] for v in result.values()) for j in range(4)],
            'forcedMixFailures': changed, 'pairs': result}


def export(out):
    raw, trace, issues = extract(FIXTURE)
    require(not issues, issues)
    ir, files, issues = link(FIXTURE, deepcopy(raw), trace)
    require(not issues, issues)
    require('materials' in {f['id'] for f in ir['features']}, ir['features'])
    require(sorted(v['blend_mode'] for v in ir['catalog'].values()) == [0, 1], ir['catalog'])
    packages = {}
    for name, target, renderer in [('module', 'module', 'canvas2d'), ('douyin', 'douyin', 'webgl2'),
                                   ('canvas2d', 'browser', 'canvas2d'), ('webgl2', 'browser', 'webgl2')]:
        dest = out / name
        dest.mkdir()
        build_payload(dest, target, ir, files, renderer)
        modules = read(dest / 'report/modules.json')
        require('dist/material.js' in modules, modules)
        packages[name] = {'archive': (dest / 'export.zip').stat().st_size,
                          'source': sha((dest / 'report/generated.mjs').read_bytes()),
                          'materialBytes': modules['dist/material.js']}
    require(len({x['source'] for x in packages.values()}) == 1, 'generated scripts differ')
    return raw, trace, packages


def verify_states(out, reference):
    replay = node('material_replay.mjs', out / 'module/payload/game.mjs')
    save(out / 'module/state.json', replay)
    compare(replay['rows'], reference['rows'])
    browser = node('material_browser.cjs', out)
    save(out / 'browser.json', browser)
    require(all(len(browser[k]) == STEPS for k in BACKENDS), 'missing browser event')
    switches = []
    for i in range(STEPS):
        commands = modes(i)
        compare(replay['commands'][i], commands)
        compare(browser['canvas2d'][i]['draws'], [0, 0] + commands)
        # WebGL begins each frame in MIX. A texture or clip change without
        # a blend change must not issue another blendFunc call.
        transitions = [0]
        for mode in commands:
            if mode != transitions[-1]:
                transitions.append(mode)
        gl = browser['webgl2'][i]
        compare(gl['switches'], transitions)
        batches = [mode for j, mode in enumerate(commands)
                   if j == 0 or mode != commands[j - 1] or j in (7, 8, 9)]
        compare(gl['draws'], batches)
        switches.append(len(transitions) - 1)
    require(switches[-1] == 0, 'MIX-only frame must not change blend state')
    return {'states': STEPS, 'browser': browser['browser'], 'extraBlendChanges': switches}


def controls(tmp, out, raw, trace):
    failures = {}

    def reject(name, code, project=raw, events=trace, disabled=()):
        try:
            _, _, issues = link(FIXTURE, deepcopy(project), deepcopy(events), disabled)
        except Unsupported as error:
            issues = [error.issue]
        require(any(x['code'] == code for x in issues), name, issues)
        failures[name] = code

    reject('disabled', 'MODULE_DISABLED', disabled=('materials',))
    for field, value, code in [('blend_mode', 2, 'MATERIAL_MODE'), ('shader', 'custom', 'MATERIAL_PROFILE')]:
        bad = deepcopy(raw)
        bad['catalog']['res://shared.tres'][field] = value
        reject('catalog-' + field, code, bad)
    bad = deepcopy(raw)
    root = bad['scenes']['res://main.tscn']['nodes'][0]
    next(v for k, v in root['props'] if k == 'material')['path'] = 'res://patch.png'
    reject('wrong-slot', 'MATERIAL_SLOT', bad)
    bad = deepcopy(trace)
    cast = next(e for row in bad for e in row['events'] if e['op'] == 'write_cast')
    cast['type'] = cast['target']['t'] = 'int'
    reject('cast-not-a-reference', 'NATIVE_CAST', events=bad)
    for method in [False, True]:
        bad = deepcopy(trace)
        steps = next(row['events'] for row in bad if row['events'][0]['function_name'] == 'advance')
        target = next(e for e in steps if (e.get('method', {}).get('name') == 'set_blend_mode'
                      if method else e.get('name') == 'blend_mode'))
        slot = max(e['out'] for e in steps if e['op'] == 'add_or_get_constant') + 1
        steps.insert(steps.index(target), dict(op='add_or_get_constant', out=slot, constant={'t': 'int', 'v': '2'}))
        (target['arguments'][0] if method else target['source'])['i'] = slot
        reject('unsupported-' + ('setter' if method else 'property'), 'MATERIAL_MODE', events=bad)

    # Also exercise the Godot reader itself on real unsupported resources.
    src = tmp / 'profiles'
    src.mkdir()
    shutil.copyfile(FIXTURE / 'project.godot', src / 'project.godot')
    cases = [('CanvasItemMaterial', 'blend_mode = 2', 'blend_mode'),
             ('CanvasItemMaterial', 'render_priority = 2', 'no next pass or priority'),
             ('CanvasItemMaterial', 'particles_animation = true\nparticles_anim_h_frames = 0', 'positive particle frame counts'),
             ('CanvasItemMaterial', 'resource_local_to_scene = true', 'shared'),
             ('ShaderMaterial', '', 'ShaderMaterial')]
    lines = ['[gd_scene load_steps=6 format=3]']
    for i, (kind, data, _) in enumerate(cases):
        lines.extend([f'[sub_resource type="{kind}" id="M{i}"]', data])
    lines.append('[node name="Root" type="Node2D"]')
    for i in range(len(cases)):
        lines.extend([f'[node name="Bad{i}" type="ColorRect" parent="."]', f'material = SubResource("M{i}")'])
    scene = src / 'main.tscn'
    scene.write_text('\n\n'.join(lines) + '\n', 'utf8')
    _, _, issues = extract(src)
    for i, (kind, _, why) in enumerate(cases):
        require(any('Bad' + str(i) in x['where'] and why in x['feature'] for x in issues), issues)
        failures[kind + str(i)] = 'SCENE_FEATURE'

    # A separate package without any material features must drop the bindings,
    # constructor, canvas blend mode and draw-command flag at build time.
    scene.write_text('[gd_scene format=3]\n[node name="Root" type="ColorRect"]\n'
                     'offset_right = 16.0\noffset_bottom = 16.0\n', 'utf8')
    simple, events, issues = extract(src)
    require(not issues, issues)
    ir, files, issues = link(src, simple, events, disabled=('materials',))
    require(not issues and 'materials' not in {f['id'] for f in ir['features']}, issues)
    for backend in BACKENDS:
        dest = out / ('plain-' + backend)
        dest.mkdir()
        build_payload(dest, 'browser', ir, files, backend)
        modules = read(dest / 'report/modules.json')
        code = (dest / 'payload/game.js').read_text('utf8')
        require(not set(modules).intersection({'dist/material.js','dist/lights.js','dist/canvas-lighting.js',
                                               'dist/light-shadows.js'}) and not any(key in code for key in
                ('use_parent_material', 'blend_mode', 'lighter', 'additive', 'Canvas ADD unavailable')),
                backend, 'unused material code present')
    return failures


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('out', type=Path)
    parser.add_argument('--native-window', action='store_true', help='capture Godot Compatibility GL via a display')
    args = parser.parse_args()
    toolcheck()
    out = args.out.resolve()
    require(not out.is_relative_to(FIXTURE), 'output may not contaminate the input project')
    out.mkdir(parents=True)
    with tempfile.TemporaryDirectory(dir=out) as folder:
        tmp = Path(folder)
        raw, trace, packages = export(out)
        reference = capture(tmp, out / 'godot', args.native_window)
        result = {'official': PIN['editor_version'], 'nativeWindow': args.native_window,
                  'driver': reference.get('driver'), 'packages': packages}
        result.update(verify_states(out, reference))
        result.update(images(out, args.native_window))
        result['rejected'] = controls(tmp, out, raw, trace)
    result['status'] = 'pass'
    save(out / 'summary.json', result)
    print('PASS', STEPS, 'states,', result['comparisons'], 'RGBA pairs, peak', result['maxRGBA'],
          len(result['rejected']), 'rejected cases, native window:', args.native_window)


if __name__ == '__main__':
    main()

"""Web and mini-game regression suite. Run npm run build first.

The default set compares real Godot projects against generated game modules.
--full also uses Chrome, a local HTTP/WebSocket server and the SDK test doubles.
"""
import argparse
import json
from pathlib import Path
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
PY = (sys.executable, '-B', '-X', 'utf8')
CORE = ('web_recorder', 'web_guards', 'web_services', 'web_storage', 'web_compression',
        'web_platform', 'web_timing', 'web_canvas', 'web_tree', 'web_groups', 'web_resources', 'web_resource_saver', 'web_settings',
        'animation_edit', 'web_tweens', 'web_values', 'spatial_math_values', 'web_nodes',
        'web_locale', 'web_ui_layout', 'physics_queries', 'physics3d', 'physics_grid', 'tile_features',
        'astar', 'astar3d', 'navigation_agent', 'rigid2d', 'path_curves', 'geometry2d', 'platforms2d')
CHROME = ('web_ui', 'web_ui_menus', 'web_audio', 'web_audio_effects', 'web_image', 'web_rich_text',
          'web_control', 'web_item_list', 'web_text_edit', 'web_button_group', 'web_stylebox', 'web_label', 'web_label_settings', 'web_theme')
MINI = ('particle_effects', 'canvas_lights', 'rendering3d', 'spatial_animation', 'spatial_skin',
        'spatial_particles', 'spatial_sky', 'spatial_grid', 'spatial_csg', 'spatial_path')
EXTRA = {'web_input': ('--browser',), 'web_touch': ('--browser', '--mini'),
         'web_audio_streams': ('--chrome', '--mini'), 'spatial_audio': ('--chrome', '--mini'),
         'web_custom_draw': ('--chrome', '--mini', '--native-window')}


def commands(full):
    yield 'inventory', (*PY, 'scripts/web_coverage.py')
    yield 'unit', ('node', 'tests/unit.mjs')
    for name in (*CORE, *CHROME, *MINI, *EXTRA):
        args = EXTRA.get(name, ()) if full else ()
        if full and name=='web_settings':
            args = ('--all',)
        if full and name in CHROME:
            args = ('--chrome',)
        if full and name in MINI:
            args = ('--mini', '--native-window') if name in ('canvas_lights', 'particle_effects', 'spatial_grid', 'spatial_csg', 'spatial_path') else ('--mini',)
        yield name, (*PY, f'tests/{name}.py', *args)
    if full:
        for name in ('web_browser', 'web_multiplayer', 'web_webrtc'):
            yield name, (*PY, f'tests/{name}.py')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--full', action='store_true')
    parser.add_argument('--only', action='append', choices=dict(commands(True)), help='repeat to select multiple tests')
    parser.add_argument('--out', type=Path, default=ROOT / '.work/web-suite')
    args = parser.parse_args()
    if not args.full:
        for name in args.only or ():
            if name not in dict(commands(False)):
                parser.error(f'{name} requires --full')
    args.out.mkdir(parents=True, exist_ok=True)
    cases = []
    summary = dict(full=args.full, tests=cases)
    for name, command in commands(args.full):
        if args.only and name not in args.only:
            continue
        path = args.out / (name + '.log')
        print('+', *command, flush=True)
        start = time.monotonic()
        with path.open('wb') as output:
            code = subprocess.run(command, cwd=ROOT, stdout=output, stderr=subprocess.STDOUT).returncode
        seconds = round(time.monotonic() - start, 2)
        lines = path.read_text(encoding='utf8', errors='replace').splitlines()
        status = 'fail' if code else 'pass'
        skips = [line for line in lines if line.startswith('SKIP ')]
        cases.append(dict(name=name, status=status, seconds=seconds, log=path.name, skips=skips))
        summary['passed'] = sum(case['status'] == 'pass' for case in cases)
        summary['failed'] = len(cases) - summary['passed']
        print(*([*lines[-25:], f'Log {path}'] if code else skips), sep='\n')
        print(f'{status.upper()} {name} ({seconds}s)', flush=True)
        (args.out / 'summary.json').write_text(json.dumps(summary, indent=2, ensure_ascii=False)+'\n', encoding='utf8')
    print(f"{summary['passed']}/{len(cases)} passed. Logs in {args.out}")
    return int(summary['failed'] != 0)


if __name__ == '__main__':
    raise SystemExit(main())

"""Web and mini-game regression suite. Run npm run build first.

The default set compares real Godot projects against generated game modules.
--full also uses Chrome, a local HTTP/WebSocket server and the SDK test doubles.
"""
import argparse
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
import json
from pathlib import Path
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
PY = (sys.executable, '-B', '-X', 'utf8')
CORE = ('web_recorder', 'web_guards', 'web_services', 'web_storage', 'web_directories', 'web_compression',
        'web_platform', 'web_timing', 'web_canvas', 'web_tree', 'web_camera_follow', 'web_remote_transform',
        'web_key_input', 'web_gestures', 'web_sensors', 'web_object_info', 'web_groups', 'web_preloader', 'web_resources', 'web_resource_saver', 'web_settings',
        'web_uid', 'web_scene_state', 'web_class_database', 'web_performance', 'web_domains', 'web_locale_names',
        'web_ui_containers', 'web_dialogs', 'web_playlist', 'web_texture_frames', 'joints2d', 'skeleton2d', 'tile_scenes', 'navigation_geometry',
        'animation_edit', 'web_animation_tree', 'web_tweens', 'web_values', 'spatial_math_values', 'web_nodes',
        'web_locale', 'web_translations', 'web_ui_layout', 'web_ui_link_spin', 'web_ui_tree_menu', 'web_tilemap', 'physics_queries', 'physics3d', 'physics_grid', 'tile_features',
        'astar', 'astar3d', 'navigation_agent', 'navigation_dynamic', 'navigation_link', 'spatial_navigation', 'spatial_navigation_agent', 'rigid2d', 'path_curves', 'geometry2d', 'platforms2d')
CHROME = ('web_midi', 'web_ui', 'web_color_picker', 'web_ui_menus', 'web_audio', 'web_audio_effects', 'web_bus_effects', 'web_image', 'web_rich_text',
          'web_control', 'web_item_list', 'web_text_edit', 'web_button_group', 'web_stylebox', 'web_stylebox_extra', 'web_label', 'web_label_settings', 'web_theme')
MINI = ('particle_effects', 'canvas_lights', 'rendering3d', 'spatial_animation', 'spatial_skin',
        'spatial_particles', 'spatial_sky', 'spatial_grid', 'spatial_csg', 'spatial_csg_runtime', 'spatial_sprites', 'spatial_path')
EXTRA = {'web_input': ('--browser',), 'web_touch': ('--browser', '--mini'),
         'web_audio_streams': ('--chrome', '--mini'), 'spatial_audio': ('--chrome', '--mini'),
         'web_canvas_items': ('--chrome', '--mini', '--native-window'),
         'spatial_visibility': ('--native-window',),
         'web_visibility': ('--chrome', '--native-window'), 'web_parallax': ('--chrome', '--native-window'),
         'web_mesh2d': ('--chrome', '--native-window'),
         'web_legacy_parallax': ('--chrome', '--native-window'),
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
            args = ('--mini', '--native-window') if name in ('canvas_lights', 'particle_effects', 'spatial_grid', 'spatial_csg', 'spatial_sprites', 'spatial_path') else ('--mini',)
        yield name, (*PY, f'tests/{name}.py', *args)
    if full:
        for name in ('web_browser', 'web_multiplayer', 'web_rpc', 'web_spawner', 'web_webrtc'):
            yield name, (*PY, f'tests/{name}.py')


def run_case(out, name, command, suffix=''):
    path = out / (name + suffix + '.log')
    start = time.monotonic()
    with path.open('wb') as output:
        try:
            code = subprocess.run(command, cwd=ROOT, stdout=output, stderr=subprocess.STDOUT).returncode
        except OSError as error:
            output.write((str(error)+'\n').encode('utf8'))
            code = 1
    seconds = round(time.monotonic() - start, 2)
    lines = path.read_text(encoding='utf8', errors='replace').splitlines()
    skips = [line for line in lines if line.startswith('SKIP ')]
    case = dict(name=name, status='fail' if code else 'pass', seconds=seconds, log=path.name, skips=skips)
    return case, [*lines[-25:], f'Log {path}'] if code else skips


def execute(selected, jobs, out, suffix=''):
    """Each case gets a separate process. Only one may use the native window at a time."""
    pending = list(selected.items())
    if jobs > 1:
        # These form a single serial queue. Start it alongside the headless
        # cases, otherwise all remaining workers sit idle at the end.
        pending.sort(key=lambda case: '--native-window' not in case[1])
    running = {}
    with ThreadPoolExecutor(max_workers=jobs) as pool:
        while pending or running:
            while len(running) < jobs:
                for index, (name, command) in enumerate(pending):
                    window = '--native-window' in command
                    if window and any(running.values()):
                        continue
                    pending.pop(index)
                    print('+', *command, flush=True)
                    running[pool.submit(run_case, out, name, command, suffix)] = window
                    break
                else:
                    break
            done, _ = wait(running, return_when=FIRST_COMPLETED)
            for future in done:
                del running[future]
                yield future.result()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--full', action='store_true')
    parser.add_argument('--only', action='append', choices=dict(commands(True)), help='repeat to select multiple tests')
    parser.add_argument('--out', type=Path, default=ROOT / '.work/web-suite')
    parser.add_argument('--jobs', type=int, default=1, choices=range(1, 9),
                        help='maximum concurrent tests, default 1')
    parser.add_argument('--retry-failed', action='store_true',
                        help='retry just the failures in the completed report for this selection')
    args = parser.parse_args()
    if not args.full:
        for name in args.only or ():
            if name not in dict(commands(False)):
                parser.error(f'{name} requires --full')
    args.out.mkdir(parents=True, exist_ok=True)
    selected = {name: cmd for name, cmd in commands(args.full) if not args.only or name in args.only}
    results = {}
    start = time.monotonic()
    summary = dict(full=args.full, jobs=args.jobs, total=len(selected))
    suffix = ''
    previous_seconds = 0
    if args.retry_failed:
        # Reports are evidence only. Never load a command or a filename from them.
        report_file = args.out / 'summary.json'
        try:
            prior = json.loads(report_file.read_text(encoding='utf8'))
            rows = prior['tests']
            if (prior['full'] is not args.full or not prior['complete'] or
                    [row['name'] for row in rows] != list(selected) or
                    any(row['status'] not in ('pass', 'fail') for row in rows)):
                raise ValueError('use the same --full and --only selection as the completed run')
            previous_seconds = float(prior['seconds'])
        except (OSError, ValueError, KeyError, TypeError) as error:
            parser.error(f'Cannot retry tests in {args.out}: {error}')
        results = {row['name']: row for row in rows if row['status']=='pass'}
        if len(results)==len(selected):
            print('All selected tests have passed. No failures to retry.')
            return 0
        attempt = 1
        while (args.out / f'summary.before-retry-{attempt}.json').exists():
            attempt += 1
        suffix = f'.retry-{attempt}'
        backup = args.out / f'summary.before-retry-{attempt}.json'
        backup.write_bytes(report_file.read_bytes())
        summary.update(previous=backup.name, retried=[name for name in selected if name not in results])
        print(f'Reusing {len(results)} passes. Previous results in {backup}', flush=True)

    def report():
        tests = [results[name] for name in selected if name in results]
        passed = sum(case['status'] == 'pass' for case in tests)
        summary.update(tests=tests, passed=passed, failed=len(tests)-passed, complete=len(tests)==len(selected),
                       seconds=round(previous_seconds+time.monotonic()-start, 2))
        path = args.out / 'summary.tmp'
        path.write_text(json.dumps(summary, indent=2, ensure_ascii=False)+'\n', encoding='utf8')
        path.replace(args.out / 'summary.json')

    report()
    pending = {name: cmd for name, cmd in selected.items() if name not in results}
    for case, messages in execute(pending, args.jobs, args.out, suffix):
        results[case['name']] = case
        report()
        if messages:
            print(*messages, sep='\n')
        print(f"{case['status'].upper()} {case['name']} ({case['seconds']}s)", flush=True)
    print(f"{summary['passed']}/{len(results)} passed in {summary['seconds']}s. Logs in {args.out}")
    return int(summary['failed'] != 0)


if __name__ == '__main__':
    raise SystemExit(main())

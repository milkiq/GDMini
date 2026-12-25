"""Compare timer, coroutine, tween and scene lifecycle observations to stock Godot."""
import argparse
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'build'))
import source
from source import HOME, STOCK, PIN, Unsupported, invoke, stage, read, save, sha
from link import link
from cli import build_payload

TESTS = HOME / 'tests'
FIXTURE = TESTS / 'p6_space_time'


def check(ok, *details):
    if not ok:
        raise AssertionError(details)


def export(out):
    old = source.CACHE
    try:
        source.CACHE = out
        raw, events, problems = source.extract(FIXTURE)
    finally:
        source.CACHE = old
    check(not problems, problems)
    ir, files, problems = link(FIXTURE, raw, events)
    check(not problems, problems)
    features = {f['id'] for f in ir['features']}
    check({'async', 'project', 'scene_timers', 'tween', 'tween_method'} <= features, features)
    methods = {k.split('@')[0] for k in ir['bindings']}
    check({'SceneTree.create_timer', 'Tween.tween_method', 'SceneTree.change_scene_to_node',
           'SceneTreeTimer.set_time_left', 'MethodTweener.set_delay', 'MethodTweener.set_trans',
           'MethodTweener.set_ease', 'Tween.set_pause_mode', 'Tween.set_trans',
           'Tween.interpolate_value', 'Rect2.grow_individual'} <= methods, methods)
    for feature in ('scene_timers', 'tween_method'):
        try:
            _, _, problems = link(FIXTURE, raw, events, (feature,))
        except Unsupported as ex:
            problems = [ex.issue]
        check(any(p['code'] == 'MODULE_DISABLED' for p in problems), feature, problems)
    releases = {}
    for target in ('module', 'browser', 'douyin'):
        folder = out / target
        folder.mkdir()
        build_payload(folder, target, ir, files)
        generated = (folder / 'report/generated.mjs').read_bytes()
        check(b'oracle' not in generated and b'p6_space' not in generated, target)
        releases[target] = sha(generated)
    check(len(set(releases.values())) == 1, 'host-specific scripts')
    return {'features': sorted(features), 'generated': releases}


def replay(work, out, fps):
    result = work / 'src/.godot/observation.json'
    if result.exists():
        result.unlink()
    invoke(STOCK, work / 'src', work / 'user',
           ['--script', 'res://oracle.gd', '--fixed-fps', str(fps), '--quit-after', '20'])
    native, js, input_file = (out / f'{prefix}-{fps}.json' for prefix in ('native', 'js', 'cadence'))
    shutil.copyfile(result, native)
    expected = read(native)
    save(input_file, [[r['steps'], r['delta']] for r in expected])
    subprocess.run(['node', TESTS / 'p6_space_time_replay.mjs', out / 'module/payload/game.mjs', input_file, js],
                   cwd=HOME, check=True, timeout=45)
    actual = read(js)
    static_file = work / 'src/.godot/static.json'
    shutil.copyfile(static_file, Path(str(native)+'.static'))
    gold, got = read(static_file), read(Path(str(js)+'.static'))
    check(len(gold) == len(got) == 310, fps, 'interpolation and bounds')
    static_error = 0
    for i, (a,b) in enumerate(zip(gold,got)):
        check(abs(a-b) < 2e-6, 'static interpolation / bounds', i, a, b)
        static_error = max(static_error, abs(a-b))
    check(read(work/'src/.godot/lamps.json') == read(Path(str(js)+'.lamps')) ==
          [False]*3+[True]*9+[False]*4, 'bool tweens must yield true at either midpoint')
    curve_file = work / 'src/.godot/curves.json'
    shutil.copyfile(curve_file, Path(str(native)+'.curves'))
    gold, got = read(curve_file), read(Path(str(js)+'.curves'))
    check(len(gold) == len(got) == 48, fps, 'transition coverage')
    largest = 0
    for i, (a,b) in enumerate(zip(gold,got)):
        check(len(a) == len(b) == 16, i)
        for j,(x,y) in enumerate(zip(a,b)):
            check(abs(x-y) < 2e-6, 'transition/ease/sample', i//4, i%4, j+1, x,y)
            largest = max(largest,abs(x-y))
    check(len(expected) == len(actual) == 14, fps, 'incomplete evidence')
    for a, b in zip(expected, actual):
        check(a == b, fps, a, b)
    events = [item for row in expected for item in row['events']]
    check(events[:4] == [['idle'], ['awaited'], ['same-pass-tween'], ['deferred']], fps, events)
    check(['sampled', 2.5, 8, 16, .5, .5, .5, .5] in events and ['current', 'Fresh', False] in events, fps)
    check(['late'] not in events and not any('late' in item for item in events), fps, events)
    check(expected[2]['paused'] and expected[2]['process'] == [False, False, True, True, False, False], fps)
    check(not expected[7]['branch'] and not expected[7]['leaf'] and not expected[-1]['current'], fps)
    return {'slices': len(expected), 'events': len(events), 'curveSamples':768, 'maxCurveError':largest,
            'staticSamples':310, 'maxStaticError':static_error,
            'native': sha(native.read_bytes()), 'js': sha(js.read_bytes())}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out', type=Path)
    out = parser.parse_args().out.resolve()
    check(not out.is_relative_to(FIXTURE), out)
    out.mkdir(parents=True)
    report = {'godot': PIN['editor_version'], 'export': export(out), 'presentations': {}}
    with tempfile.TemporaryDirectory(dir=out, prefix='time-') as temp:
        work = Path(temp)
        stage(FIXTURE, work / 'src')
        shutil.copyfile(TESTS / 'p6_space_time_oracle.gd', work / 'src/oracle.gd')
        invoke(STOCK, work / 'src', work / 'import', ['--editor', '--import'])
        for fps in (8, 60, 120):
            row = replay(work, out, fps)
            report['presentations'][fps] = row
            print(f"{fps} Hz: {row['slices']} exact slices and {row['events']} events", flush=True)
    report['status'] = 'passed'
    save(out / 'summary.json', report)


if __name__ == '__main__':
    main()

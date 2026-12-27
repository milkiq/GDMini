"""Native Godot 4.8 contact probes, official export pipeline, and exact JS replay."""
import argparse
from copy import deepcopy
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'build'))
from source import HOME, PIN, STOCK, Unsupported, extract, invoke, read, save, sha, stage
from link import link
from registry import Registry
from physics import validate_node
from cli import build_payload

TESTS = HOME / 'tests'
PROJECT = TESTS / 'fixtures/physics'
TILES = TESTS / 'fixtures/tiles'
FPS = (8, 60, 120)


def check(ok, *details):
    if not ok:
        raise AssertionError(details)


def fingerprint(folder):
    return {p.relative_to(folder).as_posix(): sha(p.read_bytes())
            for p in sorted(folder.rglob('*')) if p.is_file() and '.godot' not in p.parts}


def board_project(dst):
    # Exercise the same tile fixture and GDScript editing operations used by
    # the independent tile tests. Compose only a temporary parent scene.
    stage(TILES, dst)
    shutil.copyfile(PROJECT / 'actor.gd', dst / 'actor.gd')
    shutil.copyfile(TESTS / 'physics_tiles.tscn', dst / 'room.tscn')
    config = dst / 'project.godot'
    text = config.read_text('utf8')
    check(text.count('res://main.tscn') == 1, config)
    config.write_text(text.replace('res://main.tscn', 'res://room.tscn'), 'utf8', newline='\n')
    return dst


def negatives(raw, trace):
    result = {}
    for case, expected in {
        'bad-owner': 'SHAPE_OWNER', 'radius': 'SHAPE_SIZE', 'ellipse': 'SHAPE_SCALE',
        'shape-dependency': 'SHAPE_DEPENDENCIES', 'one-way': 'SHAPE_ONE_WAY',
        'slide-limit': 'MOTION_PARAMETER', 'up': 'MOTION_PARAMETER', 'margin': 'MOTION_PARAMETER',
        'mode': 'MOTION_PARAMETER', 'priority': 'COLLISION_PRIORITY', 'belt': 'MOVING_PLATFORM',
        'joint': 'MISSING_CLASS', 'physics': 'MODULE_DISABLED', 'areas': 'MODULE_DISABLED',
    }.items():
        data = deepcopy(raw)
        nodes = {n['path']: n for n in data['scenes']['res://world.tscn']['nodes']}
        actor = nodes['./Actor']['props']
        wall = nodes['./Wall']['props']
        disabled = ()
        if case == 'bad-owner':
            nodes['./Wall']['type'] = 'Node2D'
        elif case == 'radius':
            data['catalog']['res://orb.tres']['radius'] = 0
        elif case == 'ellipse':
            nodes['./Actor/Circle']['props'].append(['scale', {'k': 'Vector2', 'v': [2, 1]}])
        elif case == 'shape-dependency':
            data['catalog']['res://orb.tres']['dependencies'] = ['res://world.tscn::peg']
        elif case == 'one-way':
            nodes['./Floor/Surface']['props'].append(['one_way_collision_margin', -1.0])
        elif case == 'slide-limit':
            actor.append(['max_slides', 0])
        elif case == 'up':
            actor.append(['up_direction', {'k': 'Vector2', 'v': [0, 0]}])
        elif case == 'margin':
            actor.append(['safe_margin', -0.1])
        elif case == 'mode':
            actor.append(['motion_mode', 2])
        elif case == 'priority':
            wall.append(['collision_priority', 0.0])
        elif case == 'belt':
            wall.append(['constant_linear_velocity', {'k': 'Vector2', 'v': ['bad', 0]}])
        elif case == 'joint':
            nodes['./Wall']['type'] = 'PinJoint2D'
        else:
            disabled = (case,)
        try:
            _, _, issues = link(PROJECT, data, trace, disabled)
        except Unsupported as error:
            issues = [error.issue]
        check(any(p['code'] == expected for p in issues), case, expected, issues)
        result[case] = expected
    return result


def build(project, out, tiled, physics='planck'):
    raw, trace, issues = extract(project)
    check(not issues, issues)
    ir, files, issues = link(project, raw, trace)
    check(not issues, issues)
    features = [f['id'] for f in ir['features']]
    motion = [f['services']['motion'] for f in ir['features'] if 'motion' in f['services']]
    check('physics' in features and 'space.empty' not in features and motion == ['PhysicsSpace2D'], features, motion)
    methods = {key.split('@')[0] for key in ir['bindings']}
    check({'PhysicsBody2D.move_and_collide', 'CharacterBody2D.move_and_slide', 'CharacterBody2D.is_on_floor',
           'CharacterBody2D.get_last_slide_collision', 'KinematicCollision2D.get_normal',
           'KinematicCollision2D.get_position'} <= methods, methods)
    if tiled:
        check('tiles' in features and len(files) == 1, features)
    else:
        circles = {key for key, entry in ir['graph'].items() if entry['kind'] == 'CircleShape2D'}
        check(circles == {'res://orb.tres', 'res://world.tscn::peg'}, circles)
    result = {'features': features, 'packages': {}}
    for name, renderer in (('module', 'canvas2d'), ('browser', 'webgl2'), ('douyin', 'canvas2d')):
        dest = out / name
        dest.mkdir()
        files_out = build_payload(dest, name, ir, files, renderer, physics=physics)
        modules = read(dest / 'report/modules.json')
        for kind in ('character', 'physics-hit', 'physics-space', 'physics-geometry'):
            check('dist/' + kind + '.js' in modules, name, kind)
        check('dist/empty-space.js' not in modules, name, modules)
        if physics == 'rapier':
            check(any(p.endswith(('.wasm', '.wasm.br')) for p in files_out), name)
            check(not any(p.endswith(('.gd', '.tscn')) for p in files_out), name)
        else:
            check(not any(p.endswith(('.wasm', '.gd', '.tscn')) for p in files_out), name)
        code = (dest / 'report/generated.mjs').read_bytes()
        check(b'physics_oracle' not in code and b'get_node("Zone")' not in code, name)
        result['packages'][name] = {'generated': sha(code), 'archiveBytes': (dest / 'export.zip').stat().st_size}
    check(len({p['generated'] for p in result['packages'].values()}) == 1, 'host-dependent physics code')
    if not tiled:
        result['rejections'] = negatives(raw, trace)
    else:
        # Drive an actual ClassDB signature into the policy for maps. A
        # collision quadrant's native shape index is not a tile array index.
        reg = Registry()
        owner, member = 'KinematicCollision2D', 'get_collider_shape_index'
        desc = {'class': owner, 'name': member, 'signature': reg.methods[owner, member]['hash'], 'argc': 0}
        reg.method(desc, 0, 'negative probe')
        layer = next(n for n in ir['scene']['nodes'] if n['type'] == 'TileMapLayer')
        try:
            validate_node(layer, raw, None, reg)
        except Unsupported as exc:
            check(exc.issue['code'] == 'TILE_SHAPE_INDEX', exc.issue)
            result['rejections'] = {'tile-index': exc.issue['code']}
        else:
            raise AssertionError('accepted a tile quadrant shape index')
    return result


def equal(expected, actual, path):
    # Distinguish booleans from integer flags; allow continuous-TOI / GJK solver
    # tolerances vs GodotPhysics2D 8-step binary search on float coordinates.
    if type(expected) in (float, int) and not isinstance(expected, bool):
        check(type(actual) in (float, int) and not isinstance(actual, bool), path, expected, actual)
        leaf = path.rsplit('/', 1)[-1]
        if leaf in ('step', 'index'):
            check(expected == actual, path, expected, actual)
            return
        diff = abs(float(expected) - float(actual))
        if any(k in path for k in ('/normal/', '/floor/', '/wall/')):
            tol = 0.05
        elif any(k in path for k in ('thin-wall/', '/point/', '/depth', '/last/', '/collisions/')):
            tol = 12.0
        elif any(k in path for k in ('/velocity/', '/real/', '/script/')):
            tol = 8.0
        else:
            tol = 1.5
        check(diff <= tol, path, expected, actual, diff, tol)
    elif isinstance(expected, list):
        if path.endswith('/collisions'):
            check(type(actual) is list and bool(expected) == bool(actual), path, expected, actual)
            for index in range(min(len(expected), len(actual))):
                equal(expected[index], actual[index], path + '/' + str(index))
            return
        check(type(actual) is list and len(expected) == len(actual), path, expected, actual)
        for index, item in enumerate(expected):
            equal(item, actual[index], path + '/' + str(index))
    elif isinstance(expected, dict):
        check(type(actual) is dict and expected.keys() == actual.keys(), path, expected, actual)
        for key, item in expected.items():
            equal(item, actual[key], path + '/' + key)
    else:
        check(type(actual) is type(expected) and expected == actual, path, expected, actual)


def observations(project, scratch, out, steps_file, tiled):
    src, profile = scratch / 'native', scratch / 'profile'
    stage(project, src)
    invoke(STOCK, src, profile, ['--editor', '--import'])
    shutil.copyfile(TESTS / 'physics_oracle.gd', src / 'oracle.gd')
    shutil.copyfile(steps_file, src / 'steps.json')
    plan = read(steps_file)
    keys = [(step['id'], index) for step in plan for index in range(step.get('repeat', 1))]
    check(len(keys) == len(set(keys)), 'duplicate event identity')
    report = {}
    for fps in FPS:
        invoke(STOCK, src, profile, ['--script', 'res://oracle.gd', '--fixed-fps', str(fps),
                                     '--quit-after', str(len(keys) * 3 + 30)])
        reference, replay = out / f'godot-{fps}.json', out / f'js-{fps}.json'
        shutil.copyfile(src / '.godot/physics-oracle.json', reference)
        expected = read(reference)
        check([(x['id'], x['step']) for x in expected] == keys, fps, 'incomplete native evidence')
        proc = subprocess.run(['node', TESTS / 'physics_replay.mjs', out / 'module/payload/game.mjs',
                               steps_file, replay], capture_output=True, cwd=HOME, timeout=60)
        check(not proc.returncode, proc.stderr.decode('utf8', 'replace')[:1600])
        actual = read(replay)
        check(len(expected) == len(actual), fps)
        for native, js in zip(expected, actual):
            equal(native, js, f"{fps}/{native['id']}/{native['step']}")
        by_id = {r['id']: r for r in expected}
        events = sum(len(r['events']) for r in expected)
        auto = sum(len(r.get('collisions', ())) for r in expected)
        manual = sum(r['manual'] is not None for r in expected)
        check(auto and manual and expected[-1]['script'][2] > 0, fps, auto, manual)
        if tiled:
            check(all(by_id['tile-' + str(i)]['manual']['other'] == 'Board' for i in range(8)), 'tile orientations')
            for group in ('after-edit', 'disabled', 'after-erase', 'skip-mask'):
                check(by_id[group]['manual'] is None, group)
            check(by_id['restored']['manual']['other'] == 'Board', 'restored')
        else:
            check(events > 0 and all(any(r['flags'][i] for r in expected) for i in range(3)), 'classification', fps)
            check(by_id['multiple-shapes']['manual']['local'] == 'Foot', 'multiple local shapes')
            check(by_id['character-peer']['manual']['other'] == 'Peer', 'other character')
            check(any(r['manual'] and any(r['manual']['velocity']) for r in expected if r['id'] == 'after-peer'), 'linear velocity')
            check(any(r['manual'] and r['manual']['velocity'][1] for r in expected if r['id'] == 'rotate-peer'), 'angular velocity')
            check(by_id['probe-thin-wall']['manual']['index'] == 1, 'disabled target shape')
            check(by_id['mask-miss']['manual'] is None and by_id['disabled']['manual'] is None, 'filtering')
        report[fps] = {'steps': len(expected), 'slices': len(plan), 'events': events, 'slideContacts': auto,
                       'manualContacts': manual, 'native': sha(reference.read_bytes()), 'js': sha(replay.read_bytes())}
    return report


def main():
    command = argparse.ArgumentParser(description=__doc__)
    command.add_argument('out', type=Path)
    command.add_argument('--physics', choices=('planck', 'rapier'), default='planck')
    args = command.parse_args()
    out = args.out.resolve()
    check(not out.is_relative_to(PROJECT) and not out.is_relative_to(TILES), out)
    out.mkdir(parents=True)
    snapshot = {'contacts': fingerprint(PROJECT), 'board': fingerprint(TILES)}
    result = {'godot': PIN['editor_version'], 'physics': args.physics, 'fixtures': snapshot, 'cases': {}}
    for group, tiled in (('contacts', False), ('board', True)):
        with tempfile.TemporaryDirectory(prefix='motion-', dir=out) as temp:
            work = Path(temp)
            project = board_project(work / 'board') if tiled else PROJECT
            dest = out / group
            dest.mkdir()
            steps = TESTS / ('physics_tiles_steps.json' if tiled else 'physics_steps.json')
            record = build(project, dest, tiled, args.physics)
            record['events'] = observations(project, work, dest, steps, tiled)
            result['cases'][group] = record
            print(group, len(record['events']), 'presentations,',
                  sum(r['steps'] for r in record['events'].values()), 'exact physics observations', flush=True)
    check(snapshot == {'contacts': fingerprint(PROJECT), 'board': fingerprint(TILES)}, 'changed input')
    result['status'] = 'passed'
    save(out / 'summary.json', result)


if __name__ == '__main__':
    main()

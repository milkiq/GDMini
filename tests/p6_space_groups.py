"""Compare ownership, unique names, reparenting and ordered groups on nested scenes."""
import argparse
from copy import deepcopy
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
FIXTURE = TESTS / 'p6_space_groups'


def check(ok, *details):
    if not ok:
        raise AssertionError(details)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out', type=Path)
    out = parser.parse_args().out.resolve()
    check(not out.is_relative_to(FIXTURE), out)
    out.mkdir(parents=True)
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
    check('node_groups' in features and 'scene_timers' not in features, features)
    methods = {k.split('@')[0] for k in ir['bindings']}
    check({'SceneTree.get_nodes_in_group', 'Node.is_in_group', 'Node.add_to_group', 'Node.remove_from_group',
           'Node.move_child', 'Node.reparent', 'SceneTree.get_first_node_in_group'} <= methods, methods)
    for case in ('MODULE_DISABLED', 'UNRESOLVED_PATH'):
        data = deepcopy(raw)
        disabled = ('node_groups',) if case == 'MODULE_DISABLED' else ()
        if not disabled:
            pin = next(n for n in data['scenes']['res://branch.tscn']['nodes'] if n['name'] == 'Pin')
            pin['unique_name_in_owner'] = False
        try:
            _, _, issues = link(FIXTURE, data, events, disabled)
        except Unsupported as ex:
            issues = [ex.issue]
        check(any(p['code'] == case for p in issues), case, issues)
    hashes = set()
    for target in ('module', 'browser', 'douyin'):
        folder = out / target
        folder.mkdir()
        build_payload(folder, target, ir, files)
        hashes.add(sha((folder / 'report/generated.mjs').read_bytes()))
    check(len(hashes) == 1, 'host-specific scripts')
    native, js = out / 'native.json', out / 'js.json'
    with tempfile.TemporaryDirectory(dir=out, prefix='groups-') as temp:
        work = Path(temp)
        stage(FIXTURE, work / 'src')
        shutil.copyfile(TESTS / 'p6_space_groups_oracle.gd', work / 'src/oracle.gd')
        invoke(STOCK, work / 'src', work / 'import', ['--editor', '--import'])
        invoke(STOCK, work / 'src', work / 'user', ['--script', 'res://oracle.gd', '--quit-after', '10'])
        shutil.copyfile(work / 'src/.godot/groups.json', native)
    subprocess.run(['node', TESTS / 'p6_space_groups_replay.mjs', out / 'module/payload/game.mjs', js],
                   cwd=HOME, check=True, timeout=45)
    expected, actual = read(native), read(js)
    check(len(expected) == len(actual) == 10, 'incomplete evidence')
    for a, b in zip(expected, actual):
        check(a == b, a['id'], a, b)
    check(expected[0]['count'] == 5 and expected[1]['first'] == '/root/World/B', expected[1])
    check(expected[3]['position'] == expected[0]['position'] and expected[3]['local'] != expected[0]['local'],
          'failed to preserve global transform')
    report = {'status': 'passed', 'godot': PIN['editor_version'], 'features': sorted(features),
              'slices': len(expected), 'generated': hashes.pop(), 'native': sha(native.read_bytes()),
              'js': sha(js.read_bytes())}
    save(out / 'summary.json', report)
    print('10 exact ownership and group slices', flush=True)


if __name__ == '__main__':
    main()

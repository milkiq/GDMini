"""Compile a real AStarGrid2D.new() project, then compare routes with Godot 4.8."""
import argparse
from copy import deepcopy
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'build'))
from source import HOME, PIN, STOCK, Unsupported, extract, invoke, read, save, sha, stage
from link import link
from cli import build_payload
from pathfinding_cases import cases

TESTS = HOME / 'tests'
PROJECT = TESTS / 'fixtures/pathfinding'


def require(ok, *reason):
    if not ok:
        raise AssertionError(reason)


def reject(raw, trace):
    checks = {
        'not-allowlisted': 'NATIVE_CONSTRUCTOR',
        'wrong-result': 'NATIVE_CONSTRUCTOR',
        'with-argument': 'NATIVE_CONSTRUCTOR',
        'missing-identity': 'NATIVE_CONSTRUCTOR',
        'float-index': 'ARRAY_INDEX',
        'wrong-element': 'ARRAY_INDEX',
        'method-signature': 'SIGNATURE',
        'graph-filter': 'MISSING_PROPERTY',
        'pathfinding': 'MODULE_DISABLED',
        'variants': 'MODULE_DISABLED',
    }
    for case, code in checks.items():
        calls = deepcopy(trace)
        funcs = {row['events'][0]['function_name']: row['events'] for row in calls}
        init, ready = funcs['@implicit_new'], funcs['_ready']
        constructor = next(e for e in init if e['op'] == 'write_call' and e['function_name'] == 'new')
        identity = next(e['constant'] for e in init if e.get('constant', {}).get('native_type') == 'AStarGrid2D')
        access = next(e for e in ready if e['op'] == 'write_get')
        disabled = ()
        if case == 'not-allowlisted':
            # A top-level native Window must be created by the host.
            identity['native_type'] = constructor['target']['t'] = 'Window'
        elif case == 'wrong-result':
            constructor['target']['t'] = 'Node2D'
        elif case == 'with-argument':
            constructor['arguments'].append(deepcopy(constructor['base']))
        elif case == 'missing-identity':
            del identity['native_type']
        elif case == 'float-index':
            slot = next(e for e in ready if e['op'] == 'add_or_get_constant' and e['constant']['t'] == 'float')
            access['index'] = {'m': 'const', 'i': slot['out'], 't': 'float'}
        elif case == 'wrong-element':
            access['target']['t'] = 'Vector2'
        elif case == 'method-signature':
            method = next(e['method'] for e in ready if isinstance(e.get('method'), dict)
                          and e['method']['name'] == 'get_id_path')
            method['signature'] += 1
        elif case == 'graph-filter':
            # The former jumping_enabled negative is a positive route suite
            # now. Neighbor filtering belongs to AStar2D, not AStarGrid2D.
            prop = next(e for e in ready if e['op'] == 'write_set_named' and e['name'] == 'diagonal_mode')
            prop['name'] = 'neighbor_filter_enabled'
        else:
            disabled = (case,)
        try:
            _, _, issues = link(PROJECT, deepcopy(raw), calls, disabled)
        except Unsupported as exc:
            issues = [exc.issue]
        require(any(issue['code'] == code for issue in issues), case, code, issues)
    return checks


def packages(out, raw, trace):
    ir, files, issues = link(PROJECT, raw, trace)
    require(not issues, issues)
    active = {f['id'] for f in ir['features']}
    require({'pathfinding', 'variants'} <= active and 'physics' not in active, active)
    result = {}
    for target, renderer in (('module', 'canvas2d'), ('browser', 'webgl2'), ('douyin', 'canvas2d')):
        dest = out / target
        dest.mkdir()
        members = build_payload(dest, target, ir, files, renderer)
        modules = read(dest / 'report/modules.json')
        source = (dest / 'report/generated.mjs').read_text('utf8')
        require(source.count('new AStarGrid2D()') == 2 and 'arrayAt(' in source, 'typed constructor and array read')
        require(modules.get('dist/astar-grid.js', 0) > 0, target, 'missing route library')
        require(not any(k.startswith(('dist/physics-', 'dist/tiles', 'dist/empty-space')) for k in modules),
                target, 'unused providers')
        require(not any(p.endswith(('.wasm', '.tscn', '.gd')) for p in members), target)
        result[target] = {'generated': sha(source.encode()), 'archiveBytes': (dest / 'export.zip').stat().st_size,
                          'pathfindingJSBytes': modules['dist/astar-grid.js']}
    require(len({x['generated'] for x in result.values()}) == 1, 'host-dependent script')
    return result


def oracle(out, queries):
    with tempfile.TemporaryDirectory(prefix='routes-', dir=out) as tmp:
        src, profile = Path(tmp) / 'project', Path(tmp) / 'profile'
        stage(PROJECT, src)
        invoke(STOCK, src, profile, ['--editor', '--import'])
        shutil.copyfile(TESTS / 'pathfinding_oracle.gd', src / 'oracle.gd')
        shutil.copyfile(queries, src / 'queries.json')
        invoke(STOCK, src, profile, ['--script', 'res://oracle.gd', '--fixed-fps', '60', '--quit-after', '5'])
        shutil.copyfile(src / '.godot/routes.json', out / 'godot.json')


def verify(expected, actual, specs):
    require(expected['fixture'] == actual['fixture'] == [8, [-5.5, -2], [-1, 0], True, False, True, 1.5, False],
            'GDScript project', expected['fixture'], actual['fixture'])
    require(len(expected['cases']) == len(actual['cases']) == len(specs), 'incomplete case set')
    routes, points, empty, partial = 0, 0, 0, 0
    for spec, ref, js in zip(specs, expected['cases'], actual['cases']):
        label = spec['name']
        require(ref['name'] == js['name'] == label, label)
        require(ref['dirty'] == js['dirty'] == [True, False], label, 'dirty')
        require(ref['cells'] == js['cells'] and len(js['cells']) == len(spec['probes']), label, 'cells')
        require(len(ref['paths']) == len(js['paths']) == len(spec['queries']), label, 'path count')
        for i, (query, left, right) in enumerate(zip(spec['queries'], ref['paths'], js['paths'])):
            require(left == right, label, i, query, left, right)
            ids, positions = left
            require(len(ids) == len(positions), label, i, 'coordinate conversion')
            routes += 1
            points += len(ids)
            empty += int(not ids)
            partial += int(bool(ids) and ids[-1] != query[2:4])
    require(empty and partial and points > routes, 'probe set lost route diversity')
    return {'fields': len(specs), 'queries': routes, 'points': points, 'unreachable': empty,
            'partial': partial, 'differentRoutes': 0}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out', type=Path)
    out = parser.parse_args().out.resolve()
    require(not out.is_relative_to(PROJECT), out)
    out.mkdir(parents=True)
    raw, trace, issues = extract(PROJECT)
    require(not issues, issues)
    report = {'godot': PIN['editor_version'], 'protocol': PIN['protocol'], 'packages': packages(out, raw, trace),
              'rejections': reject(raw, trace)}
    specs = cases()
    queries = out / 'queries.json'
    save(queries, specs)
    oracle(out, queries)
    js = out / 'js.json'
    proc = subprocess.run(['node', TESTS / 'pathfinding_replay.mjs', out / 'module/payload/game.mjs', queries, js],
                          cwd=HOME, capture_output=True, timeout=60)
    require(not proc.returncode, proc.stderr.decode('utf8', 'replace')[:2000])
    report['routes'] = verify(read(out / 'godot.json'), read(js), specs)
    report['status'] = 'passed'
    save(out / 'summary.json', report)
    print(report['routes'], len(report['rejections']), 'negative cases')


if __name__ == '__main__':
    main()

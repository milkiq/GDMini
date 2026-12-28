"""Godot 4.8 versus generated JS navigation, polygon motion and area events."""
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
FIXTURE = TESTS / 'p6_space'
STEPS = TESTS / 'p6_space_steps.json'


def check(ok, *where):
    if not ok:
        raise AssertionError(where)


def rejected(raw, events):
    report = {}
    for label, code in {
        'wrong-owner': 'SHAPE_OWNER', 'segments': 'POLYGON_MODE', 'shape-index': 'POLYGON_PIECES',
        'bad-shape': 'POLYGON_POINTS', 'non-manifold': 'NAVIGATION_EDGE', 'invalid-face': 'NAVIGATION_FACE',
        'invalid-source': 'NAVIGATION_BAKE', 'wrong-resource': 'NAVIGATION_RESOURCE',
        'masked': 'NAVIGATION_LAYERS', 'costs': 'NAVIGATION_COST', 'dynamic-bake': 'NAVIGATION_BAKE',
        'unverified-crossing': 'POLYGON_CROSSING',
        'navigation': 'MODULE_DISABLED', 'collision_polygon': 'MODULE_DISABLED','segment_shapes':'MODULE_DISABLED',
        'shape_bounds':'MODULE_DISABLED',
        'capsule-height':'SHAPE_SIZE','capsule-scale':'SHAPE_SCALE','zero-segment':'SHAPE_SIZE',
    }.items():
        data = deepcopy(raw)
        nodes = {node['path']: node for node in data['scenes']['res://world.tscn']['nodes']}
        props = nodes['./Corridor']['props']
        shape = nodes['./Wall/Notch']['props']
        poly = dict(shape)['polygon']['v']
        mesh = data['catalog']['res://corridor.tres']['mesh']
        garden = data['catalog']['res://world.tscn::outline']
        disabled = ()
        if label == 'wrong-owner':
            nodes['./Wall']['type'] = 'Node2D'
        elif label == 'segments':
            shape.append(['build_mode', 2])
        elif label == 'shape-index':
            poly['pieces'][0][1] = 9000
        elif label == 'bad-shape':
            poly['points'][0] = poly['points'][1]
        elif label == 'non-manifold':
            mesh['faces'].extend([mesh['faces'][0]] * 2)
        elif label == 'invalid-face':
            mesh['faces'][0][0] = -1
        elif label == 'invalid-source':
            garden['bake']['sources'][0][2] = [1, 2]
        elif label == 'wrong-resource':
            props.append(['navigation_polygon', {'k': 'CircleShape2D', 'path': 'res://world.tscn::orb'}])
        elif label == 'masked':
            props.append(['navigation_layers', -1])
        elif label == 'costs':
            props.append(['travel_cost', -1])
        elif label == 'dynamic-bake':
            garden['bakeError'] = 'group-based navigation source'
        elif label == 'unverified-crossing':
            del dict(nodes['./Fragment/Crossed']['props'])['polygon']['native']
        elif label == 'capsule-height':
            data['catalog']['res://world.tscn::pill']['height'] = 2
        elif label == 'capsule-scale':
            nodes['./Actor/Capsule']['props'].append(['scale',{'k':'Vector2','v':[1,2]}])
        elif label == 'zero-segment':
            line = data['catalog']['res://world.tscn::bar']
            line['a'] = line['b']
        else:
            disabled = (label,)
        try:
            _, _, issues = link(FIXTURE, data, events, disabled)
        except Unsupported as ex:
            issues = [ex.issue]
        check(any(x['code'] == code for x in issues), label, issues)
        report[label] = code
    return report


def export(out, physics='planck'):
    # Keep temporary imports under this test's workspace. Tool paths are
    # resolved independently at source module import.
    cache = source.CACHE
    try:
        source.CACHE = out
        raw, events, problems = source.extract(FIXTURE)
    finally:
        source.CACHE = cache
    check(not problems, problems)
    ir, files, problems = link(FIXTURE, raw, events)
    check(not problems, problems)
    features = {f['id'] for f in ir['features']}
    check(any(x['code'] == 'POLYGON_CROSSING' and x['where'].endswith('/Crossed')
              for x in ir.get('warnings', [])), 'missing crossed-contour warning')
    check(any(x['code']=='NAVIGATION_RASTER_MERGE' and x['where'].endswith('::raster')
              for x in ir.get('warnings', [])), 'missing local raster merge warning')
    check({'navigation', 'collision_polygon', 'physics', 'segment_shapes','shape_bounds'} <= features and 'space.empty' not in features, features)
    methods = {key.split('@')[0] for key in ir['bindings']}
    check({'NavigationRegion2D.get_navigation_map', 'NavigationRegion2D.bake_navigation_polygon',
           'NavigationServer2D.map_get_path', 'NavigationServer2D.map_get_iteration_id',
           'NavigationServer2D.map_get_closest_point', 'RID.is_valid',
           'PackedVector2Array.size', 'PackedVector2Array.is_empty'} <= methods, methods)
    packages = {}
    for target in ('module', 'browser', 'douyin'):
        root = out / target
        root.mkdir()
        payload = build_payload(root, target, ir, files, physics=physics)
        if physics == 'rapier':
            check(any(name.endswith(('.wasm', '.wasm.br')) for name in payload), target)
            check(not any(name.endswith(('.gd', '.tscn')) for name in payload), target)
        else:
            check(not any(name.endswith(('.gd', '.tscn', '.wasm')) for name in payload), target)
        modules = read(root / 'report/modules.json')
        check(all('dist/' + name + '.js' in modules for name in
                  ('navigation', 'navigation-query', 'collision-polygon', 'physics-geometry')), target, modules)
        generated = (root / 'report/generated.mjs').read_bytes()
        check(b'oracle' not in generated and b'p6_space' not in generated, target)
        packages[target] = {'generated': sha(generated), 'archiveBytes': (root / 'export.zip').stat().st_size}
    check(len({v['generated'] for v in packages.values()}) == 1, 'host-specific game output')
    return {'features': sorted(features), 'packages': packages, 'rejections': rejected(raw, events)}


def observe(work, out, fps):
    result = work / 'src/.godot/oracle.json'
    if result.exists():
        result.unlink()
    invoke(STOCK, work / 'src', work / 'user',
           ['--script', 'res://oracle.gd', '--fixed-fps', str(fps), '--quit-after', '480'])
    native, js = out / f'native-{fps}.json', out / f'js-{fps}.json'
    shutil.copyfile(result, native)
    subprocess.run(['node', TESTS / 'p6_space_replay.mjs', out / 'module/payload/game.mjs', STEPS, js],
                   cwd=HOME, check=True, timeout=45)
    expected, actual = read(native), read(js)
    ids = [s['id'] for s in read(STEPS)]
    check([s['id'] for s in expected] == ids == [s['id'] for s in actual], 'incomplete replay', fps)
    shared = {}
    for a, b in zip(expected, actual):
        if a['id'] == 'shared-vertex':
            # The editor's broad phase legally returns either convex piece
            # at the exact shared endpoint. Keep both indices in the evidence,
            # and require identical geometry, ownership and motion fields.
            for name, row in (('native', a), ('js', b)):
                hit = row['hit']
                shared[name] = hit.pop('index')
                check(shared[name] in (1, 2) and hit['shape'] == 'Notch', row)
                check(max(abs(u - v) for u, v in zip(hit['point'], [80, 100])) <= 0.1, row)
        if 'hit' in a or 'hit' in b:
            ha, hb = a.get('hit'), b.get('hit')
            check({k: v for k, v in a.items() if k != 'hit'} == {k: v for k, v in b.items() if k != 'hit'},
                  fps, a['id'], a, b)
            check((ha is None) == (hb is None), fps, a['id'], ha, hb)
            if ha is not None:
                for k in ('local', 'other', 'shape'):
                    check(ha[k] == hb[k], fps, a['id'], k, ha[k], hb[k])
                if 'index' in ha:
                    check(ha['index'] == hb['index'], fps, a['id'], 'index', ha['index'], hb['index'])
                check(max(abs(u - v) for u, v in zip(ha['normal'], hb['normal'])) <= 0.05, fps, a['id'], 'normal', ha, hb)
                check(max(abs(u - v) for u, v in zip(ha['travel'], hb['travel'])) <= 0.75, fps, a['id'], 'travel', ha, hb)
                check(max(abs(u - v) for u, v in zip(ha['remainder'], hb['remainder'])) <= 0.75, fps, a['id'], 'remainder', ha, hb)
                check(max(abs(u - v) for u, v in zip(ha['point'], hb['point'])) <= 10.0, fps, a['id'], 'point', ha, hb)
                check(abs(ha['depth'] - hb['depth']) <= 2.0, fps, a['id'], 'depth', ha, hb)
        else:
            check(a == b, fps, a['id'], a, b)
    by_id = {s['id']: s for s in expected}
    check(len(by_id['corridor']['path']) == 4 and len(by_id['edged']['path']) == 6, fps)
    check(by_id['improved-parent']['path'][1]==[373,58],fps,'stale predecessor')
    check(by_id['raster-first-pair']['path']==[[462,4.999999523162842],[470,5],[478,5]],fps,'missing shared edge')
    check(by_id['raster-third-edge']['path'][-1]==[475,10],fps,'unexpected third connection')
    check(not by_id['missing-layer']['path'] and not by_id['disabled']['path'], fps)
    check(by_id['after-sync-bake']['path'] == by_id['async-finished']['path'] and
          len(by_id['after-sync-bake']['path']) > 2 and by_id['async-finished']['baked'] == 2, fps)
    for key in ('notch-gap', 'masked-wall', 'disabled-wall'):
        check(by_id[key]['hit'] is None, key)
    check(by_id['crossed']['hit']['shape'] == 'Crossed', 'native crossing shape')
    for key in ('ramp-box', 'ramp-hull', 'ramp-ball'):
        check(by_id[key]['hit']['index'] == 3 and by_id[key]['hit']['shape'] == 'Ramp', key)
    check(by_id['touching']['events'] == ['area+Peer', 'body+Actor'] and
          by_id['separated']['events'] == ['area-Peer', 'body-Actor'], fps)
    return {'slices': len(expected), 'sharedVertexShapeIndices': shared,
            'native': sha(native.read_bytes()), 'js': sha(js.read_bytes())}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out', type=Path)
    parser.add_argument('--physics', choices=('planck', 'rapier'), default='planck')
    args = parser.parse_args()
    out = args.out.resolve()
    check(not out.is_relative_to(FIXTURE), out)
    out.mkdir(parents=True)
    report = {'godot': PIN['editor_version'], 'physics': args.physics, 'export': export(out, args.physics), 'presentations': {}}
    with tempfile.TemporaryDirectory(dir=out, prefix='space-') as temp:
        work = Path(temp)
        stage(FIXTURE, work / 'src')
        shutil.copyfile(TESTS / 'p6_space_oracle.gd', work / 'src/oracle.gd')
        shutil.copyfile(STEPS, work / 'src/steps.json')
        invoke(STOCK, work / 'src', work / 'import', ['--editor', '--import'])
        for fps in (8, 60, 120):
            row = observe(work, out, fps)
            report['presentations'][fps] = row
            print(f"{fps} Hz: {row['slices']} event slices, shared vertex {row['sharedVertexShapeIndices']}", flush=True)
    report['status'] = 'passed'
    save(out / 'summary.json', report)


if __name__ == '__main__':
    main()

"""Read-only inventory of P5 raw evidence. No dependence on report location or timestamps."""
from collections import Counter
import hashlib
import json
from pathlib import Path
import zipfile


# Only these files are stable at the CI root while the evidence job is running.
# Nested summaries, traces, image sets and package outputs belong to their suite.
ROOT_FILES = ('inputs.json', 'boundaries.json', 'webgl.json')
REQUIRED = {
    'values': 'official.json js.json trace.json',
    'loops': 'official.json js.json trace.json',
    'sprites': 'godot-8.json godot-29.json godot-60.json godot/visual.json',
    'tiles': 'stock/observations.json exported.json',
    'filter': 'host.json',
    'timeline': 'stock.json js.json trace.json pixels.json canvas2d/states.json webgl2/states.json',
    'tween': 'stock.json js.json trace.json pixels.json canvas2d/states.json webgl2/states.json visual-steps.json',
    'layout': 'cases.json expected.json actual.json',
    'ui': 'drivers.json godot/state.json module/state.json',
    'physics': ' '.join(f'{case}/{host}-{hz}.json' for case in ('board', 'contacts')
                        for host in ('godot', 'js') for hz in (8, 60, 120)),
    'pathfinding': 'queries.json godot.json js.json',
    'audio': 'browser.json native.json runtime.json',
    'particles': 'exported.json stock/observations.json stock/phase.json',
    'materials': 'browser.json godot/state.json module/state.json forced-mix-diff.png fault/event-0.png',
    'route': 'godot-13.json godot-60.json godot-121.json godot/route.json',
    'distribution': 'editor.json browser/report/result.json browser/report/scene.json '
                    'douyin/report/result.json douyin/report/scene.json',
    'profiles': '',
    'library': '',
    'bench': 'raw.json summary.csv summary.md runtime/webgl.js runtime/coverage.js runtime/raster.js '
             'runtime/viewport.js runtime/Godot-MIT.txt audit/p5_bench.cjs audit/p5_bench_checks.cjs '
             'audit/p5_bench_workload.cjs audit/p5_bench_report.cjs',
    'gl': 'coverage.json',
    'accessors': 'stock.json js.json diff.json cases.json trace.json export.zip payload/game.mjs',
}
RESULTS = {'tiles', 'filter', 'particles', 'audio'}
FULL = ('canvas2d', 'webgl2', 'douyin', 'module')
ARCHIVES = {
    'values': ('',), 'loops': ('',), 'sprites': FULL, 'ui': FULL,
    'timeline': ('', 'douyin'), 'tween': ('', 'douyin'),
    'physics': tuple(f'{case}/{host}' for case in ('board', 'contacts') for host in ('browser', 'douyin', 'module')),
    'pathfinding': ('browser', 'douyin', 'module'),
    'materials': (*FULL, 'plain-canvas2d', 'plain-webgl2'),
    'route': ('canvas2d', 'webgl2', 'module', 'douyin-canvas2d', 'douyin-webgl2'),
    'distribution': ('browser', 'douyin'),
    'profiles': tuple(f'{project}/{host}' for project in ('route', 'pong')
                      for host in ('browser-canvas2d', 'browser-webgl2', 'douyin-canvas2d', 'douyin-webgl2',
                                   'explicit-disabled')),
}


def _require(ok, reason):
    if not ok:
        raise ValueError(str(reason))


def _json(path):
    return json.loads(path.read_text('utf-8-sig'))


def _regular(path):
    _require(not path.is_symlink() and not getattr(path, 'is_junction', lambda: False)(),
             ('evidence must not be a link', path))


def _files(folder):
    _regular(folder)
    _require(folder.is_dir(), ('missing evidence folder', folder))
    for item in sorted(folder.iterdir()):
        _regular(item)
        if item.is_dir():
            yield from _files(item)
        else:
            yield item


def _category(name):
    parts = name.split('/')
    if 'payload' in parts:
        return 'payload'
    if 'report' in parts:
        return 'build_metadata'
    if name.endswith(('.zip', '.tgz')):
        return 'archives'
    if name.endswith(('.rgba.gz', '.png')):
        if parts[0] in ('godot', 'stock') or 'official' in parts:
            return 'reference_images'
        if any(p.startswith('diff-') for p in parts) or name.endswith('-diff.png'):
            return 'differences'
        if 'fault' in parts or 'one-column-fault' in name:
            return 'fault_images'
        return 'images'
    if name.endswith('.json'):
        return 'summaries' if name in ('result.json', 'summary.json') else 'records'
    return 'support'


def _screens(name):
    """Expected relative picture sets. Shifting files between backends cannot fill a gap."""
    if name == 'sprites':
        frames = (1,12,13,14,15,19,20,22,23,39,40,44,45,52,53,59,60,66,67,79,80,96,97,99,100,104,105,118,119,120)
        return ('godot', 'canvas2d/shots', 'webgl2/shots'), [f'shot-{n:03}' for n in frames]
    if name == 'route':
        return ('godot', 'canvas2d/shots', 'webgl2/shots'), 'block-inside delivery east interrupt replay spawn wall'.split()
    if name in ('timeline', 'tween', 'ui', 'materials'):
        frames = {'timeline': (0, 36, 3), 'tween': (0, 17, 3), 'ui': (1, 10, 2), 'materials': (0, 7, 1)}
        start, end, digits = frames[name]
        return ('godot', 'canvas2d', 'webgl2'), [f'event-{i:0{digits}}' for i in range(start, end)]
    labels = {
        'tiles': 'original hidden shifted painted reset', 'filter': 'linear nearest reduced subpixel',
        'particles': 'cycle drain flight half idle lifetime loop move natural new_seed repeat stagger start stopped warmup'
    }
    return ('stock', 'canvas2d', 'webgl2'), labels.get(name, '').split()


def _required(name):
    files = set(REQUIRED[name].split())
    files.add('result.json' if name in RESULTS else 'summary.json')
    hosts, screens = _screens(name)
    files.update(f'{host}/{shot}.png' for host in hosts for shot in screens)
    if name == 'ui':
        files.update(f'godot/event-{i:02}.png' for i in range(10, 21))
        files.update(f'godot/mask-{i}-{j}.png' for i in (1, 5) for j in (1, 6))
    if name == 'materials':
        files.update(f'expected-{i}.png' for i in range(7))
    if name == 'bench':
        events = ('start', 'pan', 'palette', 'return')
        files.update(f'images/{event}.png' for event in events)
        for mode in ('webgl2', 'canvas2d', 'noBatch', 'noCache', 'noCull', 'allOff'):
            files.add(f'bundles/{mode}.js')
            files.update(f'images/{mode}-{event}.rgba.gz' for event in (*events, 'one-column-fault'))
    return files


def _package(folder, files, base):
    prefix = base + '/' if base else ''
    archive = prefix + 'export.zip'
    payload = prefix + 'payload/'
    expected = {p[len(payload):]: digest for p, digest in files.items() if p.startswith(payload)}
    _require(archive in files and expected, ('missing archive or payload', folder.name, base))
    if not base or base.endswith('module'):
        required = {'game.mjs'}
    elif 'douyin' in base or base.endswith('explicit-disabled'):
        required = {'game.js', 'game.json', 'package.json', 'project.config.json'}
    else:
        required = {'game.js', 'index.html'}
    _require(required <= expected.keys(), ('missing payload entry', folder.name, base, required - expected.keys()))
    for key in ('generated.mjs', 'modules.json', 'linked.json'):
        _require(prefix + 'report/' + key in files, ('missing build record', folder.name, base, key))
    with zipfile.ZipFile(folder / archive) as z:
        _require(sorted(z.namelist()) == sorted(expected), ('archive members differ from payload', folder.name, base))
        for key, digest in expected.items():
            _require(hashlib.sha256(z.read(key)).hexdigest() == digest, ('archive contents differ', folder.name, base, key))


def _gl(folder, files):
    doc = _json(folder / 'summary.json')
    cases, counts = doc['cases'], doc['counts']
    observed = {p.split('/')[1] for p in files if p.startswith('data/')}
    _require(observed == cases.keys() and len(cases) == counts['profiles'], 'GL profile evidence missing')
    total = Counter()
    images = Counter('/'.join(p.split('/')[:3]) for p in files if p.startswith('data/') and p.endswith('.png'))
    for case, row in cases.items():
        base = 'data/' + case + '/'
        need = {base + 'build.json', base + 'driver.json'}
        control = 'injection' in row
        hosts = ['official', 'js'] + (['fault'] if control else [])
        event = base + 'js/timeline.json' in files
        for host in hosts:
            prefix = base + host + '/'
            need.update(prefix + key + '.json' for key in ('environment', 'events', 'frames', 'physics'))
            if event:
                need.add(prefix + 'timeline.json')
        _require(need <= files.keys(), ('missing GL records', need - files.keys()))
        shots = images[base + 'js']
        _require(bool(shots) == bool(images[base + 'official']) and bool(images[base + 'fault']) == control,
                 ('incomplete GL frame evidence', case))
        total.update(profiles=1, visual_profiles=int(shots > 0), captures=shots, controls=int(control),
                     event_profiles=int(event))
    _require(all(total[k] == counts[k] for k in total), ('GL evidence counts', total, counts))


def _suite(folder, name, files):
    missing = _required(name) - files.keys()
    _require(not missing, (name, 'missing required evidence', sorted(missing)))
    for base in ARCHIVES.get(name, ()):
        _package(folder, files, base)
    if name == 'gl':
        _gl(folder, files)
    if name == 'library':
        doc = _json(folder / 'summary.json')
        key = doc['package']
        _require('/' not in key and key.endswith('.tgz') and files.get(key) == doc['sha256'],
                 'npm package does not match consumer evidence')


def manifest(out: Path) -> dict:
    """Build a deterministic inventory before CI writes its own reports, or during replay."""
    digests, counts = {}, {}
    total = 0

    def add(path, group, key):
        nonlocal total
        _regular(path)
        _require(path.is_file(), ('missing file', path))
        data = path.read_bytes()
        _require(data, ('empty evidence', path))
        total += len(data)
        digest = hashlib.sha256(data).hexdigest()
        digests[path.relative_to(out).as_posix()] = digest
        counts.setdefault(group, Counter())[_category(key)] += 1
        return digest

    for key in ROOT_FILES:
        add(out / key, 'ci', key)
    jobs = _json(out / 'inputs.json')['jobs']
    for name in sorted(REQUIRED):
        folder = out / name
        if name == 'accessors' and name not in jobs and not folder.exists():
            continue
        files = {}
        for path in _files(folder):
            rel = path.relative_to(folder).as_posix()
            files[rel] = add(path, name, rel)
        _suite(folder, name, files)
    return dict(version=1, total_files=len(digests), total_bytes=total,
                counts={k: dict(v) for k, v in counts.items()}, files=digests)

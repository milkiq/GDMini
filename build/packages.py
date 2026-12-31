"""Resolve logical Godot references, then place physical payloads once by content.

This module only plans package-local files. The CLI publishes a complete output
(including JS, host metadata and their budgets) after the link succeeds.
"""
from collections import defaultdict, deque
import json
import re
import struct
import zlib

from source import check, sha

_MAIN = 'main'
_SDK = ('douyin', 'wechat', 'taptap')
DEFAULT_PACK_BYTES = 3_800_000
_ENTRY = b'void 0;\n'
_RESERVED = re.compile(r'(?i)(?:con|prn|aux|nul|com\d|lpt\d|constructor|prototype|__proto__)(?:\..*)?$')


def export_rules(rules, target, *, spatial=False, single=False, strategy=None, prefetch=None):
    """Choose packaging defaults once, keeping existing 2D projects opt-in."""
    if single:
        return {'version': 1, 'packages': []} if spatial else None
    if rules is None and not spatial and strategy is None and prefetch is None:
        return None
    check(rules is None or isinstance(rules, dict), 'PACKAGE_RULE', 'packages', 'expected a JSON object')
    policy = dict(rules or {})
    check(type(policy.get('startup_data', False)) is bool and
          (not policy.get('startup_data') or (spatial and target == 'wechat')),
          'PACKAGE_RULE', 'startup_data', 'expected a boolean for WeChat webgl3d')
    if spatial or strategy is not None or 'strategy' in policy or prefetch is not None:
        policy.setdefault('version', 1)
        policy.setdefault('packages', [])
    if strategy is not None:
        policy['strategy'] = strategy
        if strategy == 'startup':
            policy.pop('prefetch', None)
    if prefetch is not None:
        policy['prefetch'] = prefetch
    if spatial and not policy.get('packages'):
        policy.setdefault('strategy', 'auto')
    if target in _SDK and (spatial or 'strategy' in policy):
        policy.setdefault('startup_pack_bytes', DEFAULT_PACK_BYTES)
    return policy


def dependency_summary(graph, resources=None):
    """Record both reachability and ownership after conservative promotion."""
    requests = {site['where'] for item in graph.values() for kind in ('threaded', 'dynamic')
                for site in item.get(kind, ()) if site['operation'] == 'load_threaded_request'}
    return dict(resources=len(graph),
                edges=sum(len(item.get('dependencies', ())) for item in graph.values()),
                startup=sum(bool(item.get('startup')) for item in graph.values()),
                threaded=len(requests),
                dynamic=sum(len(item.get('dynamic', ())) for item in graph.values()),
                deferred=sum(item['package'] != _MAIN for item in (resources or {}).values()))


def _invalid_constant(token):
    raise ValueError('Non-JSON numeric constant ' + token)


def _budget(limit, where, actual=None):
    if limit is None:
        return
    check(type(limit) is int and limit >= 0, 'PACKAGE_RULE', where, 'expected a nonnegative byte budget')
    if actual is not None:
        check(actual <= limit, 'PACKAGE_BUDGET', where, f'{actual} > {limit}', 'payload bytes before JS and host files')


def _groups(ir, rules):
    check(isinstance(rules, dict) and type(rules.get('version')) is int and rules['version'] == 1
          and isinstance(rules.get('packages'), list) and isinstance(rules.get('strict', True), bool)
          and not set(rules) - {'version', 'packages', 'strict', 'main_budget', 'total_budget', 'startup_pack_bytes',
                                'media', 'strategy', 'prefetch', 'startup_data'},
          'PACKAGE_RULE', 'packages', 'expected version 1 and a packages array')
    check('strategy' not in rules or rules['strategy'] in ('auto', 'startup'),
          'PACKAGE_RULE', 'strategy', 'expected auto or startup')
    check('prefetch' not in rules or (rules.get('strategy') == 'auto' and
          rules['prefetch'] in ('manual', 'first_present')),
          'PACKAGE_RULE', 'prefetch', 'auto strategy accepts manual or first_present')
    if 'media' in rules:
        media=rules['media']
        check(type(media) is dict and set(media)<={'images','audio','mesh_zlib'},
              'PACKAGE_RULE','media','expected images, audio or mesh_zlib delivery options')
        check(type(media.get('mesh_zlib', False)) is bool, 'PACKAGE_RULE', 'media.mesh_zlib', 'expected a boolean')
        if 'images' in media:
            from image_optimize import validate_image_options
            validate_image_options(media['images'])
        if 'audio' in media:
            from audio_optimize import validate_audio_options
            validate_audio_options(media['audio'])
    for field in ('main_budget', 'total_budget'):
        _budget(rules.get(field), field)
    if 'startup_pack_bytes' in rules:
        limit=rules['startup_pack_bytes']
        check(type(limit) is int and len(_ENTRY)<limit<2**53,
              'PACKAGE_RULE','startup_pack_bytes','expected a positive file budget in bytes')
    graph, aliases = ir['graph'], ir.get('aliases', {})
    requested = {}
    buckets = defaultdict(set)
    names = set()
    for i, group in enumerate(rules['packages']):
        where = f'packages[{i}]'
        check(isinstance(group, dict) and not set(group) - {'name', 'roots', 'budget', 'prefetch'},
              'PACKAGE_RULE', where, 'expected name, roots and optional budget or prefetch')
        check(group.get('prefetch','manual') in ('manual','first_present') and
              (group.get('name')!='main' or 'prefetch' not in group),
              'PACKAGE_RULE', where, 'prefetch on a subpackage must be manual or first_present')
        name = group.get('name')
        check(name == _MAIN or rules.get('strategy') != 'startup', 'PACKAGE_RULE', where,
              'startup-only layout cannot include deferred roots')
        check(isinstance(name, str) and re.fullmatch(r'[A-Za-z][A-Za-z0-9_-]{0,47}', name)
              and not _RESERVED.fullmatch(name) and name.lower() not in names
              and (name == _MAIN or name.lower() != _MAIN), 'PACKAGE_RULE', where, 'invalid or duplicate name', str(name))
        _budget(group.get('budget'), where)
        check('startup_pack_bytes' not in rules or not re.fullmatch('gmboot[0-9]+',name.lower()),
              'PACKAGE_RULE',where,'gmboot names are reserved by startup packing')
        names.add(name.lower())
        roots = group.get('roots')
        check(isinstance(roots, list) and roots, 'PACKAGE_RULE', where, 'nonempty roots required')
        for root in roots:
            check(isinstance(root, str), 'PACKAGE_ROOT', where, 'expected a logical resource path')
            key = aliases.get(root, root)
            if key.startswith('res://') and key.endswith('/'):
                matches = sorted(k for k in graph if k.startswith(key) and '::' not in k)
            else:
                matches = [key] if key in graph and '::' not in key else []
            check(matches, 'PACKAGE_ROOT', where, root, 'not a declared release resource or directory')
            for path in matches:
                other = requested.setdefault(path, name)
                check(other == name, 'PACKAGE_CONFLICT', path, other + ' and ' + name, 'overlapping package roots')
                buckets[name].add(path)
    return buckets, requested


def _ownership(ir, rules):
    graph = ir['graph']
    buckets, requested = _groups(ir, rules)
    # Preload edges are a subset today. Follow both lists so a future producer
    # cannot accidentally turn a synchronous dependency into a late download.
    edges = {path: sorted(set(item.get('dependencies', ())) | set(item.get('preloads', ())))
             for path, item in sorted(graph.items())}
    parents = defaultdict(dict)

    def visit(name, roots):
        todo = deque((r, None) for r in sorted(roots))
        while todo:
            path, parent = todo.popleft()
            check(path in graph, 'MISSING_RESOURCE', parent or 'project', path)
            if name in parents[path]:
                continue
            parents[path][name] = parent
            todo.extend((child, path) for child in edges[path])

    def chain(path, name):
        via = []
        while path is not None:
            via.append(path)
            path = parents[path][name]
        return via[::-1]

    aliases = ir.get('aliases', {})
    entry = ir['project']['entry']
    main = {aliases.get(p, p) for p in (entry, *(a['path'] for a in ir.get('autoloads', ())), *buckets[_MAIN])}
    visit(_MAIN, main)
    # Keep any additional start roots supplied by the linker even when the
    # front end cannot encode their origin as an entry/autoload edge.
    visit(_MAIN, [p for p, item in graph.items() if item.get('startup') and _MAIN not in parents[p]])
    for name in sorted(buckets):
        if name != _MAIN:
            visit(name, buckets[name])
    inferred = []
    if rules.get('strategy') == 'auto':
        # Only a proven asynchronous request can introduce a deferred root.
        # A status poll, unused asset or synchronous load cannot.
        candidates = {aliases.get(edge['path'], edge['path']) for item in graph.values()
                      for edge in item.get('threaded', ()) if edge['operation'] == 'load_threaded_request'}
        # Freeze before traversing: if two roots share a dependency, discovery
        # order must not determine its owner. Authored roots take precedence.
        covered = {p for p in candidates if parents.get(p)}
        reserved = {name.lower() for name in buckets}
        for path in sorted(candidates - covered):
            check(path in graph, 'MISSING_RESOURCE', 'load_threaded_request', path)
            if graph[path]['kind'] == 'GDScript':
                continue
            name = 'gmauto_' + sha(path.encode('utf8'))[:12]
            check(name not in reserved, 'PACKAGE_CONFLICT', name, 'reserved automatic package name')
            reserved.add(name)
            visit(name, [path])
            inferred.append(dict(name=name, roots=[path], prefetch=rules.get('prefetch', 'manual')))
    optional = {aliases.get(path, path) for path in ir.get('optional', ())}
    visit(_MAIN, optional - requested.keys() - {group['roots'][0] for group in inferred})
    # Older linked IR did not retain optional[]. An unassigned component
    # remains available from main, including its entire synchronous closure.
    visit(_MAIN, [p for p in graph if not parents[p]])

    resources, promotions = {}, []
    for path, item in sorted(graph.items()):
        uses = sorted(parents[path])
        owner = uses[0] if len(uses) == 1 else _MAIN
        source = _MAIN if _MAIN in uses else uses[0]
        record = {'package': owner, 'kind': item['kind'], 'chain': chain(path, source),
                  'consumers': uses, 'dependencies': edges[path], 'preloads': sorted(item.get('preloads', ()))}
        for field in ('threaded', 'dynamic'):
            if item.get(field):
                record[field] = item[field]
        if 'startup' in item:
            record['startup'] = item['startup']
        if len(uses) > 1:
            reason = 'synchronous startup' if _MAIN in uses else 'shared by subpackages'
            paths = {name: chain(path, name) for name in uses}
            if rules.get('strict', True) and requested.get(path, _MAIN) != _MAIN:
                check(False, 'PACKAGE_CONFLICT', path, reason,
                      ' | '.join(name + ': ' + ' -> '.join(via) for name, via in paths.items()))
            promotions.append({'resource': path, 'reason': reason, 'chains': paths})
        resources[path] = record
    return resources, promotions, [g for g in inferred if resources[g['roots'][0]]['package'] == g['name']]


def package_owners(ir, rules):
    """Pre-bake assignment. No texture, audio or font codec must run first."""
    return {p: info['package'] for p, info in _ownership(ir, rules)[0].items()}


def font_users(ir):
    """Read synthesized style slots, including controls inside expanded instances."""
    users = defaultdict(set)
    for path, spec in ir.get('catalog', {}).items():
        if spec['kind'] == 'FontFile':
            for index in spec.get('fontIndices', ()):
                users[index].add(path)
    for script,constructors in ir.get('ui',{}).get('constructors',{}).items():
        for spec in constructors.values():
            users[spec['fontIndex']].add(script)
            for index in spec.get('richFontIndices',{}).values():
                users[index].add(script)
    for path, template in (ir.get('templates') or ir.get('scenes', {})).items():
        for node in template['nodes']:
            for key, prop in node['props']:
                if key == 'gdmini_ui' and 'fontIndex' in prop['v']:
                    users[prop['v']['fontIndex']].add(path)
                    if 'initialFontIndex' in prop['v']:
                        users[prop['v']['initialFontIndex']].add(path)
                    for index in prop['v'].get('richFontIndices',{}).values():
                        users[index].add(path)
    return {i: sorted(paths) for i, paths in sorted(users.items())}


def _uses(ir, resources, files):
    uses = {}

    def add(key, kind, role, owners, decoded=None):
        check(key in files and owners, 'PACKAGE_FILE', str(key), 'missing file or logical consumer')
        check(all(p in resources for p in owners), 'PACKAGE_FILE', key, 'unlinked resource', str(owners))
        use = uses.setdefault(key, {'kind': kind, 'resources': set(), 'roles': set(), 'decoded_bytes': decoded})
        check(use['kind'] == kind, 'PACKAGE_FILE', key, 'mixed decoding modes')
        use['roles'].add(role)
        use['resources'].update(owners)
        if decoded is not None:
            use['decoded_bytes'] = decoded

    for path, texture in sorted(ir.get('textures', {}).items()):
        add(texture['asset'], 'image', 'texture', [path], texture['width'] * texture['height'] * 4)
        if 'alpha_asset' in texture:
            # Temporary WeChat alpha plane. Its bytes are already included in RGBA above.
            add(texture['alpha_asset'], 'image', 'alpha', [path])
    for path, font in sorted(ir.get('font_files', {}).items()):
        add(font, 'font', 'font', [path])
    for path, spec in sorted(ir.get('catalog', {}).items()):
        if spec['kind'] in ('AudioStreamWAV', 'AudioStreamMP3', 'AudioStreamOggVorbis'):
            frames = spec.get('delivery',spec).get('frames')
            size = frames * (8 if spec.get('stereo') else 4) if frames is not None else None
            add(spec['asset'], 'audio', spec['asset'].rsplit('.', 1)[-1], [path], size)
    users = font_users(ir)
    for i, font in enumerate(ir.get('ui', {}).get('fonts', ())):
        for key in font['pages']:
            data = files.get(key, b'')
            decoded = None
            if data.startswith(b'\x89PNG\r\n\x1a\n') and len(data) >= 24:
                w, h = struct.unpack('>II', data[16:24])
                decoded = w * h * 4
            add(key, 'image', 'font', users.get(i), decoded)
    for key in ir.get('ui', {}).get('images', ()):
        check(key in uses and 'font' in uses[key]['roles'], 'PACKAGE_FILE', key, 'unassigned font page')
    for key, spec in sorted(ir.get('package_data', {}).items()):
        add(key, 'data', spec['role'], spec['owners'])
        try:
            json.loads(files[key].decode('utf8'), parse_constant=_invalid_constant)
        except (ValueError, UnicodeError):
            check(False, 'PACKAGE_DATA', key, 'invalid UTF-8 JSON payload')
    return uses


def _validate_files(files):
    seen = set()
    for key, content in files.items():
        check(isinstance(key, str) and key.startswith('assets/') and isinstance(content, bytes)
              and all(re.fullmatch(r'[a-zA-Z0-9_-][a-zA-Z0-9_.-]*', part)
                      and not part.endswith('.') and not _RESERVED.fullmatch(part) for part in key.split('/'))
              and key.lower() not in seen, 'PACKAGE_FILE', str(key), 'invalid or duplicate codec path')
        seen.add(key.lower())
        digest = re.fullmatch(r'assets/([0-9a-f]{64})\.[a-z0-9]+', key)
        check(not digest or digest[1] == sha(content), 'PACKAGE_FILE', key, 'content digest mismatch')


def _compress_mesh_tables(files, uses):
    """Keep the raw content key for surface references. Only physical paths change."""
    candidates = {}
    saved = 0
    for key, use in uses.items():
        if use['roles'] != {'mesh'} or not 128 <= len(files[key]) <= 8 * 1024 * 1024:
            continue  # Respect inflateStream's output ceiling.
        packed = zlib.compress(files[key], level=9)
        # Allow room for the additional JSON manifest fields on each table.
        delta = len(files[key]) - len(packed) - 96
        if delta > 0:
            candidates[key] = packed
            saved += delta
    # Reserve a conservative allowance for the bundled decoder and its notice.
    return candidates if saved >= 64 * 1024 else {}


def _partitions(keys, files, limit):
    """First fit decreasing within a single readiness group, on every host."""
    sizes = []
    parts = []
    for key in sorted(keys, key=lambda k: (-len(files[k]), k)):
        size = len(files[key])
        check(size + len(_ENTRY) <= limit, 'PACKAGE_BUDGET', key, 'one asset exceeds startup_pack_bytes',
              'assets must fit without splitting an encoded file')
        slot = next((i for i, used in enumerate(sizes) if used + size <= limit), len(sizes))
        if slot == len(sizes):
            # Reserve even on browser/ESM to keep names stable across hosts.
            sizes.append(len(_ENTRY))
            parts.append([])
        sizes[slot] += size
        parts[slot].append(key)
    return parts


def _placement(rules, uses, owners, files):
    """Place each encoded payload once. A physical split never changes logical ownership."""
    by_owner = defaultdict(list)
    for key, use in uses.items():
        consumers = {owners[p] for p in use['resources']}
        by_owner[next(iter(consumers)) if len(consumers) == 1 else _MAIN].append(key)
    limit = rules.get('startup_pack_bytes')
    logical = sorted(set(owners.values()) - {_MAIN})
    reserved = {name.lower() for name in logical}
    installs, locations, mounts = [], {}, {}
    if limit:
        for index, keys in enumerate(_partitions(by_owner[_MAIN], files, limit), 1):
            name = 'gmboot' + str(index)
            installs.append(name)
            locations.update((key, name) for key in keys)
        # Existing explicit profiles used the cap only for startup. Auto
        # profiles apply it to each deferred group as well, retaining one
        # ResourceLoader ticket even if the SDK must mount several filesets.
        if rules.get('strategy') == 'auto':
            for group in logical:
                parts = _partitions(by_owner[group], files, limit)
                if len(parts) <= 1:
                    continue
                mounts[group] = [group]
                for index, keys in enumerate(parts[1:], 2):
                    name = 'gmseg_' + sha(group.encode('utf8'))[:12] + '_' + str(index)
                    check(name not in reserved, 'PACKAGE_CONFLICT', name, 'reserved physical package name')
                    reserved.add(name)
                    mounts[group].append(name)
                    locations.update((key, name) for key in keys)
    return logical, installs, locations, mounts


def plan_packages(ir, files, rules, target, *, final_budgets=False):
    """Return the runtime manifest, physical payload map and build-only attribution."""
    check(target in (*_SDK, 'browser', 'module'), 'PACKAGE_TARGET', 'packages', str(target))
    resources, promotions, inferred = _ownership(ir, rules)
    _validate_files(files)
    uses = _uses(ir, resources, files)
    owners = {p: item['package'] for p, item in resources.items()}
    # Only authored groups may deliberately have no physical assets. An
    # inferred root with just inline metadata or shared bytes is already
    # readable at startup. Do not ask the SDK to download a dummy game.js.
    inline = []
    if inferred:
        empty = {group['name'] for group in inferred}
        for use in uses.values():
            consumers = {owners[p] for p in use['resources']}
            if len(consumers) == 1:
                empty.difference_update(consumers)
        if empty:
            inline = [g['roots'][0] for g in inferred if g['name'] in empty]
            inferred = [g for g in inferred if g['name'] not in empty]
            for path, name in owners.items():
                if name in empty:
                    owners[path] = resources[path]['package'] = _MAIN
    compressed = _compress_mesh_tables(files, uses) if rules.get('media', {}).get('mesh_zlib') else {}
    delivery = {**files, **compressed} if compressed else files
    logical, installs, locations, mounts = _placement(rules, uses, owners, delivery)
    names = [name for group in logical for name in mounts.get(group, [group])] + installs
    roots = {_MAIN: '', **{name: 'packs/' + name + '/' for name in names}}
    physical = {}
    strategy = rules.get('strategy', 'explicit' if rules['packages'] else
                         'startup' if rules.get('startup_pack_bytes') else 'single')
    prefetch = [g['name'] for g in [*rules['packages'], *inferred]
                if g.get('prefetch') == 'first_present' and g['name'] in logical]
    report = {'version': 1, 'target': target, 'resources': resources, 'promotions': promotions,
              'strategy': strategy, 'inferred': inferred, 'inline': inline, 'prefetch': prefetch, 'mounts': mounts,
              'dependencies': dependency_summary(ir['graph'], resources),
              'aliases': dict(sorted(ir.get('aliases', {}).items())),
              'subpackages': [{'name': name, 'root': roots[name]} for name in names],
              'packages': {name: {'root': root, 'bytes': 0, 'decoded_bytes': 0, 'files': []}
                           for name, root in roots.items()},
              'files': {}, 'deduplicated_bytes': 0}
    manifest = {'version': 1, 'resources': {p: name for p, name in owners.items()
                                            if name != _MAIN and resources[p]['kind'] != 'GDScript'},
                'packages': {name: {'assets': []} for name in [_MAIN, *logical]}, 'assets': {}}
    for name, parts in mounts.items():
        manifest['packages'][name]['mounts'] = parts[:]
    if installs:
        report['startup']=installs
        manifest['startup']=installs

    def emit(name, path, payload):
        check(path not in physical, 'PACKAGE_FILE', path, 'duplicate physical output')
        physical[path] = payload
        item = report['packages'][name]
        item['files'].append(path)
        item['bytes'] += len(payload)

    for name in names:
        if target in _SDK:
            emit(name, roots[name] + 'game.js', _ENTRY)
    # The codecs have already assigned one content-addressed key per distinct
    # byte payload. Several logical resources can have different cache identities.
    if compressed:
        report['mesh_zlib'] = dict(tables=len(compressed), before=sum(len(files[k]) for k in compressed),
                                   after=sum(map(len, compressed.values())))
    for key, content in sorted(delivery.items()):
        use = uses.get(key)
        check(use or key.endswith(('.txt', '.md')), 'PACKAGE_FILE', key, 'unassigned payload')
        refs = sorted(use['resources']) if use else []
        consumers = sorted({owners[p] for p in refs})
        owner = consumers[0] if len(consumers) == 1 else _MAIN
        name = locations.get(key, owner)
        path = roots[name] + ('assets/' + sha(content) + '.bin' if key in compressed else key)
        emit(name, path, content)
        decoded = len(files[key]) if key in compressed else use['decoded_bytes'] if use else None
        report['files'][key] = {'path': path, 'package': name, 'bytes': len(content), 'sha256': sha(content),
                                'decoded_bytes': decoded, 'resources': refs, 'consumers': consumers,
                                'roles': sorted(use['roles']) if use else ['notice']}
        if use and use['kind'] == 'audio':
            converted = {p: ir['catalog'][p]['source'] for p in refs if 'source' in ir['catalog'][p]}
            if converted:
                report['files'][key]['converted_from'] = converted
        report['packages'][name]['decoded_bytes'] += decoded or 0
        if use:
            if use['kind'] in ('image', 'audio') and 'font' not in use['roles']:
                report['deduplicated_bytes'] += max(0, len(refs) - 1) * len(content)
            manifest['assets'][key] = {'path': path, 'bytes': len(content), 'kind': use['kind'],
                                       'crc32': zlib.crc32(content)}
            if key in compressed:
                manifest['assets'][key].update(encoding='zlib', plainBytes=decoded, plainCrc32=zlib.crc32(files[key]))
                report['files'][key]['encoding'] = 'zlib'
            manifest['packages'][owner]['assets'].append(key)
    report['logical_digest'] = sha(json.dumps({
        'graph': ir['graph'], 'resources': report['resources'], 'aliases': report['aliases'],
        'assets': {k: v['sha256'] for k, v in report['files'].items()},
    }, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode())
    report['total_bytes'] = sum(len(data) for data in physical.values())
    if not final_budgets:
        _budget(rules.get('main_budget'), 'main', report['packages'][_MAIN]['bytes'])
        _budget(rules.get('total_budget'), 'total', report['total_bytes'])
        for group in rules['packages']:
            name = group['name']
            size = sum(report['packages'].get(part, {}).get('bytes', 0) for part in mounts.get(name, [name]))
            _budget(group.get('budget'), name, size)
    return manifest, physical, report

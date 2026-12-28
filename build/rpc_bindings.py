"""Close multiplayer declarations over pinned Recorder rows for both emitters."""
import hashlib
import re
from collections import defaultdict

from registry import symbol
from source import check


DATA = set("""
Variant bool int float String StringName NodePath Vector2 Vector2i Vector3 Vector3i Vector4 Vector4i
Color Rect2 Rect2i Quaternion Plane Basis Transform2D Transform3D Projection AABB Dictionary Array
PackedByteArray PackedInt32Array PackedInt64Array PackedFloat32Array PackedFloat64Array
PackedStringArray PackedVector2Array PackedVector3Array PackedColorArray PackedVector4Array
""".split())
NATIVE_FIELDS = {'position', 'global_position', 'rotation', 'rotation_degrees', 'scale', 'velocity',
                 'transform', 'global_transform', 'quaternion', 'visible', 'modulate', 'self_modulate'}
RPC_CALLS = {'rpc', 'rpc_id', 'rpc_config', 'get_node_rpc_config', 'get_rpc_config'}


def data_type(name, loc):
    if name.startswith('typedarray::'):
        name = 'Array[' + name[12:] + ']'
    container = re.fullmatch(r'(Array|Dictionary)\[([^\[\]]+)\]', name)
    if container:
        types = [t.strip() for t in container[2].split(',')]
        if len(types) == (1 if container[1] == 'Array' else 2) and set(types) <= DATA:
            return name
    check(name in DATA, 'RPC_DATA', loc, name, 'only data Variant types may cross a multiplayer connection')
    return name


def property_name(path, loc):
    check(isinstance(path, str) and path.count(':') == 1, 'SYNC_PROPERTY', loc, str(path),
          'expected a relative node path and one declared data field')
    node, key = path.split(':')
    check(node in ('', '.') or all(p and p not in ('.', '..') and not p.startswith('%') and '\\' not in p
                                    for p in node.split('/')), 'SYNC_PROPERTY', loc, path)
    return symbol(key, loc)


def config(value, loc):
    check(value.get('t') == 'Dictionary' and isinstance(value.get('v'), list),
          'RPC_DECLARATION', loc, 'expected a constant RPC configuration dictionary')
    result = {}
    for key, item in value['v']:
        name = key.get('v')
        check(key.get('t') in ('String', 'StringName') and name in ('rpc_mode', 'transfer_mode', 'channel', 'call_local')
              and name not in result, 'RPC_DECLARATION', loc, str(name))
        if name == 'call_local':
            check(item.get('t') == 'bool' and type(item.get('v')) is bool, 'RPC_DECLARATION', loc, name)
            result[name] = item['v']
        else:
            check(item.get('t') == 'int' and re.fullmatch('[0-9]{1,5}', str(item.get('v')))
                  and int(item['v']) <= (65535 if name == 'channel' else 2), 'RPC_DECLARATION', loc, name)
            result[name] = int(item['v'])
    check('rpc_mode' in result, 'RPC_DECLARATION', loc, 'rpc_mode required')
    return result


def declarations(events, path, choices, fields):
    """A literal self.rpc_config may opt in one script method. Never expose the rest."""
    constants = {}
    loc = path
    for index, e in enumerate(events):
        op = e['op']
        if op == 'write_newline':
            loc = path + ':' + str(e['line'])
        if op == 'add_or_get_constant':
            constants[e['out']] = e['constant']
        method = e.get('method')
        owner = method.get('class') if isinstance(method, dict) else ''
        name = method.get('name') if isinstance(method, dict) else e.get('function_name')
        if not op.startswith('write_call') or name not in ('rpc_config', 'add_property'):
            continue
        args = e.get('arguments', [])

        def literal(arg):
            return constants.get(arg.get('i'), {}) if arg.get('m') == 'const' else {}

        if name == 'add_property':
            if owner == 'SceneReplicationConfig':
                prop = literal(args[0])
                check(prop.get('t') in ('String', 'NodePath'), 'SYNC_PROPERTY', loc, 'constant NodePath required')
                fields.add(property_name(prop['v'], loc))
            continue
        check(owner == 'Node' and e.get('base', {}).get('m') == 'self' and len(args) == 2,
              'RPC_DECLARATION', loc, 'rpc_config requires a resolved self receiver')
        key = literal(args[0])
        check(key.get('t') in ('String', 'StringName'), 'RPC_DECLARATION', loc, 'literal method name required')
        target = symbol(key['v'], loc)
        options = choices[target]
        settings = literal(args[1])
        if settings.get('t') == 'Nil' or args[1]['m'] == 'nil':
            continue
        previous = events[index-1]
        if (args[1]['m'] == 'temp' and previous.get('op') == 'write_construct_dictionary'
                and previous['target'] == args[1]):
            items = [literal(a) for a in previous['arguments']]
            settings = dict(t='Dictionary', v=list(zip(items[::2], items[1::2])))
        option = config(settings, loc)
        if option not in options:
            options.append(option)


def plan(scene, rows, native=None):
    scripts = scene['scripts']
    grouped = defaultdict(dict)
    paths = {(s.get('outer', p), s.get('global_name', p)): p for p, s in scripts.items()}
    rpc, choices, fields = defaultdict(dict), defaultdict(lambda: defaultdict(list)), set()
    for key, resource in scene.get('catalog', {}).items():
        if resource['kind'] == 'SceneReplicationConfig':
            validate(key, resource, scene, None)
            fields.update(property_name(row[0], key) for row in resource['replication'])
    for row in rows:
        path = paths.get((row['path'], row['owner']))
        if not path:
            continue
        events = row['events']
        start = events[0]
        name = start['function_name']
        grouped[path][name] = events
        value = start.get('rpc_config', {})
        if value.get('t', 'Nil') != 'Nil':
            rpc[path][symbol(name, path)] = config(value, path + '::' + name)
        if any(e.get('function_name') in ('rpc_config', 'add_property') or
               isinstance(e.get('method'), dict) and e['method'].get('name') in ('rpc_config', 'add_property')
               for e in events):
            declarations(events, path, choices[path], fields)
    if not (rpc or any(choices.values()) or fields):
        return {}
    if native is None:
        from source import API, read
        native = {c['name']: c for c in read(API)['classes']}
    result = {}
    supported = set(NATIVE_FIELDS)
    for path, script in scripts.items():
        chain, base = [], path
        while base:
            check(base in scripts and base not in chain, 'RPC_DECLARATION', path, 'invalid base script')
            chain.append(base)
            base = scripts[base].get('parent')
        methods, declared, annotations, configurable = {}, set(), {}, defaultdict(list)
        for owner in reversed(chain):
            methods.update(grouped[owner])
            declared.update(scripts[owner]['methods'])
            annotations.update(rpc.get(owner, {}))
            for name, opts in choices.get(owner, {}).items():
                configurable[name].extend(opts)
        bases, base = set(), script['base']
        while base in native and base not in bases:
            bases.add(base)
            base = native[base].get('inherits')
        if 'Node' not in bases:
            check(not annotations and not configurable, 'RPC_DECLARATION', path, 'Node script required')
            continue
        if annotations or configurable:
            check(not annotations.keys() & configurable.keys() and len(configurable) <= 8 and len(annotations) < 32768,
                  'RPC_DECLARATION', path, 'overlap or too many declarations', 'use @rpc for larger method lists')
            native_methods = {m['name'] for b in bases for m in native[b].get('methods', [])}
            entries = []
            for name in sorted(annotations) + sorted(configurable):
                events = methods.get(name, [])
                loc = path + '::' + name
                check(events and name in declared and not events[0]['static'] and name != '_init' and
                      name not in native_methods and name not in RPC_CALLS,
                      'RPC_DECLARATION', loc, 'a declared instance script method is required')
                params = [e for e in events if e['op'] == 'add_parameter']
                check(len(params) <= 255, 'RPC_DECLARATION', loc, 'too many arguments')
                item = dict(name=name, types=[data_type(e['type'], loc) for e in params],
                            minimum=sum(not e.get('is_optional') for e in params))
                if name in annotations:
                    item['config'] = annotations[name]
                else:
                    item['choices'] = configurable[name]
                entries.append(item)
            # Stock checksum order is sorted native names, then sorted script names.
            # Compute the small set of literal configurations at build time.
            suffix = ''.join(sorted(annotations))
            checksums = []
            for mask in range(1 << len(configurable)):
                prefix = ''.join(k for i, k in enumerate(sorted(configurable)) if mask & (1 << i))
                checksums.append(hashlib.md5((prefix + suffix).encode('utf8'), usedforsecurity=False).hexdigest())
            result[path] = {'rpc':dict(methods=entries, checksums=checksums)}
        linked = {}
        field_types = {k: t for owner in reversed(chain) for k, t in scripts[owner].get('field_types', {}).items()}
        for key in sorted(fields.intersection(field_types)):
            # A script may shadow a native property of an unrelated Node type.
            # In that case an unsupported field must also block the native fallback.
            if key in NATIVE_FIELDS:
                linked[key] = None
            if any('@' + key + '_' + mode in methods for mode in ('setter', 'getter')) or any(
                    key in events[0].get('accessors', {}) for events in methods.values()):
                continue
            ty = field_types[key]
            if ty in DATA:
                linked[key] = ty
                supported.add(key)
        if linked:
            result.setdefault(path, {})['sync_fields'] = linked
    check(fields <= supported, 'SYNC_PROPERTY', 'multiplayer', ', '.join(sorted(fields - supported)),
          'expected a declared data field without accessors or a supported native property')
    return result


def link(scene, rows, scripts, reg):
    for path, settings in plan(scene, rows, reg.native).items():
        reg.feature('scene_replication' if 'sync_fields' in settings else 'scene_rpc', path)
        scripts[path].update(settings)


def registration(spec, proto, imp, js, wrap=''):
    """Both emitters use fixed member accesses chosen by the linker only."""
    if 'rpc' in spec:
        methods = ','.join(proto + '.' + symbol(m['name'], 'RPC') for m in spec['rpc']['methods'])
        yield imp('registerSceneRPC') + '(' + proto + ',' + js(spec['rpc']) + ',[' + methods + ']' + wrap + ');'
    if 'sync_fields' in spec:
        pairs = []
        for key, ty in spec['sync_fields'].items():
            if ty is None:
                pairs.append('[' + js(key) + ']')
                continue
            access = 'n.' + symbol(key, 'synchronizer')
            pairs.append('[' + js(key) + ',' + js(ty) + ',n=>' + access + ',(n,v)=>{' + access + '=v}]')
        yield imp('registerSyncFields') + '(' + proto + ',[' + ','.join(pairs) + ']);'


def spatial_hooks(compiler, js):
    if not compiler.multiplayer:
        return ''

    def helper(name):
        compiler.helpers.add(name)
        return 'h_' + name

    hooks = 'r.sceneHooks=new Map();'
    for path, spec in compiler.multiplayer.items():
        slot = 's[' + str(compiler.index[path]) + ']'
        body = ''.join(registration(spec, 'p', helper, js, ',wrap'))
        hooks += 'r.sceneHooks.set(' + slot + ',(p,wrap)=>{' + body + '});'
        if 'rpc' in spec:
            items = []
            for method in spec['rpc']['methods']:
                if 'config' in method:
                    entries = [js(v) for pair in method['config'].items() for v in pair]
                    items.extend([js(method['name']), 'r.dict(' + ','.join(entries) + ')'])
            hooks += slot + '.get_rpc_config=()=>r.dict(' + ','.join(items) + ');'
    return hooks


def spatial_features(compiler, natives, manifest):
    # Include receivers whose only references are inbound RPCs or scene resources.
    features = []
    if 'MultiplayerSpawner' in natives:
        features.append('scene_spawn')
    if (features or natives & {'MultiplayerSynchronizer', 'SceneReplicationConfig'} or
            set(manifest['scene_replication']['members']) & compiler.bindings or
            any(e.get('name') in ('max_sync_packet_size', 'max_delta_packet_size')
                for _, _, events in compiler.rows for e in events)):
        features.append('scene_replication')
    if (features or compiler.multiplayer or any(name in RPC_CALLS for _, name in compiler.value_calls)
            or any(key.partition('.')[2] in RPC_CALLS for key in compiler.bindings)):
        features.append('scene_rpc')
        compiler.variant_binary = True
        natives.update(('SceneMultiplayer', 'OfflineMultiplayerPeer'))
        if any(name in ('rpc', 'rpc_id') and owner in ('Callable', 'Variant') for owner, name in compiler.value_calls):
            features.extend(['callable_rpc', 'callable_info'])
    return features


def validate_spawnables(value, scenes, loc):
    items = value.get('v') if isinstance(value, dict) and value.get('k') == 'Array' else None
    check(isinstance(items, list) and len(items) <= 255 and
          all(isinstance(item, dict) and item.get('k') == 'PackedScene' and
              isinstance(item.get('path'), str) and item['path'] in scenes for item in items),
          'SPAWN_SCENES', loc, 'expected up to 255 linked PackedScenes')


def validate(path, spec, raw, reg):
    items = spec.get('replication')
    check(isinstance(items, list) and len(items) <= 256 and spec.get('dependencies') == [],
          'SYNC_CONFIG', path, 'expected a bounded property list')
    seen = set()
    for row in items:
        check(isinstance(row, list) and len(row) == 3 and type(row[1]) is bool and
              type(row[2]) is int and 0 <= row[2] <= 2, 'SYNC_CONFIG', path, 'invalid replication property')
        property_name(row[0], path)
        check(row[0] not in seen, 'SYNC_CONFIG', path, 'duplicate property')
        seen.add(row[0])
    check(sum(row[2] == 2 for row in items) <= 64, 'SYNC_CONFIG', path, 'at most 64 changed properties')


def factory(path, spec, imp, q):
    return 'new ' + imp('SceneReplicationConfig') + '(' + q(path) + ',' + q(spec['replication']) + ')'

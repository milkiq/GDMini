"""Build read-only ClassDB query data. No script names turn into call targets."""
from collections import defaultdict

from member_info import _native_arg


def _requests(records):
    for row in records:
        constants = {}
        for event in row['events']:
            if event['op'] == 'add_or_get_constant':
                constants[event['out']] = event['constant']
                continue
            method = event.get('method')
            if isinstance(method, dict) and method['class'] == 'ClassDB':
                name = method['name']
            elif event['op'] in ('write_call', 'write_call_async') and event['base']['t'] == 'ClassDB':
                name = event['function_name']
            else:
                continue
            def text(i):
                args = event.get('arguments', ())
                if i < len(args) and args[i]['m'] == 'const':
                    value = constants.get(args[i]['i'], {})
                    if value.get('t') in ('String', 'StringName'):
                        return value.get('v')
                return None
            yield name, text(0), text(1)


def catalog(reg, records, spatial=None):
    native = reg.native
    enabled = {k for k, (feature, _) in reg.classes.items() if feature not in reg.disabled}
    extra = set()
    if spatial is not None:
        types, singletons, extra = spatial
        enabled = (types | singletons | {'PackedScene', 'GDScript', 'SceneState', 'SceneTree', 'Window', 'Image',
                                        'Resource', 'TranslationDomain', 'FileAccess', 'DirAccess'}) & native.keys()

    def chain(name):
        while name in native:
            yield name
            name = native[name].get('inherits')

    all_names = {base for name in enabled for base in chain(name)}
    selected = set()
    fields = defaultdict(lambda: defaultdict(set))
    for method, literal, member in _requests(records):
        if method in ('get_class_list', 'get_inheriters_from_class') or literal is None:
            classes = all_names
        else:
            classes = set(chain(literal)) if literal in all_names else set()
        selected.update(classes)
        group = None
        if method in ('class_has_method', 'class_get_method_argument_count'):
            group = 'methods'
        elif 'signal' in method:
            group = 'signals'
        elif 'property' in method:
            group = 'properties'
        elif 'constant' in method or 'enum' in method:
            group = 'constants'
        elif method == 'can_instantiate':
            group = 'construct'
        if group:
            for cls in classes:
                fields[cls][group].add(None if method.endswith('_list') else member)

    def available(cls, name):
        if reg.member_modules.get(cls + '.' + name) in reg.disabled:
            return False
        return (cls, name) in reg.methods or (cls, name) in reg.static_methods or cls + '.' + name in extra

    result = {}
    for cls in sorted(selected):
        info = native[cls]
        data = result[cls] = {}
        if info.get('inherits'):
            data['parent'] = info['inherits']
        mask = fields.get(cls, {})
        if 'construct' in mask and cls in enabled:
            construct = reg.classes.get(cls, ('', {}))[1].get('constructible', False)
            if spatial is not None and cls not in reg.classes:
                construct = cls in types and cls not in singletons
            if construct and info['is_instantiable']:
                data['construct'] = True
        if 'methods' in mask:
            keys = mask['methods']
            methods = {m['name']: len(m.get('arguments', ())) for m in info.get('methods', ())
                       if (None in keys or m['name'] in keys) and not m['is_virtual'] and available(cls, m['name'])}
            if methods:
                data['methods'] = methods
        if 'properties' in mask:
            keys = mask['properties']
            props = {p['name']: [p.get('getter', ''), p.get('setter', '')] for p in info.get('properties', ())
                     if (None in keys or p['name'] in keys) and p['name'] in reg.attributes.get(cls, ())}
            if props:
                data['properties'] = props
        if 'signals' in mask:
            rows = []
            for signal in info.get('signals', ()):
                name = signal['name']
                if None not in mask['signals'] and name not in mask['signals']:
                    continue
                if name not in reg.signals.get(cls, ()):
                    continue
                args = [_native_arg(arg, reg.variant_names) for arg in signal.get('arguments', [])]
                rows.append([name, args] if args else [name])
            if rows:
                data['signals'] = rows
        if 'constants' in mask:
            constants = {c['name']: c['value'] for c in info.get('constants', ())}
            enums = {}
            for enum in info.get('enums', ()):
                values = {c['name']: c['value'] for c in enum['values']}
                constants.update(values)
                enums[enum['name']] = [enum.get('is_bitfield', False), list(values)]
            if constants:
                data['constants'] = constants
            if enums:
                data['enums'] = enums
    return result

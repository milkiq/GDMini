"""Metadata for named signal and argument-count queries, never a dispatch table."""
from p6_script_methods import method_name
from source import check

FEATURES = {'has_signal': 'declared_signals', 'get_signal_list': 'signal_list',
            'get_method_argument_count': 'method_counts', 'add_user_signal': 'user_signals',
            'has_user_signal': 'user_signals', 'remove_user_signal': 'user_signals'}


def queries(rows):
    """A literal request keeps only that name. Open requests are still data-only."""
    methods, signals, features = set(), set(), set()
    for row in rows:
        constants = {}
        for event in row['events']:
            if event['op'] == 'add_or_get_constant':
                constants[event['out']] = event['constant']
            name = method_name(event)
            if name not in FEATURES:
                continue
            features.add(FEATURES[name])
            if name == 'get_signal_list':
                features.add('declared_signals')
            if FEATURES[name] == 'user_signals':
                features.update(('declared_signals', 'signal_info'))
            args = event.get('arguments', [])
            key = args[0] if args else {}
            value = constants.get(key.get('i'), {}) if key.get('m') == 'const' else {}
            literal = value.get('v') if value.get('t') in ('String', 'StringName') else None
            if name == 'get_method_argument_count':
                methods.add(literal)
            elif name == 'add_user_signal':
                signals.add(literal)
    return features, methods, signals


def _argument(name, ty, cls='', usage=6, hint=0, detail=''):
    row = [name, ty, cls, usage, hint, detail]
    for blank in ('', 0, 6, ''):
        if row[-1] != blank:
            break
        row.pop()
    return row


def _native_arg(spec, variants):
    name, ty = spec['name'], spec['type']
    if ty in variants:
        return _argument(name, variants.index(ty))
    if ty == 'Variant':
        return _argument(name, 0, usage=6 | 131072)
    if ty.startswith(('enum::', 'bitfield::')):
        return _argument(name, 2, ty.split('::')[1], usage=6 | (65536 if ty.startswith('enum::') else 512))
    if ty.startswith('typedarray::'):
        return _argument(name, 28, hint=31, detail=ty.split('::')[1])
    return _argument(name, 24, ty)


def _script_signals(script, detailed):
    result = []
    for name in script['signals']:
        args = script.get('signal_details', {}).get(name, [])
        row = [name]
        if detailed and args:
            check(isinstance(args, list) and len(args) == script['signal_arity'][name],
                  'SCRIPT_SIGNAL', script['base'], name)
            row.append([_argument(a['name'], a['type'], a.get('class_name',''), a.get('usage',6),
                                  a.get('hint',0), a.get('hint_string','')) for a in args])
        result.append(row)
    return result


def metadata(script, base_types, native, variants, features, requested):
    """Script declarations come first. Native signals are ordered base to derived."""
    out = {}
    if 'method_counts' in features:
        counts = {}
        for cls in reversed(base_types):
            counts.update((m['name'], len(m.get('arguments', []))) for m in native.get(cls, {}).get('methods', ()))
        if script:
            counts.update(script.get('argument_counts', {}))
        if None not in requested:
            counts = {name: counts[name] for name in sorted(requested) if name in counts}
        out['methods'] = counts
    if 'declared_signals' in features:
        detailed = 'signal_list' in features
        rows = _script_signals(script, detailed) if script else []
        for cls in reversed(base_types):
            for signal in native.get(cls, {}).get('signals', ()):
                row = [signal['name']]
                if detailed and signal.get('arguments'):
                    row.append([_native_arg(arg, variants) for arg in signal['arguments']])
                rows.append(row)
        out['signals'] = rows
    return out


def attach(ir, raw, reg):
    if reg.needed.keys().isdisjoint(('method_counts', 'declared_signals')):
        return
    def fields(script, lineage):
        return metadata(script, lineage, reg.native, reg.variant_names, reg.needed, reg.method_queries)
    for path, data in ir['scripts'].items():
        data['memberInfo'] = fields(raw['scripts'][path], [])
    # Emit only the constructors that the game actually imports. The IR is
    # also useful for diagnostics before the final tree-shaking pass.
    ir['memberInfo'] = {name: fields(None, list(reg.lineage(name)))
                        for name, (feature, _) in sorted(reg.classes.items()) if feature in reg.needed}


def spatial(ir, compiler, scene, records, extensions):
    features, requested, _ = queries(records)
    if not features:
        return
    import source
    api = source.read(source.API)
    native = {c['name']: c for c in api['classes']}
    variants = [v['name'] for v in api['builtin_classes']]
    variants.insert(24,'Object')
    extensions.extend(sorted(features))
    table = ir['memberInfo'] = {name: metadata(None, [name, *lineage], native, variants, features, requested)
                                for name,lineage in ir['lineage'].items()}
    for meta in compiler.metadata:
        base = meta['base']
        table[meta['path']] = metadata(scene['scripts'][meta['path']], [base, *ir['lineage'].get(base, [])],
                                        native, variants, features, requested)

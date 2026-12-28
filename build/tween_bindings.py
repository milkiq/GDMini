"""Link Tween paths and Variant types without exposing a JavaScript property lookup API."""
from registry import symbol
from source import check
from space_values import FIELDS as SPACE_FIELDS, TYPES as SPACE_TYPES

NUMBERS = ('int', 'float')
BASIC = {'int', 'float', 'bool', 'Vector2', 'Color'}
FIELDS = {
    'Vector2': dict.fromkeys('xy', 'float'), 'Vector2i': dict.fromkeys('xy', 'int'),
    'Vector3': dict.fromkeys('xyz', 'float'), 'Vector3i': dict.fromkeys('xyz', 'int'),
    'Vector4': dict.fromkeys('xyzw', 'float'), 'Vector4i': dict.fromkeys('xyzw', 'int'),
    'Quaternion': dict.fromkeys('xyzw', 'float'),
    'Rect2': dict.fromkeys(('position', 'size', 'end'), 'Vector2'),
    'Rect2i': dict.fromkeys(('position', 'size', 'end'), 'Vector2i'),
    'Color': {**dict.fromkeys('rgbahsv', 'float'), **dict.fromkeys(('r8', 'g8', 'b8', 'a8'), 'int')},
    'Transform2D': dict.fromkeys(('x', 'y', 'origin'), 'Vector2'),
    **SPACE_FIELDS,
}
PACKED = {'PackedInt32Array', 'PackedInt64Array', 'PackedFloat32Array', 'PackedFloat64Array',
          'PackedVector2Array', 'PackedVector3Array', 'PackedVector4Array', 'PackedColorArray'}
VALUES = BASIC | FIELDS.keys() | PACKED | {'String', 'StringName'}


def compatible(start, end):
    return start in VALUES and (start == end or start in NUMBERS and end in NUMBERS)


def require_value(reg, ty, loc):
    if ty in PACKED:
        reg.feature('tween_arrays', loc)
    if ty not in BASIC:
        reg.feature('tween_values', loc)
    if ty in SPACE_TYPES:
        reg.feature('quaternion' if ty == 'Quaternion' else 'space_values', loc)


def property_path(owner, key, prop, use, loc):
    check(owner not in VALUES, 'TWEEN_TARGET', loc, owner)
    parts = key.removeprefix(':').split(':')
    check(all(parts), 'ANIMATION_PATH', loc, key)
    ty = owner
    for i, part in enumerate(parts):
        if part.startswith('shader_parameter/'):
            check(i == len(parts)-1 and ty in ('Material', 'ShaderMaterial'), 'TWEEN_PATH', loc, key)
            symbol(part[17:], loc)
            return 'float'
        if ty in VALUES:
            check(ty in FIELDS, 'ANIMATION_PATH', loc, key)
            check(part in FIELDS[ty], 'ANIMATION_COMPONENT', loc, key)
            if ty == 'Color' and part not in ('r', 'g', 'b', 'a'):
                use('Color.' + part)
            ty = FIELDS[ty][part]
        else:
            current = ty
            ty = prop(current, symbol(part, loc), i == len(parts)-1)
            if ty in VALUES:
                use(ty)
                # Component assignment ultimately writes the enclosing field.
                if i != len(parts)-1:
                    prop(current, part, True)
    check(ty in VALUES, 'TWEEN_TYPE', loc, key, ty)
    return ty


def property_type(reg, owner, key, loc):
    if '/' in key:
        from animations import property_type as animation_property
        return animation_property(reg, owner, key.removeprefix(':'), loc)
    return property_path(owner, key, lambda ty, field, write: reg.prop(ty, field, loc, write),
                         lambda ty: require_value(reg, ty, loc), loc)


def link_call(reg, path, owner, name, args, loc, extra):
    from p6_script_calls import metadata
    if owner == 'Tween' and name == 'tween_property':
        target, key, end, _ = args
        check(key['kind'] == 'literal' and key['type'] in ('NodePath', 'String', 'StringName'),
              'TWEEN_PATH', loc, name, 'static property path required')
        receiver = 'script:' + path if target['kind'] == 'self' else target['type']
        expected = property_type(reg, receiver, key['value'], loc)
        if (key['value'].removeprefix(':').startswith('parameters/') and key['value'].endswith('/blend_position')
                and expected == 'float' and end['type'] == 'Vector2'):
            expected = 'Vector2'  # BlendSpace2D. The instance checks its parameter type when binding.
        check(compatible(expected, end['type']), 'TWEEN_TYPE', loc, key['value'], expected)
        if expected == 'int':
            extra['integral'] = True
    if owner == 'Tween' and name == 'tween_subtween':
        check(args[0]['type'] == 'Tween', 'TWEEN_CHILD', loc, name)
    if owner == 'Tween' and name == 'tween_await':
        check(args[0]['type'] == 'Signal', 'TWEEN_SIGNAL', loc, name)
    if name in ('tween_callback', 'tween_method', 'set_custom_interpolator'):
        meta = metadata(args[0], reg, path)
        arity = int(name != 'tween_callback')
        check(meta and meta.get('callable_min_params', len(meta['callable_params'])) <= arity <= len(meta['callable_params']),
              'TWEEN_CALLBACK', loc, name)
        if arity:
            formal = meta['callable_params'][0]
            if name == 'set_custom_interpolator':
                check(formal in ('Variant', 'float') and meta['callable_result'] in ('float', 'Variant')
                      and not meta['callable_suspends'], 'TWEEN_CALLBACK', loc, name, 'expected float -> float')
            else:
                start, end = args[1]['type'], args[2]['type']
                check(compatible(start, end), 'TWEEN_TYPE', loc, name, start+' -> '+end)
                check(formal in ('Variant', start) or start == 'int' and formal == 'float',
                      'TWEEN_CALLBACK', loc, name, formal)
                require_value(reg, start, loc)
                if start == 'int':
                    extra['integral'] = True
                if formal in PACKED:
                    extra['typed_packed'] = True
        extra['signal_target'] = meta['callable_name']
    if name in ('tween_interval', 'tween_method', 'tween_property', 'set_delay', 'set_timeout',
                'set_speed_scale', 'custom_step'):
        check(args[-1]['type'] in NUMBERS, 'TWEEN_DURATION', loc, name)
    if name in ('set_parallel', 'set_ignore_time_scale'):
        check(not args or args[0]['type'] == 'bool', 'TWEEN_OPTION', loc, name, 'bool expected')
    if name == 'set_loops':
        check(not args or args[0]['type'] == 'int', 'TWEEN_OPTION', loc, name)
    if name == 'bind_node':
        check('Node' in reg.lineage(args[0]['type']), 'TWEEN_TARGET', loc, name)
    options = {'set_trans': range(12), 'set_ease': range(4), 'set_process_mode': range(2), 'set_pause_mode': range(3)}
    if name in options:
        arg = args[0]
        check(arg['type'] == 'int' or arg['type'].startswith('enum::Tween.'), 'TWEEN_OPTION', loc, name)
        check(arg['kind'] != 'literal' or arg['value'] in options[name], 'TWEEN_OPTION', loc, name, 'invalid mode')


class SpatialTweens:
    """Use ClassDB and the scene's script fields for spatial property paths."""
    def __init__(self, compiler):
        self.compiler = compiler
        self.native = None
        self.scripts = {'script:' + p: spec for p, spec in compiler.scripts.items()}
        self.scripts.update({s['global_name']: s for s in compiler.scripts.values() if s.get('global_name')})

    def use(self, ty):
        if ty in PACKED:
            self.compiler.tween_features.add('tween_arrays')
        if ty not in BASIC:
            self.compiler.tween_features.add('tween_values')

    def classes(self):
        if self.native is None:
            import source
            self.native = {c['name']: c for c in source.read(source.API)['classes']}
        return self.native

    def declared(self, ty, name, write):
        if ty in self.scripts:
            script = self.scripts[ty]
            ty = script['base']
            while script:
                if name in script['field_types']:
                    return script['field_types'][name]
                script = self.compiler.scripts.get(script.get('parent'))
        while ty in self.classes():
            spec = self.native[ty]
            field = next((p for p in spec.get('properties', ()) if p['name'] == name), None)
            if field:
                if write and not field.get('setter'):
                    return None
                return field['type']
            ty = spec.get('inherits')
        return None

    @staticmethod
    def signature(events, captures=0):
        params = [e for e in events if e['op'] == 'add_parameter'][captures:]
        return ([p['type'] for p in params], sum(not p.get('is_optional') for p in params),
                events[0]['return_type'], any(e['op'] == 'write_await' for e in events))

    def method(self, path, receiver, name):
        ty = 'script:' + path if receiver['m'] == 'self' else receiver['t']
        if ty in self.scripts:
            script = self.scripts[ty]
            while script:
                key = next(k for k, v in self.compiler.scripts.items() if v is script)
                meta = self.compiler.metadata[self.compiler.index[key]]
                if name in meta['methods']:
                    return self.signature(self.compiler.rows[meta['methods'][name]][2])
                script = self.compiler.scripts.get(script.get('parent'))
            ty = self.scripts[ty]['base']
        while ty in self.classes():
            spec = self.native[ty]
            native = next((m for m in spec.get('methods', ()) if m['name'] == name), None)
            if native:
                params = native.get('arguments', ())
                return ([p['type'] for p in params], sum('default_value' not in p for p in params),
                        native.get('return_value', {}).get('type', 'Nil'), False)
            ty = spec.get('inherits')

    def callback(self, path, events, index, slot, loc):
        # A Callable may be a method, a captured lambda, or a bind() chain.
        # Follow the Recorder's actual defining expression, never a JS member.
        from p6_script_calls import awaitable_locals
        bound = 0
        for j in range(index-1, -1, -1):
            e = events[j]
            if e.get('target') != slot:
                continue
            op = e['op']
            if slot['m'] == 'local' and slot['i'] not in awaitable_locals(events):
                return None
            if op in ('write_assign', 'write_assign_with_conversion', 'write_cast'):
                slot = e['source']
                continue
            if e.get('function_name') == 'bind':
                bound += len(e['arguments'])
                slot = e['base']
                continue
            if op == 'write_lambda':
                fn = self.compiler.serial[e['function']['serial']]
                sig = self.signature(self.compiler.rows[fn][2], len(e['captures']))
            elif op in ('write_get_named', 'write_get_member'):
                sig = self.method(path, e.get('source', {'m': 'self'}), symbol(e['name'], loc))
            elif (op == 'write_construct' and e['type'] == 'Callable' or e.get('method') == 'create'
                  and e.get('type') == 'Callable') and len(e['arguments']) == 2:
                receiver, key = e['arguments']
                if key['m'] != 'const':
                    return None
                constant = next((c['constant'] for c in events[:j] if c['op'] == 'add_or_get_constant'
                                 and c['out'] == key['i']), {})
                sig = self.method(path, receiver, symbol(constant.get('v'), loc))
            else:
                return None
            if sig and bound <= len(sig[0]):
                params, minimum, result, suspends = sig
                return params[:len(params)-bound], max(0, minimum-bound), result, suspends
            return None

    def call(self, path, name, event, args, loc, events=(), index=0):
        import json
        raw = event['arguments']
        argc = {'create_tween': 0, 'tween_property': 4, 'tween_method': 4, 'interpolate_value': 6}
        check(len(raw) == argc.get(name, 1), 'ARGC', loc, name)
        if name in ('tween_interval', 'tween_property', 'tween_method'):
            check(raw[-1]['t'] in (*NUMBERS, 'Variant'), 'TWEEN_DURATION', loc, name)
        if name == 'tween_await':
            check(raw[0]['t'] in ('Signal', 'Variant'), 'TWEEN_SIGNAL', loc, name)
        if name == 'tween_subtween':
            check(raw[0]['t'] in ('Tween', 'Variant'), 'TWEEN_CHILD', loc, name)
        features = self.compiler.tween_features
        features.add('tween')
        if name in ('tween_await', 'tween_subtween'):
            features.add(name)
        if name == 'set_custom_interpolator':
            features.add('tween_custom')
        if name == 'tween_method':
            features.add(name)
        if name in ('tween_callback', 'tween_method', 'set_custom_interpolator'):
            sig = self.callback(path, events, index, event['arguments'][0], loc)
            arity = int(name != 'tween_callback')
            check(sig and sig[1] <= arity <= len(sig[0]), 'TWEEN_CALLBACK', loc, name, 'expected a linked callable')
            if name == 'set_custom_interpolator':
                check(sig[0][0] in ('float', 'Variant') and sig[2] in ('float', 'Variant') and not sig[3],
                      'TWEEN_CALLBACK', loc, name, 'expected float -> float')
            if name == 'tween_method':
                start = event['arguments'][1]['t']
                check(sig[0][0] in ('Variant', start) or start == 'int' and sig[0][0] == 'float',
                      'TWEEN_CALLBACK', loc, name, 'invalid parameter type')
                if sig[0][0] in PACKED:
                    args.extend(('false', 'true'))
        if name not in ('tween_method', 'tween_property', 'interpolate_value'):
            return
        if name == 'tween_property':
            target, key, end, _ = raw
            check(key['m'] == 'const' and key['t'] in ('NodePath', 'String', 'StringName') and args[1].startswith('"'),
                  'TWEEN_PATH', loc, name, 'static property path required')
            owner = 'script:' + path if target['m'] == 'self' else target['t']

            def prop(ty, field, write):
                result = self.declared(ty, field, write)
                if not result and ty in ('Node', 'Object', 'Variant'):
                    # A $Child lookup may only carry Node. Resolve against the
                    # finite project types, and reject ambiguously typed paths.
                    kinds = self.compiler.tween_nodes | self.compiler.natives
                    candidates = {self.declared(t, field, write) for t in kinds} - {None}
                    if len(candidates) == 1:
                        result = candidates.pop()
                check(result, 'MISSING_PROPERTY', loc, ty + '.' + field)
                return result

            first = property_path(owner, json.loads(args[1]), prop, self.use, loc)
            last = end['t']
        else:
            offset = int(name == 'tween_method')
            first, last = [a['t'] for a in raw[offset:offset+2]]
            self.use(first)
        check(compatible(first, last) or first in VALUES and last == 'Variant' and name == 'tween_property',
              'TWEEN_TYPE', loc, name, first+' -> '+last)
        if first == 'int' and (name != 'interpolate_value' or last == 'int'):
            args.append('true')

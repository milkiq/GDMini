"""Lower the Recorder's structured instructions to static JS for the spatial profile.

No source parsing or eval. Registers and lambda links are local to a compilation.
Dynamic Variant operations go through the same checked runtime for all hosts.
"""
from collections import defaultdict
import json
import math
import re

from source import PIN, Unsupported, check
from variant_bindings import check_data_call
from rid_defaults import empty_rid_constants

META = {'write_start', 'set_initial_line', 'write_end', 'clear_temporaries', 'start_block',
        'end_block', 'is_local_dirty', 'pop_temporary', 'add_temporary', 'add_local',
        'add_parameter', 'start_for', 'start_parameters', 'end_parameters'}
VECTOR_SIZE = {'Vector2': 2, 'Vector2i': 2, 'Vector3': 3, 'Vector3i': 3, 'Vector4': 4,
               'Vector4i': 4, 'Rect2': 4, 'Rect2i': 4, 'Quaternion': 4, 'Color': 4,
               'Transform2D': 6, 'Transform3D': 12, 'Basis': 9, 'AABB': 6, 'Plane': 4, 'Projection': 16}
NUMBERS = {'int', 'float'}
CSG_FIELDS = set("""
operation autosmooth smoothing_angle snap calculate_tangents flip_faces size material mesh radius height sides
cone smooth_faces radial_segments rings inner_radius outer_radius ring_sides polygon mode depth spin_degrees
spin_sides use_collision path_node path_interval_type path_interval path_simplify_angle path_rotation
path_rotation_accurate path_local path_continuous_u path_u_distance path_joined
""".split())
CALLS = {'write_call', 'write_call_async', 'write_call_method_bind',
         'write_call_method_bind_validated', 'write_call_builtin_type'}
STATIC = {'write_call_native_static', 'write_call_native_static_validated', 'write_call_builtin_type_static'}
OPERATORS = {'+', '-', '*', '/', '%', '**', '&', '|', '^', '<<', '>>', '==', '!=',
             '<', '<=', '>', '>=', 'in', 'and', 'or', 'xor'}


def js(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(',', ':'))


def number(index, loc):
    check(type(index) is int and 0 <= index < 2**24, 'SPATIAL_SCRIPT', loc, 'invalid slot')
    return str(index)


def safe(name, loc):
    check(isinstance(name, str) and name not in ('__proto__', 'prototype', 'constructor'),
          'SYMBOL', loc, str(name))
    return name


def component(v, loc):
    if v in ('+inf', '-inf', 'nan'):
        return v
    check(type(v) in (int, float) and math.isfinite(v), 'LITERAL', loc, 'invalid component')
    return v


def literal(c, loc):
    t, v = c['t'], c.get('v')
    check(not c.get('unsupported') or 'special' in c, 'LITERAL', loc, t,
          'use a Recorder with spatial literal support')
    if t == 'int':
        v = int(v)
        check(abs(v) < 2**53, 'INT_RANGE', loc, str(v))
        return v
    if t in ('String', 'StringName', 'NodePath', 'bool', 'Nil'):
        return v
    if t == 'float':
        if 'special' not in c:
            return component(v, loc)
        return {'k': t, 'v': [component(c['special'][0], loc)]}
    if t in ('Callable', 'Signal') and c.get('empty'):
        return {'k': t, 'v': []}
    if t in VECTOR_SIZE:
        v = c.get('special', v)
        check(isinstance(v, list) and len(v) == VECTOR_SIZE[t], 'LITERAL', loc, t)
        return {'k': t, 'v': [component(x, loc) for x in v]}
    if t == 'Dictionary':
        return {'k': t, 'v': [[literal(a, loc), literal(b, loc)] for a, b in v]}
    if t == 'Array' or t.startswith('Packed') and t.endswith('Array'):
        return {'k': t, 'v': [literal(x, loc) for x in v]}
    if t == 'Object' and 'resource' in c:
        return {'k': c['class'], 'path': c['resource']}
    raise Unsupported('LITERAL', loc, t)


def has_projection(value):
    # Constructors, type tests, nested constants and typed containers may
    # require Projection without calling any of its built-in methods.
    if isinstance(value, dict):
        return any(has_projection(x) for x in value.values())
    if isinstance(value, (list, tuple)):
        return any(has_projection(x) for x in value)
    return isinstance(value, str) and (value == 'Projection' or 'Projection(' in value or
           value.startswith(('Array[', 'Dictionary[')) and 'Projection' in value)


class Compiler:
    def __init__(self, scene, records):
        self.scripts = scene['scripts']
        self.index = {path: i for i, path in enumerate(sorted(self.scripts))}
        self.classes = {(s.get('outer', path), s.get('global_name', path)): path
                        for path, s in self.scripts.items()}
        self.values = {}
        self.natives = set()
        self.bindings = set()
        self.value_calls = set()
        self.projection = any(
            has_projection(node.get('props', ())) for item in scene.get('scenes', {}).values() for node in item['nodes'])
        self.tween_features = set()
        self.tween_linker = None
        self.tween_nodes = {n['type'] for spec in scene.get('scenes', {}).values() for n in spec['nodes'] if 'type' in n}
        # Import only the text helpers named by the recorded program. String,
        # StringName and NodePath share the primitive string representation.
        from registry import manifests, symbol
        self.helpers = set()
        self.collection_methods = {}
        self.callable_methods = {}
        self.signal_methods = {}
        self.text_statics = {}
        self.text_methods = {}
        for module in manifests().values():
            for key, helper in module.get('helpers', {}).items():
                owner, _, name = key.partition('.')
                if module['id'] in ('variant_hash','deep_copy','typed_scripts'):
                    if owner in ('Dictionary','Array'):
                        self.collection_methods[name] = symbol(helper, key)
                    continue
                if module['id'] == 'collection_types' or (module['id'] == 'collection_search' and name in ('bsearch', 'bsearch_custom', 'find_custom', 'rfind_custom')):
                    self.collection_methods[name] = symbol(helper, key)
                if module['id'] == 'callable_info' and name not in ('bindv','create'):
                    self.callable_methods[name] = symbol(helper,key)
                if module['id'] == 'signal_info' and name != 'get_connections':
                    self.signal_methods[name] = symbol(helper,key)
                if owner not in ('String', 'StringName', 'NodePath'):
                    continue
                helper = symbol(helper, key)
                if key in module.get('static_builtins', ()):
                    self.text_statics[key] = helper
                else:
                    self.text_methods[name] = helper
        self.singletons = set()
        self.files = set()
        self.binary_files = set()
        self.file_probes = set()
        self.variant_binary = False
        self.rows = []
        self.fields = {}
        self.metadata = []
        grouped = defaultdict(list)
        for row in records:
            path = row['path']
            if path not in self.scripts:
                continue
            # The spatial reader's own Recorder events mention every value type.
            # Only project scripts and scene properties can require the feature.
            self.projection = self.projection or has_projection(row['events'])
            key = self.classes.get((path, row['owner']))
            check(key and row['format'] == PIN['protocol'], 'PROTOCOL', path, row['owner'])
            grouped[key].append(row['events'])
        for path, i in self.index.items():
            spec = self.scripts[path]
            check(path in grouped, 'MISSING_SCRIPT', path, 'no Recorder output')
            self.natives.add(spec['base'])
            meta = dict(path=path, base=spec['base'], methods={}, static={}, signals=spec['signals'],
                        fields=spec['fields'], variables=spec.get('static_vars', []), access={}, refs={})
            for tag in ('tool', 'abstract'):
                if spec.get(tag):
                    meta[tag] = True
            if spec['base'] == 'Resource':
                meta['storage'] = spec['exports']
            for key, ref in {**spec.get('inner_classes', {}), **spec.get('script_refs', {})}.items():
                check(ref in self.index, 'MISSING_SCRIPT', path, ref)
                meta['refs'][safe(key, path)] = self.index[ref]
            if 'parent' in spec:
                meta['parent'] = self.index[spec['parent']]
            if 'global_name' in spec:
                meta['name'] = spec['global_name']
            for field in spec['fields'] + spec['signals']:
                safe(field, path)
            for events in grouped[path]:
                head = events[0]
                name = safe(head['function_name'], path)
                check(head['op'] == 'write_start' and events[-1]['op'] == 'write_end',
                      'FUNCTION', path, name)
                if name != '<anonymous lambda>':
                    target = meta['static' if head['static'] else 'methods']
                    check(name not in target, 'FUNCTION', path, name, 'duplicate function')
                    target[name] = len(self.rows)
                meta['access'].update(head.get('accessors', {}))
                match = re.fullmatch(r'@(.+)_(getter|setter)', name)
                if match:
                    meta['access'].setdefault(match[1], {})[match[2][:3]] = name
                self.rows.append((path, i, events))
            self.metadata.append(meta)
        self.serial = {events[-1]['serial']: i for i, (_, _, events) in enumerate(self.rows)}
        check(len(self.serial) == len(self.rows), 'PROTOCOL', 'scripts', 'duplicate function id')

    def constant(self, c, loc):
        if c['t'] == 'Object':
            if 'script' in c:
                path = self.classes.get((c['script'], c['qualified']))
                check(path in self.index, 'MISSING_SCRIPT', loc, str(c['qualified']))
                return f's[{self.index[path]}]'
            if 'native_type' in c:
                self.natives.add(c['native_type'])
                return 'r.native(' + js(c['native_type']) + ')'
            if 'singleton' in c:
                self.singletons.add(c['singleton'])
                return 'g[' + js(safe(c['singleton'], loc)) + ']'
            if 'resource' in c:
                return 'r.load(' + js(c['resource']) + ')'
        v = literal(c, loc)
        if v is None or isinstance(v, (str, float, int)):
            return js(v)
        index = self.values.setdefault(js(v), len(self.values))
        return f'c[{index}]'

    def function(self, path, owner, events):
        head = events[0]
        line = next(e['line'] for e in events if e['op'] == 'set_initial_line')
        loc = f'{path}:{line}'
        pool = {}
        params = ['a' + number(e['out'], loc) for e in events if e['op'] == 'add_parameter']
        slots = set()
        ternary, logical, loops = [], [], []
        code = []
        async_fn = any(e['op'] == 'write_await' for e in events)
        # Members use the underlying storage. GDScript emits explicit calls for
        # accessors, including direct writes in their own setter or initializer.
        def addr(a):
            m = a['m']
            if m == 'self': return 'this'
            if m == 'nil': return 'null'
            if m == 'class': return f's[{owner}]'
            if m == 'member': return 'this.$fields[' + js(safe(a['name'], loc)) + ']'
            if m == 'const':
                check(a['i'] in pool, 'SPATIAL_SCRIPT', loc, 'undefined constant')
                return pool[a['i']]
            check(m in ('local', 'arg', 'temp'), 'SPATIAL_SCRIPT', loc, m)
            name = m[0] + number(a['i'], loc)
            if m != 'arg': slots.add(name)
            return name

        def assign(a, expr):
            if a['m'] == 'nil':
                code.append(expr + ';')
            else:
                check(a['m'] in ('local', 'arg', 'temp', 'member'), 'SPATIAL_SCRIPT', loc, 'invalid destination')
                code.append(addr(a) + '=' + expr + ';')

        def call(fn, *args):
            return 'r.' + fn + '(' + ','.join(args) + ')'

        def convert(expr, ty):
            return call('make', js(ty), expr) if ty in ('int', 'float', 'bool', 'String', 'StringName', *VECTOR_SIZE) else expr

        defaults = []
        empty_rids = empty_rid_constants(self.scripts[path], events)
        for index, e in enumerate(events):
            op = e['op']
            if op in META: continue
            if op == 'write_newline':
                line = e['line']
                loc = f'{path}:{line}'
                continue
            if op in ('add_or_get_constant', 'add_local_constant'):
                pool[e['out']] = call('make', js('RID')) if index in empty_rids else self.constant(e['constant'], loc)
                continue
            if op == 'clear_address':
                ty = e['address']['t']
                typed = ty in (*VECTOR_SIZE, 'Array', 'Dictionary', 'int', 'float', 'bool', 'String',
                               'StringName', 'NodePath') or ty.startswith(('Packed', 'Array[', 'Dictionary['))
                assign(e['address'], call('make', js(ty)) if typed else 'null')
                continue
            dst = e.get('target')
            args = [addr(a) for a in e.get('arguments', [])]
            method = e.get('method')
            name = method['name'] if isinstance(method, dict) else method
            if isinstance(method, dict):
                self.bindings.add(method['class'] + '.' + method['name'])
            if op == 'write_assign_default_parameter':
                start = len(code)
                dst = e['dst']
                val = addr(e['src'])
                assign(dst, convert(val, dst['t']) if e['use_conversion'] else val)
                code[defaults[-1] if defaults else 0:start + 1] = [
                    'if(' + addr(dst) + '===undefined){', *code[defaults[-1] if defaults else 0:], '}']
                defaults.append(len(code))
                continue
            if op in ('write_assign', 'write_assign_with_conversion', 'write_cast'):
                val = addr(e['source'])
                if op == 'write_cast': val = call('cast', val, js(e['type']))
                if dst['t'].startswith('Packed') and e['source']['t'].startswith('Array'):
                    val = call('make', js(dst['t']), val)
                elif op == 'write_assign_with_conversion': val = convert(val, dst['t'])
            elif op in ('write_assign_true', 'write_assign_false'):
                val = op.removeprefix('write_assign_')
            elif op == 'write_store_global':
                val, dst = 'g[' + js(safe(e['symbol'], loc)) + ']', e['dst']
            elif op in ('write_get_named', 'write_get', 'write_get_member'):
                obj = 'this' if op == 'write_get_member' else addr(e['source'])
                key = addr(e['index']) if op == 'write_get' else js(safe(e['name'], loc))
                val = call('get', obj, key)
            elif op in ('write_set_named', 'write_set', 'write_set_member'):
                receiver = self.scripts[path]['base'] if op == 'write_set_member' else dst.get('t', '')
                if e.get('name')=='allow_object_decoding' and receiver in ('MultiplayerAPI','SceneMultiplayer'):
                    raise Unsupported('VARIANT_OBJECTS',loc,'SceneMultiplayer.allow_object_decoding')
                if receiver.startswith('CSG') and e.get('name') in CSG_FIELDS:
                    raise Unsupported('CSG_STATIC', loc, 'cannot change baked geometry: ' + e['name'])
                obj = 'this' if op == 'write_set_member' else addr(dst)
                key = addr(e['index']) if op == 'write_set' else js(safe(e['name'], loc))
                expr = call('set', obj, key, addr(e['value'] if op == 'write_set_member' else e['source']))
                if op != 'write_set_member' and dst['m'] not in ('self', 'const', 'class'):
                    assign(dst, expr)
                else: code.append(expr + ';')
                continue
            elif op in ('write_get_static_variable', 'write_set_static_variable'):
                val = addr(e['class']) + '.$vars[' + number(e['index'], loc) + ']'
                if op == 'write_set_static_variable':
                    code.append(val + '=' + addr(e['value']) + ';')
                    continue
            elif op == 'write_type_test':
                if e['type'] == 'Tween' or e['type'].endswith('Tweener'):
                    self.tween_features.add('tween')
                val = call('is', addr(e['source']), js(e['type']))
            elif op == 'write_construct':
                val = call('make', js(e['type']), *args)
            elif op in ('write_construct_array', 'write_construct_typed_array'):
                val = call('array', js(dst['t']), '[' + ','.join(args) + ']')
            elif op == 'write_construct_dictionary':
                val = call('dict', *args)
            elif op == 'write_construct_typed_dictionary':
                ty = 'Dictionary[' + e['key_type'] + ',' + e['value_type'] + ']'
                val = call('typedDict', js(ty), *args)
            elif op == 'write_binary_operator':
                x, y, operator = e['left_operand'], e['right_operand'], e['operator']
                check(operator in OPERATORS, 'SPATIAL_SCRIPT', loc, operator)
                a, b = addr(x), addr(y)
                if x['t'] in NUMBERS and y['t'] in NUMBERS and operator in ('+', '-', '*', '/', '%', '<', '>', '<=', '>=', '==', '!='):
                    val = '(' + a + ' ' + operator + ' ' + b + ')'
                    if operator == '/' and dst['t'] == 'int': val = 'Math.trunc(' + val + ')'
                elif operator in ('*', '/') and 'float' in (x['t'], y['t']):
                    val = call('binary', js(operator), a, b, 'true')
                else: val = call('binary', js(operator), a, b)
            elif op == 'write_unary_operator':
                val = call('unary', js(e['operator']), addr(e['left_operand']))
            elif op in CALLS:
                method_name = safe(name or e.get('function_name'), loc)
                if method_name == 'new' and addr(e['base']).startswith('r.native("CSG'):
                    raise Unsupported('CSG_STATIC', loc, 'runtime CSG construction requires a geometry kernel')
                receiver = method['class'] if isinstance(method, dict) else e['base'].get('t', '')
                if method_name=='set_allow_object_decoding' and receiver in ('MultiplayerAPI','SceneMultiplayer'):
                    raise Unsupported('VARIANT_OBJECTS',loc,'SceneMultiplayer.set_allow_object_decoding')
                if receiver.startswith('CSG') and (method_name == 'bake_collision_shape' or
                        method_name.startswith('set_') and method_name[4:] in CSG_FIELDS):
                    raise Unsupported('CSG_STATIC', loc, 'cannot change baked geometry: ' + method_name)
                self.value_calls.add((e['base'].get('t', 'Variant'), method_name))
                if (method_name == 'create_tween' or
                        receiver in ('Tween', 'PropertyTweener', 'Variant') and method_name in (
                            'tween_await', 'tween_subtween', 'tween_callback', 'tween_interval',
                            'tween_property', 'tween_method', 'set_custom_interpolator')):
                    from tween_bindings import SpatialTweens
                    if self.tween_linker is None:
                        self.tween_linker = SpatialTweens(self)
                    self.tween_linker.call(path, method_name, e, args, loc, events, index)
                    if method_name == 'tween_property':
                        self.helpers.add('linkedTweenProperty')
                        assign(dst, 'h_linkedTweenProperty(' + ','.join([addr(e['base']), *args]) + ')')
                        continue
                if method_name in ('get_var', 'store_var', 'put_var', 'variant_to_base64', 'base64_to_variant',
                                   'encode_var', 'decode_var', 'decode_var_size', 'has_encoded_var'):
                    owner = method['class'] if isinstance(method, dict) else e['base'].get('t', 'Variant')
                    check_data_call(owner, method_name, args, loc)
                    self.variant_binary = True
                    if method_name in ('store_var', 'put_var', 'variant_to_base64', 'encode_var'):
                        offset = 1 if method_name == 'encode_var' else 0
                        if len(args) == offset + 1:
                            args.append('false')
                        if len(e.get('arguments', ())) > offset:
                            args.append(js(e['arguments'][offset]['t']))
                if (method_name == 'load' and args and args[0].startswith('"res://') and
                        (e['base']['t'] == 'ConfigFile' or isinstance(method, dict) and method['class'] == 'ConfigFile')):
                    self.files.add(json.loads(args[0]))
                if method_name == 'open' and args:
                    owner = method['class'] if isinstance(method, dict) else e['base']['t']
                    if owner in ('ZIPReader', 'ZIPPacker'):
                        from compression_bindings import spatial_archive
                        spatial_archive(self,owner,args,loc)
                if method_name == 'hash' and e['base']['t'] == 'NodePath':
                    self.helpers.add('nodePathHash')
                    val = 'h_nodePathHash(' + addr(e['base']) + ')'
                else:
                    val = call('call', addr(e['base']), js(method_name), *args)
            elif op in STATIC:
                ty = method['class'] if isinstance(method, dict) else e.get('type', e.get('class'))
                self.bindings.add(ty + '.' + name)
                if ty == 'Tween':
                    from tween_bindings import SpatialTweens
                    check(name == 'interpolate_value', 'STATIC_METHOD', loc, 'Tween.' + name)
                    if self.tween_linker is None:
                        self.tween_linker = SpatialTweens(self)
                    self.tween_linker.call(path, name, e, args, loc)
                    self.helpers.add('Tween')
                    assign(dst, 'h_Tween.interpolate_value(' + ','.join(args) + ')')
                    continue
                if ty == 'FileAccess' and name == 'open_compressed':
                    from compression_bindings import spatial_archive
                    spatial_archive(self,ty,args,loc)
                if ty in ('FileAccess', 'DirAccess') and args and args[0].startswith('"res://'):
                    path_arg = json.loads(args[0])
                    if ty == 'FileAccess' and name == 'file_exists':
                        self.file_probes.add(path_arg)
                    elif (ty == 'FileAccess' and name in ('open', 'get_file_as_string', 'get_file_as_bytes', 'get_size')
                          or ty == 'DirAccess' and name == 'copy_absolute'):
                        self.files.add(path_arg)
                        if name == 'get_file_as_bytes':
                            self.binary_files.add(path_arg)
                if ty == 'JSON':
                    check_data_call(ty,name,args,loc)
                    if name in ('from_native','stringify'):
                        defaults = ['false'] if name == 'from_native' else ['""','true','false']
                        args.extend(defaults[len(args)-1:])
                        args.append(js(e['arguments'][0]['t']))
                if ty + '.' + name in self.text_statics:
                    helper = self.text_statics[ty + '.' + name]
                    self.helpers.add(helper)
                    val = 'h_' + helper + '(' + ','.join(args) + ')'
                else:
                    val = call('staticCall', js(ty), js(safe(name, loc)), *args)
            elif op in ('write_call_self', 'write_call_self_async'):
                val = call('call', 'this', js(safe(e['function_name'], loc)), *args)
            elif op in ('write_call_utility', 'write_call_gdscript_utility'):
                self.bindings.add('@GlobalScope.' + e['function'])
                if e['function'] == 'type_convert' and len(args) == 2 and args[1] == '19':
                    self.projection = True
                if e['function'] in ('var_to_str', 'var_to_bytes', 'type_convert', 'hash', 'typeof'):
                    args.append(js(e['arguments'][0]['t']))
                if e['function'] == 'is_same':
                    args.extend(js(a['t']) for a in e['arguments'])
                if e['function'] in ('str','printt','prints','printraw','print_rich'):
                    for pos, arg in enumerate(e['arguments']):
                        if arg['t'] == 'float':
                            self.helpers.add('formatReal')
                            args[pos] = 'h_formatReal(' + args[pos] + ')'
                val = call('utility', js(safe(e['function'], loc)), *args)
            elif op == 'write_super_call':
                val = call('superCall', 'this', str(owner), js(safe(e['function_name'], loc)), *args)
            elif op == 'write_lambda':
                idx = self.serial.get(e['function']['serial'])
                check(idx is not None, 'SPATIAL_SCRIPT', loc, 'missing lambda')
                val = call('lambda', 'this' if e['use_self'] else 'null', f'f[{idx}]', js(e['function']['name']),
                           *map(addr, e['captures']))
            elif op == 'write_await':
                val = '(yield ' + addr(e['operand']) + ')'
            elif op == 'write_return':
                val = addr(e['return_value'])
                code.append('return ' + (convert(val, head['return_type']) if e['use_conversion'] else val) + ';')
                continue
            elif op in ('write_and_left_operand', 'write_or_left_operand'):
                name = 'b' + str(len(logical))
                logical.append(name)
                slots.add(name)
                negate = '!' if 'or_' in op else ''
                code.append(name + '=r.truth(' + addr(e['left_operand']) + ');if(' + negate + name + '){')
                continue
            elif op in ('write_and_right_operand', 'write_or_right_operand'):
                code.append(logical[-1] + '=r.truth(' + addr(e['right_operand']) + ');}')
                continue
            elif op in ('write_end_and', 'write_end_or'):
                val = logical.pop()
            elif op == 'write_start_ternary':
                ternary.append(dst)
                continue
            elif op in ('write_if', 'write_ternary_condition'):
                code.append('if(r.truth(' + addr(e['condition']) + ')){')
                continue
            elif op == 'write_ternary_true_expr':
                assign(ternary[-1], addr(e['expr']))
                code.append('}else{')
                continue
            elif op == 'write_ternary_false_expr':
                assign(ternary.pop(), addr(e['expr']))
                continue
            elif op == 'write_else':
                code.append('}else{')
                continue
            elif op == 'write_jump_if_shared':
                code.append('if(!r.shared(' + addr(e['value']) + ')){')
                continue
            elif op in ('write_endif', 'write_endfor', 'write_endwhile', 'write_end_ternary', 'write_end_jump_if_shared'):
                code.append('}')
                continue
            elif op == 'start_while_condition':
                code.append('while(true){')
                continue
            elif op == 'write_while':
                code.append('if(!r.truth(' + addr(e['condition']) + '))break;')
                continue
            elif op in ('write_for_list_assignment', 'write_for_range_assignment'):
                loops.append(call('iterate', addr(e['list'])) if 'list' in e else
                             call('range', *[addr(e[k]) for k in ('from', 'to', 'step')]))
                continue
            elif op == 'write_for':
                code.append('for(' + addr(e['variable']) + ' of ' + loops.pop() + '){')
                if e.get('use_conversion'):
                    assign(e['variable'], convert(addr(e['variable']), e['variable']['t']))
                continue
            elif op in ('write_continue', 'write_break'):
                code.append(op[6:] + ';')
                continue
            else:
                raise Unsupported('SPATIAL_SCRIPT', loc, op)
            assign(dst, val)
        check(not logical and not ternary and not loops, 'SPATIAL_SCRIPT', loc, 'unbalanced instructions')
        body = ('let ' + ','.join(sorted(slots)) + ';' if slots else '') + '\n'.join(code)
        if async_fn:
            body = 'return r.start(this,(function*(){' + body + '}).call(this))'
        label = re.sub('[^A-Za-z0-9_]', '_', self.scripts[path].get('global_name', path) + '_' + head['function_name'])
        return 'function gd_' + label + '(' + ','.join(params) + '){' + body + '}'

    def compile(self):
        functions = [self.function(*row) for row in self.rows]
        values = '[' + ','.join(self.values) + ']'
        def bind_methods(slot, owners, methods):
            used = sorted({name for ty, name in self.value_calls
                           if ty.split('[', 1)[0] in owners and name in methods})
            if not used:
                return ''
            mapping = []
            for name in used:
                helper = methods[name]
                self.helpers.add(helper)
                target = 'h_' + helper
                if helper in ('keyScript','valueScript','keyClassName','valueClassName'):
                    target = 'item=>' + target + '(item,r.scripts)'
                mapping.append(js(name) + ':' + target)
            return 'r.' + slot + '=Object.assign(Object.create(null),{' + ','.join(mapping) + '});'
        text = bind_methods('textMethods', ('String', 'StringName', 'NodePath', 'Variant'), self.text_methods)
        text += bind_methods('collectionMethods', ('Array', 'Dictionary', 'Variant'), self.collection_methods)
        text += bind_methods('callableMethods', ('Callable', 'Variant'), self.callable_methods)
        text += bind_methods('signalMethods', ('Signal', 'Variant'), self.signal_methods)
        imports = ','.join(h + ' as h_' + h for h in sorted(self.helpers))
        header = 'import {' + imports + '} from "@gdmini/engine2d"\n' if imports else ''
        return (header + 'export const classes=' + js(self.metadata) + '\n'
                'export function bind(r){' + text + 'const s=r.scripts,g=r.globals,c=' + values +
                '.map(v=>r.decode(v)),f=[\n' + ',\n'.join(functions) + '];return f}\n')

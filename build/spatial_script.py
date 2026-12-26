"""Lower the Recorder's structured instructions to static JS for the spatial profile.

No source parsing or eval. Registers and lambda links are local to a compilation.
Dynamic Variant operations go through the same checked runtime for all hosts.
"""
from collections import defaultdict
import json
import math
import re

from source import PIN, Unsupported, check

META = {'write_start', 'set_initial_line', 'write_end', 'clear_temporaries', 'start_block',
        'end_block', 'is_local_dirty', 'pop_temporary', 'add_temporary', 'add_local',
        'add_parameter', 'start_for', 'start_parameters', 'end_parameters'}
VECTOR_SIZE = {'Vector2': 2, 'Vector2i': 2, 'Vector3': 3, 'Vector3i': 3, 'Vector4': 4,
               'Vector4i': 4, 'Rect2': 4, 'Rect2i': 4, 'Quaternion': 4, 'Color': 4,
               'Transform2D': 6, 'Transform3D': 12, 'Basis': 9, 'AABB': 6}
NUMBERS = {'int', 'float'}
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
    if t == 'Callable' and c.get('empty'):
        return None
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


class Compiler:
    def __init__(self, scene, records):
        self.scripts = scene['scripts']
        self.index = {path: i for i, path in enumerate(sorted(self.scripts))}
        self.classes = {(s.get('outer', path), s.get('global_name', path)): path
                        for path, s in self.scripts.items()}
        self.values = {}
        self.natives = set()
        self.bindings = set()
        self.singletons = set()
        self.files = set()
        self.rows = []
        self.fields = {}
        self.metadata = []
        grouped = defaultdict(list)
        for row in records:
            path = row['path']
            if path not in self.scripts:
                continue
            key = self.classes.get((path, row['owner']))
            check(key and row['format'] == PIN['protocol'], 'PROTOCOL', path, row['owner'])
            grouped[key].append(row['events'])
        for path, i in self.index.items():
            spec = self.scripts[path]
            check(path in grouped, 'MISSING_SCRIPT', path, 'no Recorder output')
            self.natives.add(spec['base'])
            meta = dict(path=path, base=spec['base'], methods={}, static={}, signals=spec['signals'],
                        fields=spec['fields'], variables=spec.get('static_vars', []), access={}, refs={})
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
        for e in events:
            op = e['op']
            if op in META: continue
            if op == 'write_newline':
                line = e['line']
                loc = f'{path}:{line}'
                continue
            if op in ('add_or_get_constant', 'add_local_constant'):
                pool[e['out']] = self.constant(e['constant'], loc)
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
                val = call('is', addr(e['source']), js(e['type']))
            elif op == 'write_construct':
                val = call('make', js(e['type']), *args)
            elif op in ('write_construct_array', 'write_construct_typed_array'):
                val = call('array', js(dst['t']), '[' + ','.join(args) + ']')
            elif op in ('write_construct_dictionary', 'write_construct_typed_dictionary'):
                val = call('dict', *args)
            elif op == 'write_binary_operator':
                x, y, operator = e['left_operand'], e['right_operand'], e['operator']
                check(operator in OPERATORS, 'SPATIAL_SCRIPT', loc, operator)
                a, b = addr(x), addr(y)
                if x['t'] in NUMBERS and y['t'] in NUMBERS and operator in ('+', '-', '*', '/', '%', '<', '>', '<=', '>=', '==', '!='):
                    val = '(' + a + ' ' + operator + ' ' + b + ')'
                    if operator == '/' and dst['t'] == 'int': val = 'Math.trunc(' + val + ')'
                else: val = call('binary', js(operator), a, b)
            elif op == 'write_unary_operator':
                val = call('unary', js(e['operator']), addr(e['left_operand']))
            elif op in CALLS:
                method_name = safe(name or e.get('function_name'), loc)
                val = call('call', addr(e['base']), js(method_name), *args)
            elif op in STATIC:
                ty = method['class'] if isinstance(method, dict) else e.get('type', e.get('class'))
                self.bindings.add(ty + '.' + name)
                if ty == 'FileAccess' and name in ('get_file_as_string', 'open', 'file_exists') and args and args[0].startswith('"res://'):
                    self.files.add(json.loads(args[0]))
                val = call('staticCall', js(ty), js(safe(name, loc)), *args)
            elif op in ('write_call_self', 'write_call_self_async'):
                val = call('call', 'this', js(safe(e['function_name'], loc)), *args)
            elif op in ('write_call_utility', 'write_call_gdscript_utility'):
                val = call('utility', js(safe(e['function'], loc)), *args)
            elif op == 'write_super_call':
                val = call('superCall', 'this', str(owner), js(safe(e['function_name'], loc)), *args)
            elif op == 'write_lambda':
                idx = self.serial.get(e['function']['serial'])
                check(idx is not None, 'SPATIAL_SCRIPT', loc, 'missing lambda')
                val = call('lambda', 'this' if e['use_self'] else 'null', f'f[{idx}]', *map(addr, e['captures']))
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
        return ('export const classes=' + js(self.metadata) + '\n'
                'export function bind(r){const s=r.scripts,g=r.globals,c=' + values +
                '.map(v=>r.decode(v)),f=[\n' + ',\n'.join(functions) + '];return f}\n')

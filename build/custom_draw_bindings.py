"""Select script drawing glyphs without copying whole font files into a game."""
from collections import defaultdict
import re

from source import check


def _member_text(raw, events, owners):
    """Follow typed Resource fields assigned to a drawing member or appended to its array."""
    fields, members = defaultdict(set), defaultdict(lambda: defaultdict(set))
    for path, spec in raw.get('catalog', {}).items():
        if spec['kind'] != 'Resource':
            continue
        for key, value in spec.get('props', ()):
            if isinstance(value, str) and value:
                fields[owners.get(path, 'main'), spec.get('script'), key].add(value)
    if not fields:
        return members
    for row in events:
        path = row.get('path')
        origins = {}
        for e in row['events']:
            op, dest = e['op'], e.get('target', {})
            if op == 'add_temporary':
                origins.pop(e['out'], None)
                continue
            if op == 'write_get_named' and dest.get('m') == 'temp' and dest.get('t') == 'String':
                origins[dest['i']] = (e['source'].get('t', '').removeprefix('script:'), e['name'])
                continue
            if op == 'write_set_named' and dest.get('t', '').startswith('script:'):
                receiver, key, value = dest['t'][7:], e['name'], e['source']
            elif (op == 'write_call_builtin_type' and e.get('method') in ('append', 'push_back')
                  and e.get('base', {}).get('m') == 'member' and e.get('arguments')):
                receiver, key, value = path, e['base']['name'], e['arguments'][0]
            else:
                continue
            if value.get('m') == 'temp':
                field = origins.get(value['i'])
                if field:
                    for owner in {'main', owners.get(receiver, 'main')}:
                        members[receiver][key].update(fields.get((owner, *field), ()))
    return members


def _literals(events, members):
    """Recorder constants and directly formatted strings local to one function."""
    values, branches = {}, []

    def slot(ref):
        return ref.get('m'), ref.get('i')

    def literal(ref):
        if ref.get('m') == 'member' and members.get(ref.get('name')):
            return frozenset(members[ref['name']])
        return values.get(slot(ref))

    for e in events:
        op = e['op']
        if op in ('add_or_get_constant', 'add_local_constant') and 'out' in e:
            c = e['constant']
            if c['t'] == 'int':
                values['const', e['out']] = int(c['v'])
            elif c['t'] == 'String' and isinstance(c.get('v'), str):
                values['const', e['out']] = c['v']
        elif op == 'add_temporary':
            values.pop(('temp', e['out']), None)
        elif op == 'write_binary_operator' and e.get('operator') == '%':
            text = values.get(slot(e['left_operand']))
            if isinstance(text, (str, frozenset)):
                values[slot(e['target'])] = text
        elif op == 'write_start_ternary':
            branches.append((slot(e['target']), set()))
        elif op in ('write_ternary_true_expr', 'write_ternary_false_expr') and branches:
            text = values.get(slot(e['expr']))
            if isinstance(text, str):
                branches[-1][1].add(text)
            elif isinstance(text, frozenset):
                branches[-1][1].update(text)
        elif op == 'write_end_ternary' and branches:
            target, choices = branches.pop()
            if choices:
                values[target] = frozenset(choices)
        elif op in ('write_assign', 'write_get') and e['target'].get('m') in ('temp', 'local'):
            values[slot(e['target'])] = literal(e['source'])
        elif op.startswith('write_call'):
            yield e, [literal(a) for a in e.get('arguments', ())]


def _tokens(text):
    if isinstance(text, frozenset):
        return set().union(*(_tokens(part) for part in text))
    if not isinstance(text, str) or text.startswith(('res://', 'uid://')) or len(text) > 256:
        return set()
    # Preserve complete shaped phrases where possible. The placeholders in
    # HUD counters need baked prefix/suffix runs and independent digits.
    chunks = re.split(r'%[-+.0-9]*[dfs]', text.replace('%%', '%'))
    result = {line for s in chunks for line in s.splitlines() if line and '\t' not in line}
    if len(chunks) > 1:
        result.update('0123456789-+.%: ')
    return result


def _requests(events, scripts, members):
    """Resolve constants passed to local drawing helpers and typed callers."""
    calls, strings, sinks = defaultdict(list), defaultdict(set), []
    for row in events:
        path, ops = row.get('path'), row['events']
        if path not in scripts or not ops:
            continue
        args = [e['out'] for e in ops if e['op'] == 'add_parameter']
        for e in ops:
            if e['op'] == 'add_or_get_constant' and e['constant']['t'] == 'String':
                strings[path].update(_tokens(e['constant'].get('v')))
        for e, literals in _literals(ops, members.get(path, {})):
            method = e.get('method')
            if isinstance(method, dict) and (
                    method.get('class') == 'CanvasItem' and method.get('name') in (
                        'draw_string', 'draw_string_outline', 'draw_char', 'draw_char_outline',
                        'draw_multiline_string', 'draw_multiline_string_outline') or
                    (method.get('class'), method.get('name')) == ('Font', 'get_string_size')):
                sinks.append((path, ops[0].get('function_name'), args, e, literals))
            elif e['op'] == 'write_call_self':
                calls[path, e['function_name']].append(literals)
            elif e['op'] == 'write_call':
                base = e.get('base', {}).get('t', '')
                if base.startswith('script:'):
                    calls[base[7:], e['function_name']].append(literals)
    for path, name, params, e, local in sinks:
        kind, args = e['method']['name'], e['arguments']
        for actual in calls.get((path, name), [[]]):
            def arg(i, default=None):
                if i >= len(args):
                    return default
                ref = args[i]
                if ref.get('m') == 'arg' and ref.get('i') in params:
                    index = params.index(ref['i'])
                    return actual[index] if index < len(actual) else None
                return local[i]

            measure = kind == 'get_string_size'
            char = kind.startswith('draw_char')
            paragraph = kind.startswith('draw_multiline_string')
            size = arg(3 if measure or char else 5, 16)
            stroke = arg(4 if char else 7 if paragraph else 6, -1 if char else 1) if kind.endswith('_outline') else 0
            if char and stroke == -1:
                stroke = 0
            if type(size) is not int or not 1 <= size <= 128:
                continue  # Variable sizes can use the host glyph cache.
            if type(stroke) is not int or not 0 <= stroke <= 32:
                continue
            index = 0 if measure else 2
            text = arg(index)
            words = _tokens(text)
            if text is None and index < len(args) and args[index].get('m') in ('local', 'member'):
                words = strings[path]
            font = e.get('base', {}) if measure else args[0]
            yield path, font.get('name'), size, stroke, words, paragraph


def add_jobs(raw, events, owners, jobs, kinds, strict):
    """Share fill/outline cells and matching UI jobs within a package."""
    fonts = {p: s for p, s in raw.get('catalog', {}).items() if s['kind'] == 'FontFile'}
    if not fonts:
        return {}
    for spec in fonts.values():
        spec['strict'] = strict
    bindings = defaultdict(set)
    for scene in raw['scenes'].values():
        for node in scene['nodes']:
            for name, value in node['props']:
                if isinstance(value, dict) and value.get('path') in fonts:
                    bindings[node.get('script'), name].add(value['path'])
    requests = defaultdict(lambda: defaultdict(set))
    members = _member_text(raw, events, owners)
    paragraphs = set()
    for script, field, size, stroke, words, paragraph in _requests(events, raw.get('scripts', {}), members):
        candidates = bindings.get((script, field))
        if not candidates:
            candidates = fonts if len(fonts) == 1 else ()
        for path in candidates:
            if owners.get(script, 'main') not in ('main', owners.get(path, 'main')):
                continue  # A shared startup font must not import another package's private text.
            requests[path, size][stroke].update(words)
            if paragraph:
                paragraphs.add((path, size))
    optional = {}
    for (path, size), layers in sorted(requests.items()):
        spec = fonts[path]
        for stroke in sorted(set(layers) - {0} or {0}):
            key = owners.get(path, 'main'), path, size, stroke
            if not strict and not layers[stroke] and not layers.get(0) and key not in jobs:
                continue
            job = jobs.setdefault(key, dict(path=path, settings=spec.get('settings', {}), id=len(jobs),
                                  size=size, outline=stroke, where=path, required={''}))
            kinds.setdefault(key, set()).add('CanvasItem')
            if (path, size) in paragraphs:
                job['clusters'] = True
            spec.setdefault('fontIndices', []).append(job['id'])
            words = optional.setdefault(job['id'], set())
            words.update(layers[stroke], layers.get(0, ()))
    return optional


def validate(path, spec, raw, reg):
    check(path.startswith('res://') and path.lower().endswith(('.ttf', '.otf', '.woff', '.woff2'))
          and not spec.get('dependencies') and not spec.get('local'),
          'CUSTOM_FONT', path, 'expected a shared project-local FontFile')
    tables = raw.get('ui', {}).get('fonts', ())
    check(all(type(i) is int and 0 <= i < len(tables) for i in spec.get('fontIndices', ())),
          'CUSTOM_FONT', path, 'invalid drawing font table')


def factory(path, spec, imp, q):
    if 'font_tables' in spec:
        refs = ['packages.data(' + q(key) + ')' for key in spec['font_tables']]
    else:
        refs = ['uiFonts[' + q(i) + ']' for i in spec.get('fontIndices', ())]
    return 'new ' + imp('FontFile') + '(' + q(path) + ',[' + ','.join(refs) + '],' + q(bool(spec.get('strict'))) + ')'

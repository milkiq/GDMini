"""Adapt spatial Recorder events and encoded GPU resources to the common graph."""
from collections import defaultdict
import re

from dependencies import THREADED, reference_sites, valid_path, value_paths


def _nested_resources(constant):
    # The generated bind() decodes its collection constants before any scene
    # is instantiated, including constants belonging to otherwise late scripts.
    if 'resource' in constant:
        yield constant['resource']
    if constant.get('t') == 'Dictionary':
        for key, value in constant['v']:
            yield from _nested_resources(key)
            yield from _nested_resources(value)
    if constant.get('t') == 'Array':
        for value in constant['v']:
            yield from _nested_resources(value)


def _candidates(events, index, keys):
    """Prove a path envelope from its producer. Unknown operands stay synchronous."""
    operand = (events[index].get('arguments') or [{}])[0]
    if operand.get('m') == 'local':
        # Follow only a single assignment in this function. Branch merges and
        # reused local slots cannot be resolved from their last textual write.
        writes = [(i, e) for i, e in enumerate(events)
                  if any(e.get(k) == operand for k in ('target', 'dst', 'variable', 'address'))]
        if len(writes) != 1 or writes[0][0] >= index or writes[0][1]['op'] != 'write_assign':
            return None
        index, assignment = writes[0]
        operand = assignment['source']
    constants = {e['out']: e['constant'] for e in events[:index]
                 if e['op'] in ('add_or_get_constant', 'add_local_constant')}

    def string(ref):
        c = constants.get(ref.get('i'), {}) if ref.get('m') == 'const' else {}
        return c.get('v') if c.get('t') in ('String', 'StringName') else None

    literal = string(operand)
    if literal is not None:
        return 'literal', {literal}
    if operand.get('m') != 'temp':
        return None
    # A temporary is reusable. Only accept a direct producer, ignoring bookkeeping.
    prior = [e for e in events[:index] if e['op'].startswith('write_')]
    if not prior:
        return None
    producer = prior[-1]
    if producer['op'] == 'write_end_ternary':
        if [e['op'] for e in prior[-5:]] != ['write_start_ternary', 'write_ternary_condition',
                'write_ternary_true_expr', 'write_ternary_false_expr', 'write_end_ternary']:
            return None
        choices = {string(e['expr']) for e in prior[-3:-1]}
        if prior[-5]['target'] == operand and None not in choices:
            return 'alternatives', keys & choices
        return None
    if producer.get('target') != operand or producer['op'] != 'write_binary_operator':
        return None
    left = string(producer['left_operand'])
    if left is None or not left.startswith(('res://', 'uid://')):
        return None
    if producer['operator'] == '%':
        # Mirror formatText's supported placeholders. Matching only literal
        # boundaries over-approximates names and allows nested directories.
        parts = re.split(r'%[0+ -]*\d*(?:\.\d+)?[sdifxX%]', left)
        if len(parts) < 2:
            return None
        prefix, suffix = parts[0], parts[-1]
    elif producer['operator'] == '+':
        prefix, suffix = left, ''
    else:
        return None
    return 'template', {k for k in keys if k.startswith(prefix) and k.endswith(suffix)}


def spatial_links(raw, rows):
    from saved_resources import slot_helpers, slot_paths
    helpers = slot_helpers(rows)
    scripts = raw['scripts']
    aliases = raw.get('aliases', {})
    known = set(scripts) | set(raw['scenes']) | set(raw['textures']) | set(raw.get('catalog', {}))
    keys = known | aliases.keys()
    inner = {(s['outer'], s['global_name']): k for k, s in scripts.items() if 'outer' in s}
    links, eager, dynamic = [], set(), defaultdict(list)
    if raw['project'].get('splash'):
        eager.add(raw['project']['splash'])
    for path, spec in scripts.items():
        for target in spec.get('script_refs', {}).values():
            links.append((path, path, target, 'script_ref'))
    for path, spec in raw.get('catalog', {}).items():
        if spec.get('script'):
            links.append((path, path, spec['script'], 'script_ref'))
        # Traverse serialized slots, never huge position/index arrays.
        values = [v for _, v in spec.get('props', ())]
        values.extend(s.get('material') for s in spec.get('surfaces', ()))
        for value in values:
            for target in value_paths(value):
                usage = 'script_ref' if aliases.get(target, target) in scripts else 'preload'
                links.append((path, path, target, usage))
    for row in rows:
        path = inner.get((row['path'], row.get('owner')), row['path'])
        if path not in scripts:
            continue  # The Recorder includes the disposable reader's own scripts.
        events = row['events']
        if events and events[0].get('function_name') == '@static_initializer':
            eager.add(path)
        for e in events:
            if e['op'] in ('add_or_get_constant', 'add_local_constant') and e['constant']['t'] in ('Array', 'Dictionary'):
                for target in _nested_resources(e['constant']):
                    links.append((path, path, target, 'preload'))
                    eager.add(target)
        probes = set()
        saves = slot_paths(row, helpers)
        for i, loc, usage, literal in reference_sites(dict(row, path=path), spatial=True):
            if usage == 'load' and i in saves:
                continue
            bound = _candidates(events, i, keys) if literal is None else None
            if bound and bound[0] == 'literal':
                literal = next(iter(bound[1]))
            if usage == 'exists':
                if literal is not None:
                    probes.add(literal)
                continue
            if usage == 'script_ref' and literal == '':
                # The engine reports "script:" for local inner types. Their
                # canonical path is already present in the outer declaration.
                continue
            if literal is not None:
                key = aliases.get(literal, literal)
                if usage in ('indirect_load', 'indirect_change_scene_to_file'):
                    if key not in known or (usage == 'indirect_change_scene_to_file' and key not in raw['scenes']):
                        continue
                    usage = usage.removeprefix('indirect_')
                if usage not in ('script_ref', 'preload') or key not in known:
                    valid_path(literal, loc)
                if usage == 'load' and literal in probes and key not in known:
                    # An optional tool or other resource outside the exported
                    # catalog can be checked with ResourceLoader.exists first.
                    dynamic[path].append(dict(where=loc, operation=usage, kind='resources',
                                              resolution='checked_missing', path=literal))
                    continue
                if usage == 'load' and key in scripts:
                    usage = 'script_load'
                links.append((path, loc, key, usage))
                continue
            if usage in THREADED:
                # Status and get operands often arrive via a variable. They do
                # not establish an independent download boundary.
                dynamic[path].append(dict(where=loc, operation=usage, kind='resources', resolution='threaded'))
                continue
            resolution, matches = bound or ('catalog', known)
            targets = {aliases.get(key, key) for key in matches}
            if usage in ('change_scene_to_file', 'indirect_change_scene_to_file', 'add_spawnable_scene'):
                # Only PackedScenes can be selected, even if a computed path
                # has no statically known prefix or extension.
                targets.intersection_update(raw['scenes'])
            dynamic[path].append(dict(where=loc, operation=usage, kind='resources',
                                      resolution=resolution, candidates=len(targets)))
            for key in sorted(targets):
                if key != path:
                    links.append((path, loc, key, 'script_load' if key in scripts else usage))
    return links, eager, dynamic

"""Prove local handle lifetime from the shared 4.8 instruction stream."""
from source import check


def temporary_locals(events, where):
    # Only direct local references have deterministic release points on both
    # JS backends. A variable may be copied to several other locals.
    creates = []
    for index, event in enumerate(events):
        if event['op'] not in ('write_call_native_static', 'write_call_native_static_validated'):
            continue
        method = event['method'] if isinstance(event['method'], dict) else event
        if method.get('name', method.get('method')) == 'create_temp' and method['class'] in ('FileAccess', 'DirAccess'):
            creates.append((index, method['class']))
    if not creates:
        return set()
    constants = {e['out']: e['constant'] for e in events if e['op'] == 'add_or_get_constant'}
    slots = set()
    required = set()
    error = 'Assign a non-kept temporary handle to a local. Only local aliases may retain it.'
    for index, owner in creates:
        event = events[index]
        target = event['target']
        args = event['arguments']
        keep = args[-1] if len(args) == (4 if owner == 'FileAccess' else 2) else {}
        retained = keep.get('m') == 'const' and constants.get(keep['i'], {}).get('v') is True
        if target['m'] == 'temp':
            move = events[index + 1]
            if move['op'] == 'write_assign' and move['source'] == target:
                target = move['target']
        if target['m'] != 'local':
            check(retained, 'TEMP_LIFETIME', where, owner, error)
            continue
        slots.add(target['i'])
        if not retained:
            required.add(target['i'])
    copies = [(e['source']['i'], e['target']['i']) for e in events if e['op'] == 'write_assign'
              and e['source']['m'] == 'local' and e['target']['m'] == 'local']
    for group in (slots, required):
        while True:
            before = len(group)
            group.update(dst for src, dst in copies if src in group)
            if len(group) == before:
                break
    escaped = set()
    for event in events:
        op = event['op']
        if op in ('write_unary_operator', 'write_binary_operator', 'write_type_test', 'write_get_named'):
            continue
        if op == 'write_assign' and event['target']['m'] == 'local':
            continue
        # A receiver for a method call is borrowed. Arguments, captures, field
        # stores and returns may outlive the creating frame.
        for name, value in event.items():
            if name in ('target', 'address', 'base', 'left_operand', 'right_operand', 'condition'):
                continue
            for arg in value if isinstance(value, list) else (value,):
                if isinstance(arg, dict) and arg.get('m') == 'local' and arg['i'] in slots:
                    check(arg['i'] not in required, 'TEMP_LIFETIME', where, op, error)
                    escaped.add(arg['i'])
    # A kept handle may legitimately escape through an alias. Its creator
    # must then leave closing the shared stream to the recipient.
    while escaped:
        before = len(escaped)
        for src, dst in copies:
            if src in escaped or dst in escaped:
                escaped.update((src, dst))
        if len(escaped) == before:
            break
    check(not required.intersection(escaped), 'TEMP_LIFETIME', where, 'alias', error)
    return slots - escaped

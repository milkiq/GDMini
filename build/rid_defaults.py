"""Recover only empty RID argument defaults verified by both scene readers."""


def empty_rid_constants(info, events):
    name = events[0]['function_name']
    positions = info.get('empty_rid_defaults', {}).get(name)
    if not positions:
        return ()
    slots = [e['out'] for e in events if e['op'] == 'add_parameter' and e['is_optional']]
    if len(slots) != info.get('optional', {}).get(name):
        return ()
    allowed = {slots[i] for i in positions if type(i) is int and 0 <= i < len(slots)}
    verified = set()
    for i, e in enumerate(events):
        if i == 0 or e['op'] != 'write_assign_default_parameter' or e['use_conversion']:
            continue
        # Match the adjacent literal and its exact slot. A dynamic default,
        # nested expression, or RID constant in the body has no such proof.
        c, src, dst = events[i - 1], e['src'], e['dst']
        if (c['op'] == 'add_or_get_constant' and c['constant'] == {'t': 'RID', 'unsupported': True}
                and src == {'i': c['out'], 'm': 'const', 't': 'RID'}
                and dst['m'] == 'arg' and dst['i'] in allowed and dst['t'] in ('Variant', 'RID')):
            verified.add(i - 1)
    return verified

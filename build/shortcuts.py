"""Scene-authored shortcut resources reuse the same event contract as InputMap."""
from input_bindings import validate_input_event
from source import check


def validate(path, spec, raw, reg):
    events = spec.get('events')
    check(spec.get('kind') == 'Shortcut' and spec.get('dependencies') == [] and
          type(spec.get('local')) is bool and isinstance(spec.get('name'), str) and
          isinstance(events, list), 'SHORTCUT', path, 'expected a native shortcut')
    for i, event in enumerate(events):
        if event is None:
            continue
        where = f'{path}.events[{i}]'
        check(isinstance(event, dict), 'SHORTCUT', where, 'expected an input event')
        validate_input_event(event, where)
        if event['kind'] in ('pad', 'axis'):
            reg.feature('gamepad_events', where)
        if event.get('auto'):
            reg.feature('host_features', where)


def factory(path, spec, imp, q):
    events = ['null' if event is None else imp('shortcutEvent') + '(inputMap,' + q(event) + ')'
              for event in spec['events']]
    return 'new ' + imp('Shortcut') + '(' + q(path) + ',[' + ','.join(events) + '],' + q(spec['name']) + ')'

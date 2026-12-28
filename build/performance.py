"""Only counters measurable by a web or mini-game host may be linked."""
from source import check


def validate(records):
    for row in records:
        constants = {}
        for event in row['events']:
            if event['op'] == 'add_or_get_constant':
                constants[event['out']] = event['constant']
                continue
            method = event.get('method')
            if isinstance(method, dict):
                if (method['class'], method['name']) != ('Performance', 'get_monitor'):
                    continue
            elif (event['op'] not in ('write_call', 'write_call_async')
                  or event['base']['t'] != 'Performance' or event['function_name'] != 'get_monitor'):
                continue
            arg = event['arguments'][0]
            if arg['m'] == 'const':
                literal = constants[arg['i']]
                value = literal.get('v')
                check(literal.get('t') == 'int' and str(value) in ('0', '1', '2', '9', '23'), 'PERFORMANCE_MONITOR',
                      row['events'][0].get('script', 'Performance'), str(value),
                      'available counters: TIME_FPS, TIME_PROCESS, TIME_PHYSICS_PROCESS, OBJECT_NODE_COUNT, AUDIO_OUTPUT_LATENCY')

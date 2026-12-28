"""Godot 4.8 action bindings shared by the 2D and spatial profiles."""
from source import check, settings

SENSORS = ('accelerometer', 'gravity', 'gyroscope', 'magnetometer', 'device_orientation')
SENSOR_METHODS = {access + name for access in ('get_', 'set_') for name in SENSORS}


def sensor_usage(project, bindings, ir):
    # Script setters work without hardware. Only a getter can need a live feed.
    calls = {key.partition('@')[0] for key in bindings}
    if not any('Input.' + method in calls for method in SENSOR_METHODS):
        return False
    devices = settings(project).get('input_devices', {})
    feeds = [name for name in SENSORS if 'Input.get_' + name in calls
             and devices.get('sensors/enable_' + name) != 'false']
    if feeds:
        ir['sensorFeeds'] = feeds
    return True

GAMEPAD_CALLS = {'get_joy_axis', 'get_joy_name', 'get_connected_joypads', 'is_joy_button_pressed', 'is_joy_known'}
ACTION_READS = {'is_action_pressed', 'is_action_just_pressed', 'is_action_just_released',
                'get_action_strength', 'get_action_raw_strength'}


def spatial_input_usage(compiler, ir):
    # The spatial recorder emits a named property read, not a method bind,
    # for e.g. event.factor and event.screen_relative.
    fields = {e.get('name') for _, _, events in compiler.rows for e in events
              if e.get('op') in ('write_get_named', 'write_set_named')}
    methods = {k.rpartition('.')[2] for k in compiler.bindings if k.startswith(('Input', 'OS.', 'DisplayServer.'))}
    if (fields & {'focus_entered', 'focus_exited', 'mouse_entered', 'mouse_exited', 'dpi_changed', 'size_changed',
                  'ignore_joypad_on_unfocused_application'} or
            any(k.startswith('Window.') for k in compiler.bindings) or
            methods & {'set_ignore_joypad_on_unfocused_application', 'is_ignoring_joypad_on_unfocused_application'}):
        ir['windowEvents'] = True
    if ('command_or_control_autoremap' in fields or methods & {'is_command_or_control_pressed',
            'set_command_or_control_autoremap', 'is_command_or_control_autoremap'} or
            compiler.bindings & {'OS.get_name', 'OS.has_feature', 'OS.get_keycode_string'}):
        ir['hostFeatures'] = True
    if (fields & {'double_click', 'double_tap', 'velocity', 'screen_velocity', 'screen_relative', 'pressure',
                  'tilt', 'pen_inverted'} or methods & {'get_last_mouse_velocity', 'get_last_mouse_screen_velocity',
                  'is_double_click', 'is_double_tap', 'get_velocity', 'get_screen_velocity', 'get_screen_relative',
                  'get_pressure', 'get_tilt', 'get_pen_inverted'}):
        ir['pointerDetails'] = True
    if fields & {'button_index', 'factor'} or methods & {'get_button_index', 'get_factor'}:
        ir['wheelEvents'] = True
    if 'use_accumulated_input' in fields or methods & {'set_use_accumulated_input', 'is_using_accumulated_input',
                                                       'flush_buffered_events'}:
        ir['bufferedInput'] = True
    if ('mouse_mode' in fields or methods & {'set_mouse_mode', 'get_mouse_mode', 'set_default_cursor_shape',
            'get_current_cursor_shape', 'cursor_set_shape', 'cursor_get_shape', 'mouse_get_mode', 'mouse_set_mode'} or
            'DisplayServer.has_feature' in compiler.bindings):
        ir['cursorShape'] = True
    if 'joy_connection_changed' in fields:
        ir['gamepads'] = True
    if 'window_input' in fields or methods & {'parse_input_event', 'is_action_just_pressed_by_event',
                                             'is_action_just_released_by_event'}:
        ir['windowInput'] = True
    if methods & {'as_text', 'as_text_keycode', 'as_text_key_label', 'as_text_physical_keycode',
                  'get_action_description', 'get_keycode_string', 'find_keycode_from_string', 'is_keycode_unicode'}:
        ir['inputText'] = True
    if methods & {'screen_get_dpi', 'get_display_safe_area'}:
        ir['handheld'] = True
    if any(k.startswith(('is_dark_mode', 'accessibility_should_')) for k in methods):
        ir['displayPreferences'] = True


def display_usage(method, args, where):
    if not args:
        return
    if method in ('mouse_set_mode', 'set_mouse_mode'):
        arg = args[0]
        check(arg['kind'] != 'literal' or arg['value'] in (0, 1), 'MOUSE_MODE', where,
              'Only visible and hidden modes are supported on the host canvas')
        return
    if method.startswith('screen_get_') or method == 'get_display_safe_area':
        # Godot's four negative screen selectors all resolve to the sole
        # host display. A dynamic index is validated again at runtime.
        low = -4
    elif method.startswith('window_'):
        low = 0
    else:
        return
    arg = args[0]
    check(arg['type'] == 'int' and (arg['kind'] != 'literal' or low <= arg['value'] <= 0),
          'DISPLAY_WINDOW', where, method, 'main window only')


def written_action(reg, owner, value, where):
    if value['kind'] != 'literal':
        reg.actions_used.update(reg.actions)
        return
    action = value['value']
    if not action:
        return
    if owner == 'TouchScreenButton':
        check(reg.dynamic_actions or action in reg.actions, 'UNKNOWN_ACTION', where, str(action))
    if action in reg.actions:
        reg.actions_used.add(action)


def validate_touch_button(props, reg, where):
    action = props.get('action', '')
    check(isinstance(action, str) and (not action or reg.dynamic_actions or action in reg.actions),
          'UNKNOWN_ACTION', where, str(action))
    if action:
        reg.actions_used.add(action)
    check(type(props.get('visibility_mode', 0)) is int and props.get('visibility_mode', 0) in (0, 1),
          'TOUCH_BUTTON_MODE', where, 'expected always or touchscreen only')
    for key in ('texture_normal', 'texture_pressed', 'bitmask'):
        value = props.get(key)
        if value is None:
            continue
        path = value.get('path') if isinstance(value, dict) else None
        kind = reg.scene_types.get(path)
        check(kind and kind == value.get('k') and
              (kind == 'BitMap' if key == 'bitmask' else 'Texture2D' in reg.lineage(kind)),
              'TOUCH_BUTTON_RESOURCE', where, key)


def action_usage(reg, owner, method, args, where, extra):
    if owner == 'Input' and method in SENSOR_METHODS:
        return
    if owner == 'Input' and method == 'set_mouse_mode':
        return display_usage(method, args, where)
    if owner == 'Input' and method in ('is_physical_key_pressed', 'is_key_pressed', 'is_key_label_pressed', 'is_mouse_button_pressed'):
        check(len(args) == 1 and args[0]['type'] == 'int', 'PHYSICAL_KEY', where, method)
        return
    if owner == 'Input' and method in GAMEPAD_CALLS | {
            'is_anything_pressed', 'parse_input_event', 'vibrate_handheld', 'get_mouse_button_mask',
            'get_last_mouse_velocity', 'get_last_mouse_screen_velocity', 'set_emulate_mouse_from_touch',
            'is_emulating_mouse_from_touch', 'set_emulate_touch_from_mouse', 'is_emulating_touch_from_mouse',
            'set_default_cursor_shape', 'get_current_cursor_shape', 'get_mouse_mode', 'set_use_accumulated_input',
            'is_using_accumulated_input', 'flush_buffered_events', 'set_ignore_joypad_on_unfocused_application',
            'is_ignoring_joypad_on_unfocused_application'}:
        return
    if owner == 'InputMap' and method in ('get_actions', 'load_from_project_settings'):
        reg.actions_used.update(reg.actions)
        if method == 'get_actions':
            extra['type'] = 'Array[StringName]'
        return
    if owner == 'InputMap' and method == 'action_get_events':
        extra['type'] = 'Array[InputEvent]'
    if owner == 'InputMap' and method == 'event_is_action':
        keys = args[1:2]
    else:
        count = {'get_axis': 2, 'get_vector': 4}.get(method, 1)
        keys = args[:count]
    if owner == 'InputEvent':
        check(all(v['type'] == 'bool' for v in args[1:]), 'EVENT_FLAGS', where, method)
    if owner == 'Input' and method in ACTION_READS and len(args) > 1:
        check(args[1]['type'] == 'bool' and args[1]['kind'] != 'self', 'EXACT_MATCH', where, method)
    for key in keys:
        check(key['type'] in ('String', 'StringName'), 'ACTION_LITERAL', where, method)
        if key['kind'] != 'literal':
            check(reg.actions or reg.dynamic_actions or owner == 'InputMap', 'UNKNOWN_ACTION', where, 'no project actions')
            reg.actions_used.update(reg.actions)
            continue
        if owner != 'InputMap' and not reg.dynamic_actions:
            check(key['value'] in reg.actions, 'UNKNOWN_ACTION', where, key['value'])
        reg.actions_used.add(key['value'])


def validate_input_event(event, where):
    kind = event.get('kind')
    check(kind in ('key', 'mouse', 'pad', 'axis'), 'INPUT_EVENT', where, event.get('unsupported', 'unknown'))
    if kind in ('axis', 'pad'):
        check(event['device'] >= -1, 'INPUT_DEVICE', where, kind)
        if kind == 'axis':
            check(event['direction'] in (-1, 1) and 0 <= event['axis'] <= 5, 'INPUT_AXIS', where, str(event))
        else:
            check(0 <= event['button'] <= 16, 'INPUT_BUTTON', where, str(event))
    elif kind == 'mouse':
        check(1 <= event['button'] <= 9, 'INPUT_BUTTON', where, str(event['button']))
    else:
        code = event['physical'] or event['logical'] or event.get('label', 0)
        check(event.get('location', 0) in (0, 1, 2) and
              (32 <= code <= 126 or 4194305 <= code <= 4194366 or 4194433 <= code <= 4194447 or code == 4194370
               or code == event.get('label') and 160 <= code <= 0x10ffff and not 0xd800 <= code <= 0xdfff),
              'INPUT_KEY', where, str(code))


def action_table(raw, selected):
    result = {}
    for name in raw.get('actionOrder', raw['actions']):
        if name not in selected or name not in raw['actions']:
            continue
        spec = raw['actions'][name]
        where = 'project.godot/input/' + name
        check(0 <= spec['deadzone'] <= 1, 'INPUT_DEVICE', where, 'deadzone')
        for event in spec['events']:
            validate_input_event(event, where)
        result[name] = spec
    return result

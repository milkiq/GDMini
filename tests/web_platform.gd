extends Node

var seen := 0

func _input(event: InputEvent) -> void:
    if event is InputEventKey and event.is_action_pressed("win_right"):
        seen += 1

func dates() -> Array:
    var t := Time.get_unix_time_from_datetime_string("2000-02-29T12:34:56.5Z")
    var d := Time.get_datetime_dict_from_unix_time(t)
    var fields := Time.get_datetime_dict_from_datetime_string("08:15:29", true)
    var date := Time.get_date_dict_from_unix_time(-1)
    var clock := Time.get_time_dict_from_unix_time(-1)
    return [t, d.get("year"), d.get("weekday"), fields.get("weekday"), fields.get("minute"),
        Time.get_unix_time_from_datetime_dict(d), Time.get_datetime_string_from_datetime_dict(d, false),
        Time.get_datetime_string_from_unix_time(-90000000000), Time.get_date_string_from_unix_time(-1),
        Time.get_time_string_from_unix_time(-1), date.get("day"), clock.get("hour"),
        Time.get_offset_string_from_offset_minutes(-90), Time.get_offset_string_from_offset_minutes(345),
        Time.get_datetime_string_from_unix_time(0, true), Time.get_ticks_usec() >= 0]

func setup():
    InputMap.add_action("swap", 0.2)
    var key := InputEventKey.new()
    key.physical_keycode = KEY_O
    key.shift_pressed = true
    InputMap.action_add_event("swap", key)
    var all_events := InputMap.action_get_events("swap")
    var items := InputMap.get_actions()
    var a := [InputMap.has_action("swap"), InputMap.action_get_deadzone("swap"), all_events.size(),
        items.has("win_right"), items.has("ui_accept"), items.size(),
        key.get_physical_keycode_with_modifiers(), InputMap.action_has_event("swap", key),
        InputMap.event_is_action(key, "swap", true)]
    InputMap.action_set_deadzone("swap", 0.4)
    InputMap.action_erase_event("swap", key)
    a.append_array([InputMap.action_has_event("swap", key), InputMap.action_get_deadzone("swap")])
    InputMap.erase_action("swap")
    a.append(InputMap.has_action("swap"))
    return a

func move_case(a: float, b: float) -> Array:
    Input.action_press("win_right", a)
    Input.action_press("win_down", b)
    var result := read_axes()
    Input.action_release("win_right")
    Input.action_release("win_down")
    return result

func read_axes() -> Array:
    var stick := Input.get_vector("win_left", "win_right", "win_up", "win_down")
    var dpad := Input.get_vector("win_left", "win_right", "win_up", "win_down", 0.0)
    return [stick.x, stick.y, dpad.x, dpad.y, Input.get_axis("win_left", "win_right"),
        Input.get_action_raw_strength("win_right"), Input.is_action_pressed("win_right", true)]

func dispatch_key(down: bool) -> Array:
    var key := InputEventKey.new()
    key.keycode = KEY_D
    key.physical_keycode = KEY_D
    key.pressed = down
    Input.parse_input_event(key)
    return [Input.is_physical_key_pressed(KEY_D), Input.is_key_pressed(KEY_D),
        Input.is_action_pressed("win_right"), Input.is_anything_pressed(), seen]

func pad_info() -> Array:
    return [Input.get_connected_joypads().size(), Input.get_joy_axis(1, JOY_AXIS_LEFT_X),
        Input.is_joy_button_pressed(1, JOY_BUTTON_A), Input.get_joy_name(1)]

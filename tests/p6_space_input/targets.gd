extends Node2D

var clicks: int
var touches: int
var last_shape: int
var claimed: bool
var consume: bool
var unhandled: int
var presses: int
var repeated: int
var exact: int
var releases: int
var pointer_actions: int
var all_clicks: int
var echo_events: int
var key_calls: int

func _on_hit(viewport: Node, event: InputEvent, shape: int) -> void:
    last_shape = shape
    if event is InputEventMouseButton:
        var mouse := event as InputEventMouseButton
        if mouse.pressed and mouse.button_index == MOUSE_BUTTON_LEFT and not mouse.canceled:
            clicks += 1
    elif event is InputEventScreenTouch:
        touches += 1

func _input(event: InputEvent) -> void:
    if event.is_action_pressed("ui_accept"):
        presses += 1
    if event.is_action_pressed("ui_accept", true):
        repeated += 1
    if event.is_action_pressed("ui_accept", false, true):
        exact += 1
    if event.is_action_released("ui_accept"):
        releases += 1
    if event.is_action_pressed("pointer_click"):
        pointer_actions += 1
    if event.is_action_pressed("all_clicks"):
        all_clicks += 1
    if event is InputEventKey:
        var key := event as InputEventKey
        if key.is_echo():
            echo_events += 1
        if key.is_action("ui_accept") and key.keycode == KEY_ENTER:
            key_calls += 1
    if claimed:
        get_viewport().set_input_as_handled()

func _unhandled_input(event: InputEvent) -> void:
    if event is InputEventMouseButton:
        unhandled += 1
        if consume:
            get_viewport().set_input_as_handled()

func held() -> bool:
    return Input.is_physical_key_pressed(KEY_A) or Input.is_physical_key_pressed(KEY_LEFT)

func logical() -> bool:
    return Input.is_key_pressed(KEY_Q)

func accept() -> bool:
    return Input.is_action_pressed("ui_accept")

func mouse_down() -> bool:
    return Input.is_mouse_button_pressed(MOUSE_BUTTON_LEFT)

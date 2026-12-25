extends Node2D

var right_presses: int
var right_releases: int
var right_canceled: int
var key_events: int
var raw_touches: int
var raw_moves: int
var mouse_moves: int
var mouse_mask: int
var secondary_held: bool
var right_action: bool

func _physics_process(_delta: float) -> void:
    var direction := Vector2.ZERO
    if Input.is_physical_key_pressed(KEY_D):
        direction.x += 1.0
    if Input.is_physical_key_pressed(KEY_A):
        direction.x -= 1.0
    if Input.is_physical_key_pressed(KEY_S):
        direction.y += 1.0
    if Input.is_physical_key_pressed(KEY_W):
        direction.y -= 1.0
    right_action = Input.is_action_pressed("move_right")
    secondary_held = Input.is_mouse_button_pressed(MOUSE_BUTTON_RIGHT)
    var beacon := $Beacon as ColorRect
    beacon.position += direction * 3.0

func _input(event: InputEvent) -> void:
    if event is InputEventKey:
        key_events += 1
    if event is InputEventScreenTouch:
        raw_touches += 1
    if event is InputEventScreenDrag:
        raw_moves += 1
    if event is InputEventMouse:
        mouse_mask = (event as InputEventMouse).button_mask
    if event is InputEventMouseMotion:
        mouse_moves += 1

func _unhandled_input(event: InputEvent) -> void:
    if event is InputEventMouseButton:
        var mouse := event as InputEventMouseButton
        if mouse.button_index == MOUSE_BUTTON_RIGHT:
            if mouse.canceled:
                right_canceled += 1
            elif mouse.pressed:
                right_presses += 1
            else:
                right_releases += 1

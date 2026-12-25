extends Node2D
signal changed(step: int)
@onready var first: Camera2D = $Near
@onready var second: Camera2D = $Far
var step: int = 0
var center: Vector2
var near_active: bool = false
var far_active: bool = false

func sample():
    near_active = first.is_current()
    far_active = second.is_current()
    if near_active:
        first.force_update_scroll()
        center = first.get_screen_center_position()
    if far_active:
        second.force_update_scroll()
        center = second.get_screen_center_position()

func _ready():
    sample()

func _input(event: InputEvent):
    if event is InputEventScreenTouch:
        if event.pressed:
            step += 1
            if step == 1:
                second.make_current()
            if step == 2:
                second.ignore_rotation = false
                second.rotation_degrees = 90
            if step == 3:
                second.ignore_rotation = true
                second.anchor_mode = 0
                second.position = Vector2(48,8)
            if step == 4:
                second.anchor_mode = 1
                second.limit_left = 24
                second.limit_right = 256
                second.limit_top = 4
                second.limit_bottom = 148
            if step == 5:
                second.limit_right = 132
                second.limit_bottom = 100
            if step == 6:
                second.limit_enabled = false
            if step == 7:
                second.enabled = false
            sample()
            changed.emit(step)

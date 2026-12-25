extends Control
signal bubble(total: int)
var received: int = 0
var raw: int = 0
var inside: bool = false
var view_width: float = 0.0
@onready var pad: ColorRect = $Pad

func _ready():
    view_width = get_viewport_rect().size.x

func _input(event: InputEvent):
    if event is InputEventScreenTouch:
        raw += 1
        inside = get_rect().has_point(event.position)

func _gui_input(event: InputEvent):
    if event is InputEventScreenTouch:
        received += 1
        if received == 3:
            clip_contents = false
        if received == 4:
            pad.hide()
        bubble.emit(received)

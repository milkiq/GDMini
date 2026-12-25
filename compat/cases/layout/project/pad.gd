extends ColorRect
var count: int = 0
var lx: float = 0.0
var ly: float = 0.0

func _gui_input(event: InputEvent):
    if event is InputEventScreenTouch:
        if event.pressed:
            count += 1
            lx = event.position.x
            ly = event.position.y

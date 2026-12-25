extends Control
signal changed(step: int)
@onready var pad: ColorRect = $Pad
var step: int = 0

func _input(event: InputEvent):
    if event is InputEventScreenTouch:
        if event.pressed:
            step += 1
            if step == 1:
                pad.anchors_preset = 8
            if step == 2:
                size = Vector2(192,112)
            if step == 3:
                pad.anchor_left = 0.75
            if step == 4:
                pad.anchors_preset = 15
            if step == 5:
                pad.custom_minimum_size = Vector2(32,20)
                pad.anchors_preset = 10
            if step == 6:
                pad.layout_mode = 0
                pad.size = Vector2(32,20)
            if step == 7:
                pad.layout_mode = 1
                pad.anchors_preset = 3
            changed.emit(step)

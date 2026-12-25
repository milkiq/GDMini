extends Node2D
signal changed(step: int)
@onready var frame: ColorRect = $Frame
@onready var pad: ColorRect = $Frame/Crop/Pad
var step: int = 0
var origin: Vector2
var dim: Vector2

func _input(event: InputEvent):
    if event is InputEventScreenTouch:
        if event.pressed:
            step += 1
            if step == 3:
                frame.clip_contents = false
                pad.size = Vector2(32,56)
                pad.global_position = Vector2(144,48)
            if step == 4:
                frame.clip_contents = true
                pad.scale = Vector2(0.5,1)
                pad.rotation = 1.5707963267948966
                pad.pivot_offset = Vector2(8,8)
                pad.global_position = Vector2(200,56)
            if step == 5:
                pad.rotation = 0
                pad.scale = Vector2(1,1)
                pad.position = Vector2(4,8)
            origin = pad.global_position
            dim = pad.size
            changed.emit(step)

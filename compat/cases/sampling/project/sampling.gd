extends Node2D
signal changed(step: int)
@onready var group: Node2D = $Group
@onready var sample: Sprite2D = $Group/Sample
var step: int = 0
var edge: Vector2

func _input(event: InputEvent):
    if event is InputEventScreenTouch:
        if event.pressed:
            step += 1
            if step == 1:
                sample.flip_h = true
            if step == 2:
                sample.flip_v = true
                sample.offset = Vector2(-6,-10)
            if step == 3:
                group.texture_filter = 2
            if step == 4:
                sample.texture_filter = 1
                sample.flip_h = false
            if step == 5:
                sample.texture_filter = 0
                sample.flip_v = false
            edge = sample.get_rect().end
            changed.emit(step)

extends Node2D
signal changed(step: int)
@onready var rig: Node2D = $Rig
@onready var lens: Camera2D = $Rig/Lens
@onready var marker: Polygon2D = $Marker
var step: int = 0
var previous: float = 0.0
var immediate: float = 0.0
var local_x: float = 0.0
var presented: float = 0.0

func _input(event: InputEvent):
    if event is InputEventScreenTouch:
        if event.pressed:
            step += 1
            previous = lens.get_screen_center_position().x
            if step == 1:
                rig.translate(Vector2(16,0))
            if step == 2:
                lens.translate(Vector2(12,0))
                lens.force_update_scroll()
            if step == 3:
                lens.offset = Vector2(-8,0)
            if step == 4:
                lens.translate(Vector2(-28,0))
            immediate = lens.get_screen_center_position().x
            local_x = marker.make_canvas_position_local(event.position).x
            changed.emit(step)

func _process(_delta: float):
    presented = lens.get_screen_center_position().x

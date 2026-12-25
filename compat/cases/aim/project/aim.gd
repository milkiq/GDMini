extends Node2D
signal checked(attempt: int, hits: int)
signal moved
@onready var lens: Camera2D = $Rig/Lens
@onready var shape: Polygon2D = $Rig/Target
@onready var flag: Polygon2D = $Hud/Flag
var tries: int = 0
var hits: int = 0
var releases: int = 0
var lx: float = 0.0
var ly: float = 0.0
var point: Vector2
var round_trip: Vector2
var center: Vector2
var current: bool = false

func _input(event: InputEvent):
    if event is InputEventScreenTouch:
        if event.pressed:
            tries += 1
            var p: Vector2 = shape.make_canvas_position_local(event.position)
            lx = p.x
            ly = p.y
            point = shape.to_global(p)
            round_trip = shape.to_local(point)
            center = lens.get_screen_center_position()
            current = lens.is_current()
            if lx >= -8.0:
                if lx < 8.0:
                    if ly >= -4.0:
                        if ly < 4.0:
                            hits += 1
                            flag.translate(Vector2(8,0))
            checked.emit(tries,hits)
        else:
            releases += 1
            if releases == 1:
                lens.translate(Vector2(12,4))
                lens.force_update_scroll()
                center = lens.get_screen_center_position()
                moved.emit()

extends Node2D
@export var road: Curve2D
var step := 0
var visits := 0
var marks := 0
var status := 0

func _get_configuration_warnings() -> PackedStringArray:
    return []

func _ready():
    draw.connect(mark)
    update_configuration_warnings()
    queue_redraw()
    queue_redraw()

func mark():
    marks += 1
    draw_rect(Rect2(16, 6, 92, 40), Color(0.2, 0.4, 0.8, 1.0))

func _draw():
    status = marks
    visits += 1
    if step == 0:
        draw_rect(Rect2(20, 12, 16, 22), Color(0.8, 0.2, 0.2, 1.0))
    else:
        draw_rect(Rect2(48, 12, 16, 22), Color(0.8, 0.8, 0.2, 1.0))
    draw_rect(Rect2(12, 50, 70, 24), Color(0.4, 1.0, 0.2, 1.0), false, 4.0)
    draw_rect(Rect2(104, 56, 5, 13), Color(0.8, 0.4, 0.6, 1.0), false, 6.0)
    queue_redraw()

func sample(point: Vector2) -> Vector2:
    return road.get_closest_point(point)

func offset(point: Vector2) -> float:
    return road.get_closest_offset(point)

func advance():
    step += 1
    if step == 1:
        position += Vector2(12, 8)
    elif step == 2:
        queue_redraw()
        queue_redraw()
    elif step == 3:
        hide()
        queue_redraw()
    elif step == 4:
        show()

func _input(event: InputEvent):
    if event is InputEventScreenTouch and event.pressed:
        advance()

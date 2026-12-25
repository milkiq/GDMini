extends Node2D

@onready var editable: Line2D = $Editable
@onready var tiled: Line2D = $Tiled
@onready var ordered: Line2D = $Loop/Sort
@onready var nested: Node2D = $Loop/Sort/Nested
@onready var group: Node2D = $Loop/Sort/Group
var step: int

func _input(event: InputEvent) -> void:
    if event is InputEventScreenTouch:
        if event.pressed:
            advance()

func advance() -> void:
    step += 1
    if step == 1:
        editable.points = []
        tiled.hide()
        ordered.set_y_sort_enabled(false)
    elif step == 2:
        editable.points = [Vector2(102,164), Vector2(244,164)]
        editable.add_point(Vector2(176,184), 1)
        editable.set_width(8.0)
        tiled.show()
        ordered.set_y_sort_enabled(true)
        nested.y_sort_enabled = false
    elif step == 3:
        editable.set_point_position(0, Vector2(96,180))
        editable.remove_point(1)
        editable.add_point(Vector2(244,184))
        tiled.texture_mode = 2
        group.y_sort_enabled = true
    elif step == 4:
        editable.clear_points()
        tiled.width = -1.0
        group.hide()
        nested.set_y_sort_enabled(true)

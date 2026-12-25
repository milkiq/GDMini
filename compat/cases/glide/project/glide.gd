extends Node2D
signal started
signal finished
@onready var cursor: Polygon2D = $Cursor
var active: bool = false
var travel: int = 0

func _input(event: InputEvent):
    if event is InputEventScreenTouch:
        active = event.pressed

func _physics_process(_delta: float):
    if active:
        if travel < 12:
            travel += 1
            cursor.translate(Vector2(8, 0))
            if travel == 1:
                started.emit()
            if travel == 12:
                finished.emit()

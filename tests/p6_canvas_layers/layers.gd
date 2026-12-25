extends Node2D

func _input(event: InputEvent):
    if event is InputEventScreenTouch and event.pressed:
        $Second.visible = not $Second.visible

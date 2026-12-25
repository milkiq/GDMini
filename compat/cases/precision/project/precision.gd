extends Node
var point: Vector2 = Vector2(0.0, 16777216.0)
var scalar: float = 0.0
var step: Vector2 = Vector2(0.1, 1.0)

func _physics_process(_delta: float):
    point += step
    scalar += 0.1

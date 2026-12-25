extends Node2D
@export var rate: int = 1
var sum: int = 0
func _physics_process(_delta: float):
    sum += rate
    translate(Vector2(rate, 0))

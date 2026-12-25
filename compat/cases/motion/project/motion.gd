extends CharacterBody2D
var travel: float = 0.0
var change: float = 0.0
var collision: bool = false
func _physics_process(_delta: float):
    velocity = Vector2(120,-60)
    collision = move_and_slide()
    travel = get_last_motion().x
    change = get_position_delta().y

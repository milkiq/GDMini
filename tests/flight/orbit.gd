extends CharacterBody2D
@export var speed: float = 12.0
func _physics_process(delta: float):
    velocity = Vector2(speed, 0)
    move_and_slide()

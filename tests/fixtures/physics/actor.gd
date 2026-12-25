extends CharacterBody2D

var auto_move := true
var hits := 0
var ground_steps := 0
var last_normal := Vector2.ZERO
var previews := 0
var preview_point := Vector2.ZERO

func _physics_process(_delta: float):
    if auto_move:
        var preview := move_and_collide(velocity * _delta, true)
        if preview != null:
            previews += 1
            preview_point = preview.get_position()
        if move_and_slide():
            hits += 1
            var contact := get_last_slide_collision()
            last_normal = contact.get_normal()
        if is_on_floor():
            ground_steps += 1

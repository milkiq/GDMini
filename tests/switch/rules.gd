extends Node2D
var beats: int = 0
var direction: float = 1.0
@onready var token: Polygon2D = $Marker
func _on_pulse():
    beats += 1
    token.rotate(0.25)
func _input(event: InputEvent):
    if event is InputEventScreenTouch:
        if event.pressed:
            direction = -direction
func _physics_process(delta: float):
    token.translate(Vector2(90.0 * direction * delta, 0.0))
    if token.position.x > 450.0:
        direction = -1.0
    if token.position.x < 30.0:
        direction = 1.0

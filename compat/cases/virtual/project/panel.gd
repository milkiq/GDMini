extends Node2D
signal activated
signal released
var amount: float = 0.0
var held: bool = false
var presses: int = 0
var releases: int = 0
@onready var button: Polygon2D = $Button

func _input(event: InputEvent):
    if event is InputEventScreenTouch:
        if event.pressed:
            Input.action_press("activate", 0.75)
        else:
            Input.action_release("activate")

func _physics_process(_delta: float):
    held = Input.is_action_pressed("activate")
    amount = Input.get_action_strength("activate")
    if Input.is_action_just_pressed("activate"):
        presses += 1
        button.translate(Vector2(32,0))
        activated.emit()
    if Input.is_action_just_released("activate"):
        releases += 1
        button.translate(Vector2(-32,0))
        released.emit()

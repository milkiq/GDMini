extends Node2D
signal hit(target: int)
signal moved(target: int)
signal arrived(target: int)
signal stopped(target: int)

@onready var token: Polygon2D = $Token
var held: bool = false
var age: int = 0
var stage: int = 0

func _input(event: InputEvent):
    if event is InputEventScreenTouch:
        if event.pressed:
            if event.position.x >= 50:
                if event.position.x < 78:
                    if event.position.y >= 58:
                        if event.position.y < 86:
                            held = true
                            stage = 1
                            hit.emit(1)
        else:
            if held:
                held = false
                stage = 4
                stopped.emit(1)

func _physics_process(_delta: float):
    if held:
        age += 1
        if age == 3:
            stage = 2
            token.translate(Vector2(24,0))
            moved.emit(1)
        if age == 7:
            stage = 3
            token.translate(Vector2(48,0))
            arrived.emit(1)

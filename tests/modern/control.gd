extends Node2D

@export var step_size: int = 2
@onready var dial: Polygon2D = $Pointer
var samples: int = 0

func _ready():
    dial.translate(Vector2(8, 12))

func _physics_process(_delta: float):
    samples += step_size
    if samples < 14:
        dial.rotate(0.125)
    else:
        dial.rotate(-0.25)

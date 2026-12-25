extends Node2D
var original: Vector2 = Vector2(1, 2)
var copy: Vector2 = Vector2.ZERO
var initialized: int = 1
var quotient: int = 0
@export var from_scene: int = 9
@onready var ready_sum: int = from_scene + initialized
func _init():
    initialized = from_scene
func _ready():
    copy = original
    copy.x += 4
    position.y += copy.x
    quotient = -7 / 3
func _physics_process(_delta: float):
    original.y += 1

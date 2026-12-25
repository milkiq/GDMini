extends Node2D
@onready var meter: ColorRect = $Meter
var north := 0.0
var south := 0.0
var other := 0.0
var held := false
var sample := 0.0
var direction := 0.0

func _ready():
    seed(101)

func _process(_delta: float):
    north = Input.get_action_strength("north")
    south = Input.get_action_strength("south")
    other = Input.get_action_strength("other")
    held = Input.is_action_pressed("north")
    direction = Input.get_axis("north","south")
    sample = randf()
    meter.position.y = 68 + 40 * direction

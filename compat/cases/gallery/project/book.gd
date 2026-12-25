extends Node
signal mark(kind: int, value: int)
@export var initial: int = 0
var opened: int = 0
var closed: int = 0
var mounted: int = 0
var presses: int = 0
var releases: int = 0
var changed: int = 0
var mapped: bool = false
var same: bool = false
var cached: bool = false
var axis: float = 0.0
var seen: bool = false
var strength: float = 0.0

func _ready():
    mounted += initial
    mapped = InputMap.has_action("expose")
    get_tree().scene_changed.connect(replaced)

func replaced():
    changed += 1
    mark.emit(3, changed)

func _physics_process(_delta: float):
    seen = Input.is_action_pressed("expose")
    strength = Input.get_action_strength("expose")
    axis = Input.get_axis("previous", "expose")
    if Input.is_action_just_pressed("expose"):
        presses += 1
        mark.emit(1, presses)
    if Input.is_action_just_released("expose"):
        releases += 1
        mark.emit(2, releases)

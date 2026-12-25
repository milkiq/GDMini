extends Node
signal notice(stage: int, count: int)
var visits: int = 0
var leaves: int = 0
var changes: int = 0
var initialized: int = 0
var score: int = 0
var result: int = -1
var shared: bool = false
var prior: Node
var alive: bool = false
var no_scene: bool = false

func _ready():
    initialized += 1
    get_tree().scene_changed.connect(switched)

func switched():
    changes += 1
    notice.emit(4, changes)

func award(points: int):
    score += points
    notice.emit(1, score)

func _process(_delta: float):
    alive = is_instance_valid(prior)
    no_scene = get_tree().current_scene == null

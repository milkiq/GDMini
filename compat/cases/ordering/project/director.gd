extends Node
@onready var first: Node = get_node_or_null("Alpha")
@onready var last: Node = get_child(-1)
var state: int = 0
var tick: int = 0
func _ready():
    if is_node_ready():
        state += 1
    if last.is_inside_tree():
        state += last.get_parent().get_child_count()
    if first.is_processing():
        state += 4
    if first.is_physics_processing():
        state += 8
func _physics_process(_delta: float):
    tick += 1
    if tick == 1:
        first.set_process(false)
        last.set_physics_process(false)
    if tick == 3:
        first.set_process(true)
        last.set_physics_process(true)
    if tick == 4:
        first.process_priority = -5

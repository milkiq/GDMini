extends Node

signal mark(n: int)
var step: int = 0
var branch_ready: int = 0
@onready var branch: Node = $Branch

func _branch_ready():
    branch_ready += 1

func _enter_tree():
    mark.emit(1)

func _ready():
    mark.emit(2)

func _physics_process(_delta: float):
    step += 1
    if step == 1:
        remove_child(branch)
    if step == 2:
        add_child(branch)
    if step == 3:
        remove_child(branch)
        branch.request_ready()
        add_child(branch)
    if step == 4:
        branch.queue_free()
        branch.queue_free()
        if branch.is_queued_for_deletion():
            mark.emit(3)

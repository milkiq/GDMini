extends Node
signal mark(n: int)
func _enter_tree():
    mark.emit(10)
func _ready():
    mark.emit(20)
func _exit_tree():
    mark.emit(30)
func _physics_process(_delta: float):
    mark.emit(40)

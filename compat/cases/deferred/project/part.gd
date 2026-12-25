extends Node
signal changed(value: int)
signal mark(value: int)
var step: int = 0
func _physics_process(_delta: float):
    step += 1
    if step == 1:
        changed.emit(1)
        call_deferred("add_again", 2)
        queue_free()
        mark.emit(40)
func add_again(value: int):
    changed.emit(value)
    call_deferred("nested")
func nested():
    if is_queued_for_deletion():
        mark.emit(50)
func _exit_tree():
    mark.emit(60)

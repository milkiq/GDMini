extends Node
signal observed(n: int)
var step: int = 0
var draws: int = 0
func _physics_process(_delta: float):
    step += 1
    observed.emit(10 + step)
func _process(_delta: float):
    draws += 1
    observed.emit(20 + draws)

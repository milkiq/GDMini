extends Node
var physics_count: int = 0
var process_count: int = 0
var idle: int = 0
var fixed: int = 0
var elapsed: float = 0.0
func _physics_process(_delta: float):
    physics_count += 1
func _process(delta: float):
    process_count += 1
    elapsed += delta
func on_fixed():
    fixed += 1
func on_idle():
    idle += 1

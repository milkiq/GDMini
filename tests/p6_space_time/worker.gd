extends Node

signal touched(label: String)

var calls: int

func _process(_delta: float) -> void:
    calls += 1

func _exit_tree() -> void:
    touched.emit("exiting")

func pending() -> void:
    await get_tree().create_timer(0.0, true, true).timeout
    touched.emit("late")

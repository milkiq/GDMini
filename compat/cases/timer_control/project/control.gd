extends Node
var n: int = 0
var hits: int = 0
var stopped: bool = false
@onready var clock: Timer = $Clock
func on_timeout():
    hits += 1
    stopped = clock.is_stopped()
    if hits == 1:
        clock.start(0.048)
func _physics_process(_delta: float):
    n += 1
    if n == 3:
        clock.paused = true
    if n == 5:
        clock.paused = false
    if n == 8:
        clock.start()
    if n == 9:
        clock.stop()
    if n == 11:
        clock.start(0.032)

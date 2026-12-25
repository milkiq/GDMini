extends Node
@onready var actor: Node = $Target
@onready var timer: Timer = $Pulse
var step: int = 0
var valid_during_callback: bool = false
var valid_after_flush: bool = true
var calls: int = 0
func _ready():
    timer.timeout.connect(_finish, CONNECT_ONE_SHOT)
func _finish():
    calls += 1
func _physics_process(_delta: float):
    step += 1
    if step == 2:
        actor.queue_free()
        valid_during_callback = is_instance_valid(actor)
func _process(_delta: float):
    valid_after_flush = is_instance_valid(actor)

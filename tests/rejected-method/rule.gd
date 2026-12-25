extends Node
@export var action: String = "queue_free"
func _ready():
    call(action)

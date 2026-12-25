extends Node
var total: int = 0
func _ready():
    total = 7
func accumulate(by: int) -> int:
    var next: int = total + by
    if next > 15:
        return 0
    else:
        return next
func _physics_process(_dt: float):
    total = accumulate(3)

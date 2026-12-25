extends ColorRect
signal tapped(total: int)
var presses: int = 0
var releases: int = 0
var lx: float = 0.0
var ly: float = 0.0
var edge: float = 0.0
func _ready():
    edge = get_global_rect().end.x

func _gui_input(event: InputEvent):
    if event is InputEventScreenTouch:
        lx = event.position.x
        ly = event.position.y
        if event.pressed:
            presses += 1
            tapped.emit(presses)
            accept_event()
        else:
            releases += 1

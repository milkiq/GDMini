extends Node2D
var frame_no: int = 0
var enabled: bool = false
var cancels: int = 0
func _process(_delta: float):
    frame_no += 1
    if frame_no == 8:
        set_process_input(false)
    if frame_no == 10:
        set_process_input(true)
    enabled = is_processing_input()

var hits: int = 0
var releases: int = 0
var seen_x: float = 0.0
var seen_y: float = 0.0
var last_index: int = 0
func _input(event: InputEvent):
    if event is InputEventScreenTouch:
        if event.canceled:
            cancels += 1
        seen_x = event.position.x
        seen_y = event.position.y
        last_index = event.index
        if event.pressed:
            if seen_x >= 64.0:
                if seen_x < 96.0:
                    if seen_y >= 48.0:
                        if seen_y < 80.0:
                            hits += 1
        else:
            releases += 1

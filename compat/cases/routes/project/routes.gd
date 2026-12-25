extends Node2D
signal routed(kind: int)
@onready var button: ColorRect = $Hud/Button
@onready var front: ColorRect = $Front
var taps: int = 0
var back_events: int = 0
var front_events: int = 0

func intercept(_ev: InputEvent):
    taps += 1
    if taps == 1:
        button.accept_event()
    routed.emit(1)

func on_front(_ev: InputEvent):
    front_events += 1
    if front_events == 2:
        front.mouse_filter = 2
    routed.emit(2)

func on_back(_ev: InputEvent):
    back_events += 1
    routed.emit(3)

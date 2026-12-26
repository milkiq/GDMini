extends Node2D

func _ready() -> void:
    print("platform ", OS.has_feature("web"), " ", OS.get_name(), " ", DisplayServer.is_touchscreen_available())

func _inner(event: InputEvent) -> void:
    if event is InputEventMouseButton:
        var mouse := event as InputEventMouseButton
        print("child mouse ", mouse.position.x, ",", mouse.position.y, " ", mouse.pressed)
    if event is InputEventScreenTouch:
        print("child touch ", event.is_pressed())

func _outer(event: InputEvent) -> void:
    if event is InputEventScreenTouch:
        print("outer touch ", event.is_pressed())

func _inner_click() -> void:
    print("child pressed")

func _outer_click() -> void:
    print("outer pressed")

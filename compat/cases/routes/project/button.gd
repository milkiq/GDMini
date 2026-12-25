extends ColorRect
var calls: int = 0

func _gui_input(_event: InputEvent):
    calls += 1
    if calls == 1:
        hide()

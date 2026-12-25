extends Node

var started = 0
var completed = 0
var returned = 0

func hide_icon(n: Node):
    started += 1
    var icon = n as Sprite2D
    icon.hide()
    completed += 1

func attempt(valid: bool):
    if valid:
        hide_icon($Icon)
    else:
        hide_icon($Plain)
    returned += 1
    return [started,completed,returned,$Icon.visible]

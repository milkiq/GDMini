extends Control

var visible_count: int = 0
var hidden_count: int = 0

func focus_left():
    var target: Control = $Left
    target.focus_mode = Control.FOCUS_ALL
    target.grab_focus()

func is_left_focused() -> bool:
    return get_viewport().gui_get_focus_owner() == $Left

func changed():
    visible_count += 1

func disappeared():
    hidden_count += 1

func color_probe() -> bool:
    add_theme_color_override("font_color", Color(0, 1, 0))
    var present := has_theme_color_override("font_color")
    remove_theme_color_override("font_color")
    return present and not has_theme_color_override("font_color")

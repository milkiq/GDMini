extends Control

func make_choice() -> Button:
    var option := Button.new()
    option.name = "Pick"
    option.text = "Open 17"
    option.focus_mode = Control.FOCUS_ALL
    add_child(option)
    return option

func toggle(option: Button):
    option.text = "Open 18"
    option.toggle_mode = true
    option.button_pressed = true
    option.disabled = true

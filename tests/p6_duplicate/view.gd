extends Control

@export var prototype_view: Control
var accepted := 0

func make_option() -> Control:
    return prototype_view.duplicate(DUPLICATE_GROUPS | DUPLICATE_SCRIPTS | DUPLICATE_SIGNALS) as Control

func make_panel() -> Node:
    return duplicate()

func accept_choice():
    accepted += 1

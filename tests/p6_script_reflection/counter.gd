extends Node

signal start
var total: int = 5
var secret: String = "not exported"

func increase(amount: int, scale: int = 3):
    total += amount * scale
    return total

func editor_only():
    return OS.get_name()

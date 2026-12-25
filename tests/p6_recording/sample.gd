extends "res://base.gd"
var speed: int = 0: get = read_speed, set = write_speed
var slots: int = 1: set = set_slots
var inline_count: int = 0:
    get:
        return inline_count
func read_speed() -> int:
    return speed
func write_speed(value: int) -> void:
    speed = value + 1
func set_slots(value: int) -> void:
    slots = value
func message() -> String:
    return "a\u0004b\u001ec\u0085d\u2028e\u2029f"

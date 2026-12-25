class_name SharedCounter
extends RefCounted

static var total: int = 3
static var data: Dictionary = {"weight": 4}
static var enabled: bool = false

var active: bool:
    set(value):
        enabled = value
    get:
        return enabled

static func amount():
    return total

static func add(value: int = 1):
    total += value
    return amount()

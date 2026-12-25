extends Node2D

@export var child_path := "Source"
var amount := 0
var received := 0
var emitter: Node

func _ready():
    emitter = get_node(child_path)
    emitter.pulse.connect(func(value: int): amount += value)
    emitter.pulse.connect(stamp)

func stamp(value: int):
    received = value

func fire():
    emitter.send(8)
    emitter.send(-1)
    return [amount,received]

func identify(target):
    return [target.is_class("CustomIdentity"),target.is_class("Node2D"),target.is_class("Node")]

func known(target: Node):
    return [target.is_class("Node2D"),target.is_class("Node")]

func check_types():
    return [identify($Source),identify($Plain),known($Source),known($Plain)]

extends Node

var a: SharedCounter
var b: SharedCounter
var initial: int

func _ready():
    a = SharedCounter.new()
    b = SharedCounter.new()
    initial = SharedCounter.amount()

func probe(value: int):
    a.active = value > 0
    var before = SharedCounter.add()
    var after = SharedCounter.add(value)
    return [initial,b.active,before,after,SharedCounter.amount()]

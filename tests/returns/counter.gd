extends Node

@export var amplitude: float = 7.625
var positive: int = 0
var negative: int = 0
var expanded: float = 0.0

func chop(sample: float) -> int:
    return sample

func expand(whole: int) -> float:
    return whole

func _ready():
    positive = chop(amplitude)
    negative = chop(-amplitude)
    expanded = expand(positive)

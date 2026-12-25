extends Node

var total: int

func increase(value: int, step: int = 2):
    total += value * step
    return total

func private_operation():
    return OS.get_name()

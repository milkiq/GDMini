extends Node2D

var count: int = 0

func hit(amount: int) -> void:
    count = count * 10 + amount

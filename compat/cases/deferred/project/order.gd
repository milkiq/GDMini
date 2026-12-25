extends Node
signal mark(value: int)
var result: int = 0
func receive(value: int):
    result += value
    mark.emit(10 + value)
func later(value: int):
    result += value * 10
    mark.emit(20 + value)
func only_once(value: int):
    mark.emit(30 + value)

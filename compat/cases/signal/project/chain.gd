extends Node
signal mark(n: int)
signal pulse(n: int)
var total: int = 0
var step: int = 0

func _ready():
    pulse.connect(receive)
    pulse.connect(once, CONNECT_ONE_SHOT)

func receive(n: int):
    mark.emit(n)
    total += n
    if n == 1:
        pulse.emit(2)

func once(n: int):
    mark.emit(10 + n)
    total += 10

func _process(_delta: float):
    step += 1
    if step == 1:
        pulse.emit(1)
    if step == 2:
        if pulse.is_connected(receive):
            pulse.disconnect(receive)
        pulse.emit(4)

class_name GateHarness
extends Node

@onready var gate: ActionGate = $Gate
var seen := 0
var resumed := 0
var callbacks := 0
var receivers: Array[ActionGate] = []
var names: Array[String] = ["first", "second"]
var lookup: Dictionary = {"alpha": 3, "beta": 7}
var counters: Dictionary[String,int] = {}

func _ready() -> void:
    receivers.append(gate)
    gate.complete.connect(func(code: int) -> void:
        callbacks += code
    )
    wait_both(gate)

func wait_both(target: ActionGate) -> void:
    resumed = await target.delayed()
    await target.wait_signal()
    resumed += target.state

func bump(value: bool) -> bool:
    seen += 1
    return value

func choose(first: bool, second: bool) -> int:
    if first and bump(second):
        return 1 if bump(first) else 2
    if first or bump(second):
        return 3
    return 4

func arithmetic(x: int, by: int = 2, bias: int = 3) -> int:
    return x * by + bias

func with_defaults() -> int:
    return arithmetic(1) + arithmetic(2, 4) + arithmetic(3, 5, 7)

func broadcast(code: int) -> void:
    for listener in receivers:
        listener.notify(code)

func invoke_with_capture(callback: Callable, value: int) -> void:
    var forward := func() -> void:
        callback.call(value)
    forward.call()

func receive(value: int) -> void:
    seen = value

func schedule() -> void:
    invoke_with_capture(receive, 42)
    var tween = create_tween()
    tween.pause()
    tween.tween_callback(func() -> void:
        seen += 1
    )
    tween.custom_step(0.1)

func collections() -> int:
    var slots: Array[int] = [1, 2, 3]
    var other := slots.duplicate()
    slots[-1] = 7
    other.append(5)
    var alias := slots
    alias.append(6)
    counters["first"] = slots.size()
    counters["second"] = other[-1]
    counters["third"] = slots[-2]
    var total := 0
    for key in names:
        total += counters[key]
    lookup["gamma"] = 9
    if lookup.has("alpha"):
        total += int(lookup.get("gamma", 0))
    lookup.erase("alpha")
    if not lookup.has("alpha"):
        total += counters["third"]
    return total

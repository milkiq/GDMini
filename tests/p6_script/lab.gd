extends Node

signal step(value: int)
signal reset
signal pair(first: int, second: int)
signal changed(value: int)
var log_value: int = 0
var snapshot: int = 0
var frames: int = 0
var delayed: int = 0
var tween_state: int = 0
var nested_value: int = 0
var typed_value: int = 0
var connected: bool = false
var arg_count: int = 0
var single
var many
var empty
var immediate: int = 0

func _ready() -> void:
    var bonus := 2
    step.connect(func(value: int) -> void:
        snapshot += value + bonus
    )
    bonus = 9
    listen()
    step.connect(record)
    twice()

func record(value: int) -> void:
    log_value = log_value * 10 + value

func listen() -> void:
    single = await step
    record(3)
    many = await pair
    record(4)
    empty = await reset
    record(5)

func next_number(delay: bool) -> int:
    if delay:
        await reset
    return 6

func twice() -> void:
    immediate = await next_number(false)
    var n: int = await next_number(true)
    record(n)

func square(value: int) -> int:
    var compute := func(other: int) -> int: return value * other
    value = 1000
    return compute.call(7)

func start_callback() -> void:
    var callback := func() -> void:
        record(7)
        await reset
        record(8)
    callback.call()

func start_tween() -> void:
    var n := 9
    var tween := create_tween()
    tween.pause()
    tween.tween_callback(func() -> void:
        tween_state = 1
        await reset
        record(n)
    )
    tween.custom_step(0.1)
    tween_state += 1

func watch_frames() -> void:
    await get_tree().process_frame
    frames = 1
    await get_tree().physics_frame
    frames = 2

func typed() -> void:
    var number: int = await step
    typed_value = number

func nested() -> void:
    var here := 15
    var outer := func(test: int) -> int:
        var inner := func(x: int) -> int: return x + here + test
        return inner.call(here)
    var later := func worker(x: int) -> int:
        await reset
        return x + 1
    nested_value = await later.call(4)
    nested_value += outer.call(3)

func set_delayed(value: int) -> void:
    delayed = delayed * 10 + value

func bind_methods() -> void:
    var callback := set_delayed.bind(3).unbind(1)
    changed.connect(callback)
    arg_count = callback.get_argument_count()
    connected = changed.is_connected(set_delayed)
    changed.emit(9)
    changed.disconnect(set_delayed)
    var direct := Callable(self, &"set_delayed")
    if direct.is_valid():
        direct.call(2)
        direct.call_deferred(1)

func never_use_name_collision(n: int) -> int:
    var worker := func record(other: int) -> int: return n + other
    return worker.call(4)

func recursive() -> void:
    await changed
    delayed = delayed * 10 + 8
    changed.emit(8)

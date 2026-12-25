extends Node

const BRANCH = preload("res://branch.tscn")
signal marker(label: String)
var idle: SceneTreeTimer
var physics: SceneTreeTimer
var exempt: SceneTreeTimer
var scaled: SceneTreeTimer
var value: float
var point: Vector2
var tint: Color
var iterations: int
var resumed: int
var calls: int

func _process(_delta: float) -> void:
    calls += 1

func schedule() -> void:
    idle = get_tree().create_timer(10.0)
    idle.time_left = 0.0
    idle.timeout.connect(_idle)
    idle.timeout.connect(_delayed, CONNECT_DEFERRED)
    physics = get_tree().create_timer(0.0, true, true)
    physics.timeout.connect(_fixed)
    scaled = get_tree().create_timer(0.05, false, true)
    exempt = get_tree().create_timer(0.05, true, true, true)
    scaled.timeout.connect(func(): marker.emit("scaled"))
    exempt.timeout.connect(func(): marker.emit("exempt"))
    await idle.timeout
    resumed += 1
    marker.emit("awaited")
    await get_tree().create_timer(0.0).timeout
    resumed += 1
    marker.emit("nested")

func _fixed() -> void:
    marker.emit("physics")

func _idle() -> void:
    marker.emit("idle")
    idle.set_time_left(20.0)
    var t := create_tween()
    t.tween_callback(func(): marker.emit("same-pass-tween"))

func _delayed() -> void:
    marker.emit("deferred")

func pause_world(state: bool) -> void:
    get_tree().paused = state
    if get_tree().is_paused():
        get_tree().create_timer(0.0, false).timeout.connect(func(): marker.emit("resumed-clock"))
        get_tree().create_timer(0.0).timeout.connect(func(): marker.emit("paused-clock"))
        var t := create_tween().set_pause_mode(Tween.TWEEN_PAUSE_PROCESS)
        t.tween_callback(func(): marker.emit("paused-tween"))
        create_tween().tween_callback(func(): marker.emit("resumed-tween"))

func measure() -> void:
    var t := create_tween().set_trans(Tween.TRANS_BOUNCE)
    t.pause()
    var step := t.tween_method(_sample, 2.0, 10.0, 0.25)
    step.set_delay(0.125).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_IN)
    step.finished.connect(func(): marker.emit("method-finished"))
    t.set_trans(Tween.TRANS_LINEAR)
    t.parallel().tween_method(_at, Vector2(2,4), Vector2(14,28), 0.375)
    t.parallel().tween_method(_tint, Color(0,1,0,1), Color(1,0,1,0), 0.375)
    t.finished.connect(func(): marker.emit("tween-finished"))
    t.custom_step(0.0625)
    t.custom_step(0.125)
    marker.emit("sampled")
    t.custom_step(0.1875)

func _sample(amount: float) -> void:
    value = amount
    iterations += 1
    marker.emit("amount")

func _at(pos: Vector2) -> void:
    point = pos

func _tint(color: Color) -> void:
    tint = color

func transition() -> void:
    var replacement := BRANCH.instantiate()
    replacement.name = "Fresh"
    get_tree().change_scene_to_node(replacement)

func lit(state: bool) -> Tween:
    var lamp := $Lamp as Node2D
    lamp.visible = not state
    var t := create_tween()
    t.pause()
    t.tween_property(lamp, "visible", state, 1.0)
    return t

func between(t: float, duration: float, kind: int, ease: int) -> float:
    return Tween.interpolate_value(-0.25, 1.5, t, duration, kind, ease)

func nearest(start: int, delta: int, t: float) -> int:
    return Tween.interpolate_value(start, delta, t, 1.0, Tween.TRANS_LINEAR, Tween.EASE_IN)

func offset(t: float) -> Vector2:
    return Tween.interpolate_value(Vector2(10, -3), Vector2(2, 4), t, 1.0, Tween.TRANS_QUAD, Tween.EASE_IN)

func tint_at(t: float) -> Color:
    return Tween.interpolate_value(Color(0.25, 0, 0.75, 1), Color(-0.25, 1, 0.25, -0.5), t, 1.0, Tween.TRANS_LINEAR, Tween.EASE_IN)

func boundary(left: float, top: float, right: float, bottom: float) -> Rect2:
    var bounds := Rect2(9, -2, 12, 5)
    return bounds.grow_individual(left, top, right, bottom)

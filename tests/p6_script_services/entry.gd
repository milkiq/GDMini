extends Node

signal packet(value: int)
var counter := 0
var effects := 0
var start := 0

func _ready():
    start = Time.get_ticks_msec()
    connect("packet", count, CONNECT_ONE_SHOT)
    $Delay.connect("timeout", func(): effects += 1)

func count(value: int):
    counter += value

func schedule():
    emit_signal("packet", 3)
    emit_signal("packet", 7)
    set_deferred("effects", 41)

func services():
    var stamp := Time.get_ticks_msec()
    return [stamp >= start, Engine.is_editor_hint(), get_instance_id() != $Delay.get_instance_id(), has_method("count")]

func host_name():
    return OS.get_name()

func sample_vectors():
    return vectors(Vector2(3.0,4.0),Vector2(1.2,-1.3),0.6)

func vectors(a: Vector2, b: Vector2, weight: float):
    var c := a.rotated(weight)
    var d := a.lerp(b,weight)
    var e: Vector2 = lerp(a,b,weight)
    return [a.length(),a.length_squared(),a.angle(),a.angle_to(b),a.dot(b),a.distance_to(b),
        a.distance_squared_to(b),c.x,c.y,d.x,d.y,e.x,e.y]

func math_values(n: float, i: int):
    return [sin(n),cos(n),floori(n),roundi(n),abs(n),absf(n),absi(i),maxi(i,0),mini(i,0),
        maxf(n,0.5),minf(n,-0.5),clampi(i,-2,3),clampf(n,-0.4,0.3),lerp_angle(n,-n,0.7),lerpf(n,i,0.1)]

func formats(s: String, i: int):
    var text := s.strip_edges()
    return [str(i,"/",false),text,text.length(),text.is_empty(),text.begins_with("Bee"),text.ends_with("🚀"),
        str(i).pad_zeros(5),s.strip_edges(false),typeof(text),typeof(i),typeof(self),typeof($Delay)]

func random_draws(value: int):
    seed(value)
    return [randf(),randi(),randf_range(-6.5,11.0),randf_range(1.5,-0.3),randf(),randi()]

func editor_branch(value: int):
    if Engine.is_editor_hint():
        if value > 0:
            return OS.get_model_name()
        var callback := func(): return OS.get_model_name()
        return callback.call()
    else:
        var runtime := func(): return value + 2
        return runtime.call()

func runtime_guard(value: int):
    if not Engine.is_editor_hint():
        return value - 2
    return OS.get_model_name()

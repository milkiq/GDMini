extends SceneTree

const MOVES = [Vector2(4,0),Vector2(0,-8),Vector2(-4,0),Vector2(0,8),Vector2(4,4),Vector2(-4,-4)]
var results = []
var probe
var spinner
var sweep
var tick = 0

func _initialize():
    prepare.call_deferred()

func prepare():
    var room = load("res://contacts.tscn").instantiate()
    root.add_child(room)
    probe = room.get_node("Probe")
    spinner = room.get_node("Spinner")
    sweep = room.get_node("Sweep")
    physics_frame.connect(sample)

func pair(v):
    return [v.x,v.y]

func sample():
    if results.size() == MOVES.size():
        tick += 1
        spinner.rotation = -1.125 + tick / 128.0
        spinner.velocity = Vector2(90,0)
        if not spinner.move_and_slide():return
        var hit = spinner.get_slide_collision(0)
        results.append({"tick":tick, "position":pair(spinner.global_position), "scale":pair(spinner.scale),
            "center":pair(spinner.get_node("Arm").global_position), "normal":pair(hit.get_normal()),
            "point":pair(hit.get_position()), "travel":pair(hit.get_travel()), "depth":hit.get_depth(),
            "other":str(hit.get_collider().name), "shape":hit.get_collider_shape_index()})
        var crossing = sweep.move_and_collide(Vector2(0,256),true,0.08,true)
        results.append({"boundary":2048,"position":pair(sweep.global_position),"point":pair(crossing.get_position()),
            "normal":pair(crossing.get_normal()),"travel":pair(crossing.get_travel()),"depth":crossing.get_depth(),
            "other":str(crossing.get_collider().name),"shape":crossing.get_collider_shape_index()})
        var out = FileAccess.open("res://.godot/pressure.json",FileAccess.WRITE)
        out.store_string(JSON.stringify(results,"",true,true))
        out.close()
        quit()
        return
    var move = MOVES[results.size()]
    var hit = probe.move_and_collide(move,true,0.08,true)
    results.append({"motion":pair(move),"position":pair(probe.global_position),
        "travel":pair(hit.get_travel()),"normal":pair(hit.get_normal()),"depth":hit.get_depth(),
        "point":pair(hit.get_position()),"other":str(hit.get_collider().name),"shape":hit.get_collider_shape_index()})

extends SceneTree
# Install this observer only in a disposable copy after exporting the fixture.
class EndOfStep:
    extends Node
    var report: Callable
    func _physics_process(_delta: float):
        report.call()

var actor
var room
var zone
var steps := []
var tick := 0
var cursor := 0
var substep := 0
var rows := []
var events := []
var manual
var mode := "main"
var finished := false

func _initialize():
    room = load(ProjectSettings.get_setting("application/run/main_scene")).instantiate()
    actor = room.get_node("Actor")
    zone = room.get_node_or_null("Zone")
    if zone:
        zone.body_entered.connect(func(n): events.append(["enter", str(n.name)]))
        zone.body_exited.connect(func(n): events.append(["exit", str(n.name)]))
    else:
        mode = "tiles"
    steps = JSON.parse_string(FileAccess.get_file_as_string("res://steps.json"))
    root.add_child(room)
    var observer := EndOfStep.new()
    observer.process_physics_priority = 1000
    observer.report = _report
    root.add_child(observer)
    physics_frame.connect(_before)

func _v(p):
    return Vector2(p[0], p[1])

func _p(v):
    return [v.x, v.y]

func _contact(c):
    if c == null:
        return null
    var other = c.get_collider()
    var result = {
        "normal": _p(c.get_normal()), "travel": _p(c.get_travel()),
        "remainder": _p(c.get_remainder()), "point": _p(c.get_position()),
        "depth": c.get_depth(), "other": str(other.name), "velocity": _p(c.get_collider_velocity()),
        "local": str(c.get_local_shape().name)
    }
    if mode == "main":
        result.shape = str(c.get_collider_shape().name)
        result.index = c.get_collider_shape_index()
    return result

func _before():
    if finished:
        return
    var step = steps[cursor]
    var op = step.get("op", "auto")
    var shape = step.get("shape", "box")
    if substep == 0:
        if step.has("position"):
            actor.position = _v(step.position)
        if step.has("peer"):
            room.get_node("Peer").position = _v(step.peer)
        if step.has("peer_rotation"):
            room.get_node("Peer").rotation = step.peer_rotation
        actor.up_direction = _v(step.get("up", [0, -1]))
        actor.motion_mode = int(step.get("mode", 0))
        actor.collision_mask = int(step.get("mask", 1))
        actor.get_node("Box").disabled = shape not in ["box", "both"]
        if mode == "main":
            actor.get_node("Circle").disabled = shape != "circle"
            actor.get_node("Foot").disabled = shape != "both"
        if step.has("edit"):
            var board = room.get_node("Board")
            match step.edit:
                "paint": board.paint()
                "disable": board.collision_enabled = false
                "restore": board.collision_enabled = true
                "erase": board.reset_board()
    actor.auto_move = op == "auto"
    if step.has("velocity"):
        actor.velocity = _v(step.velocity)
    manual = null
    if op in ["test", "move"]:
        manual = actor.move_and_collide(_v(step.motion), op == "test", step.get("margin", 0.08), step.get("recover", false))
    elif op == "snap":
        actor.apply_floor_snap()

func _report():
    if finished:
        return
    var step = steps[cursor]
    var row = {
        "id": step.id, "step": substep, "position": _p(actor.global_position),
        "normal": _p(actor.last_normal), "events": events, "manual": _contact(manual),
        "script": [actor.hits, actor.ground_steps, actor.previews, _p(actor.preview_point)],
        "flags": [actor.is_on_floor(), actor.is_on_wall(), actor.is_on_ceiling()]
    }
    if zone:
        row.sensor = [room.enters, room.leaves, zone.overlaps_body(actor), zone.has_overlapping_bodies(), zone.get_overlapping_bodies().size()]
    if actor.auto_move:
        row.velocity = _p(actor.velocity)
        row.moved = _p(actor.get_position_delta())
        row.last = _p(actor.get_last_motion())
        row.real = _p(actor.get_real_velocity())
        row.floor = _p(actor.get_floor_normal())
        row.wall = _p(actor.get_wall_normal())
        row.collisions = []
        for i in actor.get_slide_collision_count():
            row.collisions.append(_contact(actor.get_slide_collision(i)))
    rows.append(row)
    events = []
    tick += 1
    substep += 1
    if substep >= int(step.get("repeat", 1)):
        cursor += 1
        substep = 0
    if cursor < steps.size():
        return
    finished = true
    var file = FileAccess.open("res://.godot/physics-oracle.json", FileAccess.WRITE)
    file.store_string(JSON.stringify(rows, "", false, true))
    file.close()
    quit()

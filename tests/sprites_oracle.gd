extends SceneTree
# The fixture contains only shipped project code. This observer is installed in a disposable copy.
class EndOfStep:
    extends Node
    var report: Callable
    func _process(delta: float):
        report.call(delta)

var game: Node
var major: AnimatedSprite2D
var minor: AnimatedSprite2D
var idle: AnimatedSprite2D
var strip: Sprite2D
var steps: Dictionary
var tick := 0
var snapshots := []
var events := []
var counter := 0
var follow := false

func _initialize():
    steps = JSON.parse_string(FileAccess.get_file_as_string("res://steps.json"))
    game = load("res://main.tscn").instantiate()
    major = game.get_node("Major")
    minor = game.get_node("Minor")
    idle = game.get_node("Idle")
    strip = game.get_node("Strip")
    for obj in [major, minor]:
        for field in ["animation_changed", "animation_finished", "animation_looped", "frame_changed", "sprite_frames_changed"]:
            obj.connect(field, _event.bind(obj, field))
    strip.frame_changed.connect(func(): events.append(["Strip", "frame_changed", strip.frame]))
    root.add_child(game)
    var meter := EndOfStep.new()
    meter.process_priority = 2000
    meter.report = _report
    root.add_child(meter)
    _report(0.0)

func _state(node: AnimatedSprite2D):
    return [str(node.animation), node.frame, node.frame_progress, node.get_playing_speed(), node.is_playing()]

func _event(obj, field):
    events.append([str(obj.name), field, _state(obj)])
    if follow and obj == major and field == "animation_finished":
        major.play("walk", 2.0)

func _report(delta: float):
    var rc := strip.get_rect()
    snapshots.append({
        "tick": tick, "delta": delta,
        "actors": [_state(major), _state(minor), _state(idle)],
        "shared": major.sprite_frames == minor.sprite_frames and major.sprite_frames == load("res://book.tres"),
        "strip": [strip.frame, strip.frame_coords.x, strip.frame_coords.y, rc.position.x, rc.position.y, rc.size.x, rc.size.y],
        "script": [game.changes, game.finishes, game.length],
        "events": events
    })
    events = []
    tick += 1
    if tick > steps.steps:
        var f = FileAccess.open("res://.godot/sprite-oracle.json", FileAccess.WRITE)
        f.store_string(JSON.stringify(snapshots, "", false, true))
        f.close()
        quit()
        return
    var c = steps.actions.get(str(tick))
    if c == null:
        return
    match c[0]:
        "pause": major.pause()
        "resume": major.play()
        "reverse": major.play_backwards(c[1])
        "speed": major.speed_scale = c[1]
        "seek": major.set_frame_and_progress(c[1], c[2])
        "play": major.play(c[1], c[2])
        "restart": major.play(c[1])
        "rate": major.sprite_frames.set_animation_speed(c[1], c[2])
        "stop": major.stop()
        "duration": major.sprite_frames.set_frame(c[1], c[2], major.sprite_frames.get_frame_texture(c[1], c[2]), c[3])
        "animation": major.animation = c[1]
        "frame": major.frame = c[1]
        "animate_on_finish": follow = true
        "set_strip": strip.frame = c[1]
        "set_rows": strip.vframes = c[1]
        "set_columns": strip.hframes = c[1]
        _:
            push_error("Unknown input")
            quit(2)
